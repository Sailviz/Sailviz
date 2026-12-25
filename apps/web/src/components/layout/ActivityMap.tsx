import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { orpcClient } from '@lib/orpc'
import { Circle, CircleMarker, MapContainer, Marker, Polyline, TileLayer, Tooltip, useMap } from 'react-leaflet'
import { Icon, type LatLngExpression } from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import L from 'leaflet'
import * as Types from '@sailviz/types'
import { lapColor, lapKey, lapsOf, type TrackSelection } from '@lib/activityLaps'
import { CourseMarksLayer, CourseMarksToolbar } from './CourseMarks'

type TailLength = 'full' | number

// Tail length options in metres; 'full' shows the whole track
const TAIL_OPTIONS: TailLength[] = ['full', 100, 200, 500]
const TRACK_COLOR = '#FF00FF'
const BOAT_WIDTH = 14
const BOAT_LENGTH = 34
const MIN_HEADING_DISTANCE = 3 // metres

// Sail trim, by true wind angle
const IN_IRONS_ANGLE = 25 // closer to the wind than this, the sail is drawn on the centreline
const MIN_BOOM_ANGLE = 8 // close-hauled
const MAX_BOOM_ANGLE = 85 // dead run

const MS_TO_KNOTS = 1.943844

const MANOEUVRE_STYLE: Record<Types.Manoeuvre['type'], { label: string; color: string }> = {
    tack: { label: 'Tack', color: '#f59e0b' },
    gybe: { label: 'Gybe', color: '#0ea5e9' },
    penalty: { label: 'Penalty turn', color: '#dc2626' },
    rounding: { label: 'Mark rounding', color: '#16a34a' }
}

/** Hover label, e.g. "Tack 88°" or "Mark rounding: Windward (gybe) 104°". */
function manoeuvreLabel(m: Types.Manoeuvre): string {
    let label = MANOEUVRE_STYLE[m.type].label
    if (m.type === 'rounding') {
        if (m.markName) label += `: ${m.markName}`
        if (m.via) label += ` (${m.via})`
    }
    if (m.turnAngle !== undefined) label += ` ${Math.abs(Math.round(m.turnAngle))}°`
    return label
}

/** Zooms the map to a lap when one is selected. */
function FitToLap({ positions }: { positions: [number, number][] | null }) {
    const map = useMap()
    useEffect(() => {
        if (positions && positions.length > 1) map.fitBounds(L.latLngBounds(positions), { padding: [40, 40] })
    }, [positions, map])
    return null
}

/** Signed shortest difference b - a in degrees, -180..180. */
function angleDelta(a: number, b: number): number {
    return ((((b - a) % 360) + 540) % 360) - 180
}

/** Wind direction at a time, interpolated from the analysed wind series. */
function windAt(wind: Types.WindSample[], t: number, fallback: number): number {
    if (wind.length === 0) return fallback
    if (t <= wind[0].timestamp) return wind[0].direction
    for (let i = 1; i < wind.length; i++) {
        if (t <= wind[i].timestamp) {
            const a = wind[i - 1]
            const f = (t - a.timestamp) / (wind[i].timestamp - a.timestamp)
            return (a.direction + angleDelta(a.direction, wind[i].direction) * f + 360) % 360
        }
    }
    return wind[wind.length - 1].direction
}

export default function ActivityMap({
    raceId,
    windowHeight,
    activityId,
    selection = null,
    canEditMarks = false
}: {
    raceId: string | null
    windowHeight: number
    activityId: string
    /** A lap or leg to highlight, zoom to and move playback to. */
    selection?: TrackSelection | null
    /** Whether the viewer may move, add and remove course marks (the activity's owner). */
    canEditMarks?: boolean
}) {
    const ZOOM_LEVEL = 9

    const race = useQuery({ ...orpcClient.race.find.queryOptions({ input: { raceId: raceId! } }), enabled: !!raceId }).data

    const getActivityPositionsMutation = useMutation(orpcClient.activity.positions.mutationOptions())
    const { data: activity } = useQuery(orpcClient.activity.find.queryOptions({ input: { activityId } }))
    const [activityData, setActivityData] = useState<Types.Activity>({} as Types.Activity)
    const [currentPosition, setCurrentPosition] = useState<LatLngExpression | null>(null)
    const [isPlaying, setIsPlaying] = useState(false)
    const [playbackSpeed, setPlaybackSpeed] = useState(1) // Playback speed multiplier
    const [scrubIndex, setScrubIndex] = useState(0) // Current index for scrubbing
    const [boundsSet, setBoundsSet] = useState(false) // Track if bounds have been set
    const [tailLength, setTailLength] = useState<TailLength>('full') // Length of the trailing track behind the boat

    async function fetchActivityPositions(activity: Types.Activity): Promise<Types.Activity> {
        console.log(activity)
        let positions = await getActivityPositionsMutation.mutateAsync(
            {
                activityId: activityId
            },
            {
                onSuccess(positions) {
                    console.log(`Fetched positions for ${activity.id}:`, positions)
                },
                onError(error) {
                    console.log('Failed to fetch positions for ' + activity.id, error)
                }
            }
        )
        return { ...activity, position: positions }
    }

    useEffect(() => {
        console.log('Event data:', event)
        let mounted = true
        if (activity) {
            const fetchAll = async () => {
                try {
                    const results = await fetchActivityPositions(activity)
                    console.log('Fetched activity positions', results)
                    if (mounted) setActivityData(results)
                } catch (err) {
                    console.error('Error fetching activity positions', err)
                }
            }
            // initial fetch and then interval
            fetchAll()
        }
    }, [activity])

    // ref to the outer wrapper so fullscreen can be toggled on that element
    const wrapperRef = useRef<HTMLDivElement | null>(null)

    // Fullscreen button that always displays in the wrapper and toggles the wrapper's fullscreen
    function FullscreenButton({ wrapper }: { wrapper: React.RefObject<HTMLDivElement | null> }) {
        const toggle = async () => {
            try {
                const el = wrapper.current
                if (!el) return
                if (!document.fullscreenElement) {
                    await el.requestFullscreen?.()
                } else {
                    await document.exitFullscreen?.()
                }
            } catch (err) {
                console.warn('Fullscreen toggle failed', err)
            }
        }
        return (
            <button
                onClick={toggle}
                style={{
                    position: 'absolute',
                    top: 10,
                    right: 10,
                    zIndex: 1001,
                    background: 'white',
                    border: '1px solid #ddd',
                    padding: '6px 8px',
                    borderRadius: 4,
                    cursor: 'pointer'
                }}
                aria-label='Toggle fullscreen'
                type='button'
            >
                ⛶
            </button>
        )
    }

    function FitBounds({ buoys, track }: { buoys?: Types.BuoyType[]; track?: Types.Position[] | null }) {
        const map = useMap()

        useEffect(() => {
            if (boundsSet) return
            console.log('This ran')
            //use the track first
            if (track != undefined && track.length > 0) {
                const trackPoints = track.map(t => L.latLng(t.lat, t.lon))
                const bounds = L.latLngBounds(trackPoints)
                console.log('Bounds:', bounds)
                map.fitBounds(bounds, { padding: [100, 100] }) // padding in pixels
                setBoundsSet(true)
            } else if (buoys != undefined) {
                // Ensure buoys exist, are not empty, and bounds haven't been set yet
                if (!buoys || buoys.length === 0 || boundsSet) return

                // Create LatLng objects from buoy data
                const buoyPoints = buoys.map(b => L.latLng(b.lat, b.lon))

                // Create bounds and fit them to the map
                const bounds = L.latLngBounds(buoyPoints)
                map.fitBounds(bounds, { padding: [50, 50] }) // padding in pixels
                setBoundsSet(true)
            }

            // Mark bounds as set
        }, [buoys, track]) // Dependency on `buoys` ensures it checks for initial data

        return null
    }

    const bearing = (lat1: number, lon1: number, lat2: number, lon2: number) => {
        const toRad = (d: number) => (d * Math.PI) / 180
        const toDeg = (r: number) => (r * 180) / Math.PI
        const φ1 = toRad(lat1)
        const φ2 = toRad(lat2)
        const Δλ = toRad(lon2 - lon1)
        const y = Math.sin(Δλ) * Math.cos(φ2)
        const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ)
        return (toDeg(Math.atan2(y, x)) + 360) % 360
    }

    const markerIcon = new Icon({ iconUrl: '/marker-icon.png', iconSize: [25, 41], iconAnchor: [13, 41] })

    const track = activityData.position ?? null

    // Heading at the current index, measured from a point at least a few metres back to avoid GPS jitter
    const boatHeading = useMemo(() => {
        if (!track || track.length < 2 || !currentPosition) return 0
        const i = Math.min(scrubIndex, track.length - 1)
        const cur = track[i]
        for (let j = i - 1; j >= 0; j--) {
            if (L.latLng(track[j].lat, track[j].lon).distanceTo(L.latLng(cur.lat, cur.lon)) >= MIN_HEADING_DISTANCE) {
                return bearing(track[j].lat, track[j].lon, cur.lat, cur.lon)
            }
        }
        // At the start of the track, look forward instead
        for (let j = i + 1; j < track.length; j++) {
            if (L.latLng(track[j].lat, track[j].lon).distanceTo(L.latLng(cur.lat, cur.lon)) >= MIN_HEADING_DISTANCE) {
                return bearing(cur.lat, cur.lon, track[j].lat, track[j].lon)
            }
        }
        return 0
    }, [track, scrubIndex, currentPosition])

    // Wind analysis from the worker (null until the activity has been analysed)
    const analysis = activity?.activityAnalysis
    const overallWind = analysis?.windDirection ?? null
    const windSeries = (analysis?.wind ?? []) as Types.WindSample[]
    const manoeuvres = (analysis?.manoeuvres ?? []) as Types.Manoeuvre[]

    const lapAnalysis = lapsOf(analysis)
    const laps = lapAnalysis?.laps ?? []

    // Course marks: shown on the map, and editable unless they're the race's official course
    const marks = lapAnalysis?.marks ?? []
    const marksSource = lapAnalysis?.marksSource ?? 'none'
    const marksEditable = canEditMarks && marksSource !== 'race'
    const [editingMarks, setEditingMarks] = useState<Types.ActivityMark[] | null>(null)
    const [marksError, setMarksError] = useState<string | null>(null)
    const queryClient = useQueryClient()
    const setMarksMutation = useMutation(orpcClient.activity.setMarks.mutationOptions())

    // Saving re-runs the analysis with these marks (null: back to inferred), then reloads it
    const saveMarks = async (newMarks: Types.ActivityMark[] | null) => {
        setMarksError(null)
        setEditingMarks(null)
        try {
            const named = newMarks?.map((m, i) => ({ ...m, name: `Mark ${i + 1}` })) ?? null
            const { ok } = await setMarksMutation.mutateAsync({ activityId, marks: named && named.length > 0 ? named : null })
            if (!ok) setMarksError('Marks saved, but recalculating failed or took too long. Try Re-Calculate Stats.')
        } catch {
            setMarksError('Saving the marks failed.')
        }
        await queryClient.invalidateQueries({ queryKey: orpcClient.activity.find.key({ input: { activityId } }) })
    }

    // Track points of each lap, for drawing it in its own colour
    const lapSegments = useMemo(() => {
        if (!track) return []
        return laps.map((lap, i) => ({
            key: lapKey(lap),
            color: lapColor(i),
            positions: track.filter(p => p.timestamp >= lap.start && p.timestamp <= lap.end).map(p => [p.lat, p.lon] as [number, number])
        }))
    }, [track, laps])

    // The selected lap or leg, drawn in the colour of the lap it's in
    const selectedSegment = useMemo(() => {
        if (!selection || !track) return null
        const lapIndex = laps.findIndex(l => selection.start >= l.start && selection.start < l.end)
        return {
            color: lapIndex >= 0 ? lapColor(lapIndex) : TRACK_COLOR,
            positions: track.filter(p => p.timestamp >= selection.start && p.timestamp <= selection.end).map(p => [p.lat, p.lon] as [number, number])
        }
    }, [selection, track, laps])

    // Selecting a lap or leg moves playback to its start
    useEffect(() => {
        if (!selection || !track) return
        const index = track.findIndex(p => p.timestamp >= selection.start)
        if (index < 0) return
        setIsPlaying(false)
        setScrubIndex(index)
        setCurrentPosition([track[index].lat, track[index].lon])
    }, [selection, track])

    const currentTime = track && currentPosition ? track[Math.min(scrubIndex, track.length - 1)]?.timestamp : null
    const currentWind = overallWind === null ? null : windAt(windSeries, currentTime ?? windSeries[0]?.timestamp ?? 0, overallWind)

    // Sail trim: true wind angle decides which side the boom is on and how far it is eased
    const sail = useMemo(() => {
        if (currentWind === null) return null
        const twa = angleDelta(currentWind, boatHeading) // + wind over port side, - over starboard
        const abs = Math.abs(twa)
        if (abs < IN_IRONS_ANGLE) return { rotation: 0, camber: 0 } // head to wind: sail flogging on the centreline
        const boom = Math.min(MAX_BOOM_ANGLE, Math.max(MIN_BOOM_ANGLE, MIN_BOOM_ANGLE + ((abs - 40) * (MAX_BOOM_ANGLE - MIN_BOOM_ANGLE)) / 140))
        // Boom goes to leeward: wind over port (twa > 0) puts it to starboard, which is a negative SVG rotation
        const side = twa > 0 ? 1 : -1
        return { rotation: -side * boom, camber: side * 3 }
    }, [currentWind, boatHeading])

    const boatIcon = useMemo(() => {
        const heading = Math.round(boatHeading)
        // Sail drawn pointing aft from the mast (10,17), bellied to leeward, then rotated about the mast
        const sailSvg = sail
            ? `<path d="M10 17 Q${10 + sail.camber * 2} 29 10 41" fill="none" stroke="#1e3a8a" stroke-width="2.2" stroke-linecap="round"
                   transform="rotate(${Math.round(sail.rotation)} 10 17)"/>`
            : ''
        return L.divIcon({
            html: `<div style="width:${BOAT_WIDTH}px;height:${BOAT_LENGTH}px;transform:rotate(${heading}deg);transform-origin:50% 50%;">
                <svg width="${BOAT_WIDTH}" height="${BOAT_LENGTH}" viewBox="0 0 20 48" overflow="visible" xmlns="http://www.w3.org/2000/svg">
                    <path d="M10 1 C16 11 18.5 24 17 46 L3 46 C1.5 24 4 11 10 1 Z" fill="rgba(255,255,255,0.85)" stroke="#d00" stroke-width="2" stroke-linejoin="round"/>
                    ${sailSvg}
                    <circle cx="10" cy="17" r="1.6" fill="#d00"/>
                </svg>
            </div>`,
            className: '',
            iconSize: [BOAT_WIDTH, BOAT_LENGTH],
            iconAnchor: [BOAT_WIDTH / 2, BOAT_LENGTH / 2]
        })
    }, [boatHeading, sail])

    // Segments of the trailing tail, each with an opacity that fades with distance behind the boat
    const tailSegments = useMemo(() => {
        if (tailLength === 'full' || !track || !currentPosition) return []
        const segments: { positions: [number, number][]; opacity: number }[] = []
        let travelled = 0
        for (let j = Math.min(scrubIndex, track.length - 1); j > 0 && travelled < tailLength; j--) {
            const a = track[j]
            const b = track[j - 1]
            const d = L.latLng(a.lat, a.lon).distanceTo(L.latLng(b.lat, b.lon))
            const end = travelled + d
            let to: [number, number] = [b.lat, b.lon]
            if (end > tailLength && d > 0) {
                // Trim the last segment so the tail ends exactly at tailLength
                const f = (tailLength - travelled) / d
                to = [a.lat + (b.lat - a.lat) * f, a.lon + (b.lon - a.lon) * f]
            }
            const mid = (travelled + Math.min(end, tailLength)) / 2
            segments.push({ positions: [[a.lat, a.lon], to], opacity: Math.max(0, 1 - mid / tailLength) })
            travelled = end
        }
        return segments
    }, [tailLength, track, scrubIndex, currentPosition])

    useEffect(() => {
        let interval: NodeJS.Timeout
        if (isPlaying && activityData.position) {
            const positions = activityData.position.map((pos: any) => [pos.lat, pos.lon] as LatLngExpression)
            let index = scrubIndex

            interval = setInterval(() => {
                if (index < positions.length) {
                    setCurrentPosition(positions[index])
                    setScrubIndex(index)
                    index++
                } else {
                    clearInterval(interval)
                    setIsPlaying(false)
                }
            }, 1000 / playbackSpeed) // Adjust interval based on playback speed
        }

        return () => clearInterval(interval)
    }, [isPlaying, activityData.position, playbackSpeed, scrubIndex])

    const handleScrubChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const newIndex = parseInt(event.target.value, 10)
        setScrubIndex(newIndex)
        if (activityData.position) {
            const positions = activityData.position.map((pos: any) => [pos.lat, pos.lon] as LatLngExpression)
            setCurrentPosition(positions[newIndex])
        }
    }

    const togglePlaybackSpeed = () => {
        const speeds = [1, 2, 4, 8, 16]
        const currentIndex = speeds.indexOf(playbackSpeed)
        const nextIndex = (currentIndex + 1) % speeds.length
        setPlaybackSpeed(speeds[nextIndex])
    }

    return (
        // wrapper ensures positioned button sits above the map and can be full-screened
        <div ref={wrapperRef} style={{ position: 'relative', height: windowHeight, width: '100%', zIndex: 2 }}>
            <FullscreenButton wrapper={wrapperRef} />
            {marksEditable && (
                <CourseMarksToolbar
                    editing={editingMarks !== null}
                    source={marksSource}
                    saving={setMarksMutation.isPending}
                    error={marksError}
                    onEdit={() => setEditingMarks(marks.map(m => ({ ...m })))}
                    onCancel={() => setEditingMarks(null)}
                    onSave={() => editingMarks && saveMarks(editingMarks)}
                    onReset={() => saveMarks(null)}
                />
            )}
            {currentWind !== null && (
                <div
                    title={`Wind from ${Math.round(currentWind)}°, estimated from the track. The arrow shows which way it is blowing.`}
                    style={{
                        position: 'absolute',
                        top: 10,
                        right: 50,
                        zIndex: 1001,
                        background: 'white',
                        border: '1px solid #ddd',
                        borderRadius: 4,
                        padding: '4px 8px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        fontSize: 13
                    }}
                >
                    {/* Arrow points the way the wind is blowing */}
                    <span style={{ display: 'inline-block', transform: `rotate(${currentWind + 180}deg)`, fontSize: 16, lineHeight: 1 }}>↑</span>
                    Wind from {Math.round(currentWind)}°
                </div>
            )}
            <MapContainer center={[51.6, -1.9]} zoom={ZOOM_LEVEL} style={{ height: '80%', width: '100%' }}>
                <TileLayer
                    maxZoom={20}
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                    url='https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
                />
                {track &&
                    (() => {
                        const points: [number, number][] = track.map(pos => [pos.lat, pos.lon])
                        // With a tail selected and playback underway, keep the full track as a faint ghost for context
                        const ghost = tailLength !== 'full' && !!currentPosition
                        // With laps, the track outside them is drawn faintly and each lap in its own colour on top
                        const showLaps = !ghost && lapSegments.length > 0
                        return (
                            <>
                                <Polyline
                                    key={`${activityData.id}-${ghost ? 'ghost' : showLaps ? 'base' : 'full'}`}
                                    positions={points}
                                    pathOptions={
                                        ghost
                                            ? { color: TRACK_COLOR, weight: 2, opacity: 0.15 }
                                            : showLaps
                                              ? { color: TRACK_COLOR, weight: 2, opacity: 0.3 }
                                              : { color: TRACK_COLOR, weight: 4 }
                                    }
                                />
                                {showLaps &&
                                    lapSegments.map(seg => (
                                        <Polyline
                                            key={`lap-${seg.key}-${selectedSegment ? 'd' : 'n'}`}
                                            positions={seg.positions}
                                            pathOptions={{ color: seg.color, weight: 4, opacity: selectedSegment ? 0.2 : 0.9 }}
                                        />
                                    ))}
                                {!ghost && selectedSegment && (
                                    <Polyline
                                        key={`selected-${selection?.key}`}
                                        positions={selectedSegment.positions}
                                        pathOptions={{ color: selectedSegment.color, weight: 6, opacity: 1 }}
                                    />
                                )}
                            </>
                        )
                    })()}
                {/* The race's own marks are drawn with the course below when a race is given */}
                {!(marksSource === 'race' && raceId) && (
                    <CourseMarksLayer marks={marks} source={marksSource} editing={editingMarks} onChange={setEditingMarks} />
                )}
                {tailSegments.map((seg, i) => (
                    <Polyline key={`tail-${i}`} positions={seg.positions} pathOptions={{ color: TRACK_COLOR, weight: 4, opacity: seg.opacity, lineCap: 'butt' }} />
                ))}
                {manoeuvres.map(m => (
                    <CircleMarker
                        key={`man-${m.timestamp}`}
                        center={[m.lat, m.lon]}
                        radius={m.type === 'rounding' ? 7 : 5}
                        pathOptions={{ color: 'white', weight: 1.5, fillColor: MANOEUVRE_STYLE[m.type].color, fillOpacity: 1 }}
                    >
                        <Tooltip direction='top'>
                            {manoeuvreLabel(m)} · {(m.speedBefore * MS_TO_KNOTS).toFixed(1)} →{' '}
                            {(m.speedAfter * MS_TO_KNOTS).toFixed(1)} kn
                        </Tooltip>
                    </CircleMarker>
                ))}
                {currentPosition && <Marker position={currentPosition} icon={boatIcon} interactive={false} zIndexOffset={1000} />}
                {race?.courseBuoys?.flatMap(waypoint => {
                    if (!waypoint.buoy.isStartLine) {
                        return (
                            <Fragment key={waypoint.id}>
                                <Circle center={[waypoint.buoy.lat, waypoint.buoy.lon]} radius={10} />
                            </Fragment>
                        )
                    } else {
                        return (
                            <Fragment key={waypoint.id}>
                                <Marker position={[waypoint.buoy.lat, waypoint.buoy.lon]} icon={markerIcon} />
                                <Marker position={[waypoint.buoy.lat ? waypoint.buoy.lat : 0, waypoint.buoy.lon ? waypoint.buoy.lon : 0]} icon={markerIcon} />
                                <Polyline
                                    positions={[
                                        [waypoint.buoy.lat, waypoint.buoy.lon],
                                        [waypoint.buoy.lat ? waypoint.buoy.lat : 0, waypoint.buoy.lon ? waypoint.buoy.lon : 0]
                                    ]}
                                    color='red'
                                />
                            </Fragment>
                        )
                    }
                })}
                {race?.courseBuoys?.some(w => w.order !== 0) && race.courseBuoys.length >= 2 && (
                    <>
                        {race.courseBuoys.slice(0, -1).map((from, i) => {
                            let positions: [number, number][]
                            const to = race.courseBuoys![i + 1]
                            positions = [
                                [from.buoy.lat, from.buoy.lon],
                                [to.buoy.lat, to.buoy.lon]
                            ]

                            const mid: [number, number] = [(positions[0][0] + positions[1][0]) / 2, (positions[0][1] + positions[1][1]) / 2]
                            const angle = bearing(positions[0][0], positions[0][1], positions[1][0], positions[1][1]) - 90
                            const arrowIcon = L.divIcon({
                                html: `<div style="display:inline-block; transform: rotate(${angle}deg); font-size:18px; line-height:1;">➤</div>`,
                                className: '',
                                iconSize: [20, 20],
                                iconAnchor: [10, 10]
                            })
                            return (
                                <Fragment key={`seg-${from.id}-${to.id}`}>
                                    <Polyline positions={positions} color='blue' weight={2} />
                                    <Marker position={mid} icon={arrowIcon} interactive={false} />
                                </Fragment>
                            )
                        })}
                        {race.courseBuoys.length >= 2 &&
                            (() => {
                                const first = race.courseBuoys[0]
                                const last = race.courseBuoys[race.courseBuoys.length - 1]
                                let positions: [number, number][]

                                positions = [
                                    [last.buoy.lat, last.buoy.lon],
                                    [first.buoy.lat, first.buoy.lon]
                                ]

                                const mid: [number, number] = [(positions[0][0] + positions[1][0]) / 2, (positions[0][1] + positions[1][1]) / 2]
                                const angle = bearing(positions[0][0], positions[0][1], positions[1][0], positions[1][1]) - 90
                                const arrowIcon = L.divIcon({
                                    html: `<div style="display:inline-block; transform: rotate(${angle}deg); font-size:18px; line-height:1;">➤</div>`,
                                    className: '',
                                    iconSize: [20, 20],
                                    iconAnchor: [10, 10]
                                })
                                return (
                                    <Fragment key={`seg-loop-${last.id}-${first.id}`}>
                                        <Polyline positions={positions} color='blue' weight={2} />
                                        <Marker position={mid} icon={arrowIcon} interactive={false} />
                                    </Fragment>
                                )
                            })()}
                    </>
                )}
                <FitBounds buoys={race?.courseBuoys?.map(m => m.buoy)} track={activityData.position} />
                <FitToLap positions={selectedSegment?.positions ?? null} />
            </MapContainer>
            <div className='controls-container' style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', padding: '10px' }}>
                <button onClick={() => setIsPlaying(!isPlaying)} className='control-button play-pause' style={{ fontSize: '1.5rem', padding: '10px' }}>
                    {isPlaying ? '⏸' : '▶️'}
                </button>
                <input
                    type='range'
                    min='0'
                    max={activityData.position ? activityData.position.length - 1 : 0}
                    value={scrubIndex}
                    onChange={handleScrubChange}
                    className='control-slider'
                    style={{ flex: 1, margin: '0 10px', height: '10px' }}
                />
                <button onClick={togglePlaybackSpeed} className='control-button speed-toggle' style={{ fontSize: '1.5rem', padding: '10px' }}>
                    {playbackSpeed}x
                </button>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 10 }}>
                    Tail
                    <select
                        value={String(tailLength)}
                        onChange={e => setTailLength(e.target.value === 'full' ? 'full' : Number(e.target.value))}
                        className='control-select'
                        style={{ padding: '6px', fontSize: '1rem' }}
                    >
                        {TAIL_OPTIONS.map(opt => (
                            <option key={String(opt)} value={String(opt)}>
                                {opt === 'full' ? 'Full track' : `${opt} m`}
                            </option>
                        ))}
                    </select>
                </label>
            </div>
        </div>
    )
}
