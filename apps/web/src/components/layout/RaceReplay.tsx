import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { CircleMarker, MapContainer, Marker, Polyline, TileLayer, Tooltip, useMap } from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useQuery } from '@tanstack/react-query'
import { Maximize, Pause, Play, Radio, RefreshCw, Satellite } from 'lucide-react'
import { orpcClient } from '@lib/orpc'
import { boatAt, raceClock, trackBetween, type LatLon } from '@lib/raceReplay'
import type { CourseBuoyType, Position } from '@sailviz/types'
import { Button } from '@components/ui/button'

const PRE_START = 5 * 60_000 // how far the slider goes back before the gun
const TAIL = 60_000 // how much of each boat's track is drawn behind it
const TICK = 100
const SPEEDS = [1, 2, 4, 8, 16, 32]

const HIGHRES_TEXT = 'High-res: the full log from the tracker'
const LIVE_TEXT = 'Live: the points sent during the race'

interface ReplayBoat {
    id: string
    name: string
    sailNumber: string
    color: string
    highres: boolean
    positions: Position[]
}

/** The race's tracks, shared by the replay and anything deciding whether to open it. */
export function raceTracksQuery(raceId: string, enabled = true) {
    return orpcClient.trackable.event.tracks.queryOptions({
        input: { raceId },
        enabled: enabled && raceId !== '',
        // Too much to load again each time the window gets focus.
        refetchOnWindowFocus: false,
        staleTime: 60_000,
        retry: false
    })
}

function boatIcon(color: string, heading: number, highlighted: boolean, faded: boolean) {
    const size = highlighted ? 34 : 24
    return L.divIcon({
        html: `<svg width="${size}" height="${size}" viewBox="-24 -24 48 48" style="transform:rotate(${heading}deg);opacity:${faded ? 0.4 : 1}" xmlns="http://www.w3.org/2000/svg">
            <path d="M0 -23 C6 -13 8.5 0 7 22 L-7 22 C-8.5 0 -6 -13 0 -23 Z" fill="${color}" stroke="${highlighted ? 'black' : 'white'}" stroke-width="3" stroke-linejoin="round"/>
        </svg>`,
        className: '',
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2]
    })
}

function BoatMarker({ boat, time, highlighted }: { boat: ReplayBoat; time: number; highlighted: boolean }) {
    const state = boatAt(boat.positions, time)
    const heading = Math.round((state?.heading ?? 0) / 5) * 5
    const stale = state?.stale ?? false
    const icon = useMemo(() => boatIcon(boat.color, heading, highlighted, stale), [boat.color, heading, highlighted, stale])
    if (!state) return null
    return (
        <>
            <Polyline positions={trackBetween(boat.positions, time - TAIL, time)} pathOptions={{ color: boat.color, weight: highlighted ? 5 : 3 }} />
            <Marker position={state.position} icon={icon} zIndexOffset={highlighted ? 1000 : 0}>
                <Tooltip permanent direction='right' offset={[12, 0]} className={highlighted ? 'font-bold' : ''}>
                    {boat.sailNumber}
                </Tooltip>
            </Marker>
        </>
    )
}

function Course({ marks }: { marks: CourseBuoyType[] }) {
    const course = [...marks].sort((a, b) => a.order - b.order)
    const points = course.map((mark): LatLon => [mark.buoy.lat, mark.buoy.lon])
    return (
        <>
            {course.some(mark => mark.order !== 0) && (
                <Polyline positions={[...points, points[0]]} pathOptions={{ color: 'blue', weight: 2, dashArray: '6 6', opacity: 0.6 }} />
            )}
            {course.map((mark, i) => (
                <Fragment key={mark.id}>
                    <CircleMarker
                        center={points[i]}
                        radius={7}
                        pathOptions={{ color: 'white', weight: 2, fillColor: mark.buoy.isStartLine ? 'green' : 'orange', fillOpacity: 1 }}
                    >
                        <Tooltip>{mark.buoy.name}</Tooltip>
                    </CircleMarker>
                </Fragment>
            ))}
        </>
    )
}

/** Zooms to the tracks once, when they first load. */
function FitOnce({ points }: { points: LatLon[] }) {
    const map = useMap()
    const done = useRef(false)
    useEffect(() => {
        if (done.current || points.length === 0) return
        done.current = true
        map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 17 })
    }, [points, map])
    return null
}

function problem(tracks: { status: string | null; boats: unknown[] }, hasPositions: boolean): string | null {
    if (hasPositions) return null
    if (tracks.status === null) return "This race isn't set up in Trackable."
    if (tracks.boats.length === 0) return 'No boats in this race have a tracker.'
    if (tracks.status === 'DRAFT') return "Tracking hasn't started yet."
    if (tracks.status === 'RUNNING') return 'Nothing received from the trackers yet.'
    return "The trackers didn't record any positions for this race."
}

// Replays every tracked boat of a race on one clock.
export default function RaceReplay({ raceId, resultId }: { raceId: string; resultId?: string }) {
    const { data: race } = useQuery(orpcClient.race.find.queryOptions({ input: { raceId }, enabled: raceId !== '' }))
    const { data: tracks, error, refetch, isFetching } = useQuery(raceTracksQuery(raceId))

    const [highlighted, setHighlighted] = useState(resultId)
    const [chosenTime, setTime] = useState<number | null>(null)
    const [playing, setPlaying] = useState(false)
    const [speed, setSpeed] = useState(8)
    const wrapper = useRef<HTMLDivElement>(null)

    const boats = useMemo((): ReplayBoat[] => {
        const entries = new Map(race?.fleets.flatMap(fleet => fleet.results ?? []).map(entry => [entry.id, entry]))
        const sailNumber = (boat: { resultId: string }) => entries.get(boat.resultId)?.SailNumber ?? ''
        const sorted = [...(tracks?.boats ?? [])].sort((a, b) => sailNumber(a).localeCompare(sailNumber(b), undefined, { numeric: true }))
        return sorted.map((boat, i) => {
            return {
                id: boat.resultId,
                name: entries.get(boat.resultId)?.Helm ?? '',
                sailNumber: sailNumber(boat),
                // Steps of the golden angle keep neighbouring colours apart, however many there are.
                color: `hsl(${Math.round(i * 137.5) % 360} 85% 42%)`,
                highres: boat.highres,
                positions: boat.positions
            }
        })
    }, [race, tracks])

    // The part of the event worth showing. Fleets start one after another, so the
    // clock counts from the first gun.
    const { gun, start, end } = useMemo(() => {
        const tracked = boats.filter(boat => boat.positions.length > 0)
        if (tracked.length === 0) return { gun: null, start: 0, end: 0 }
        const first = Math.min(...tracked.map(boat => boat.positions[0].timestamp))
        const last = Math.max(...tracked.map(boat => boat.positions.at(-1)!.timestamp))
        const starts = race?.fleets.map(fleet => fleet.startTime * 1000).filter(time => time > 0) ?? []
        const gun = starts.length > 0 ? Math.min(...starts) : null
        // No gun, or a race that was reset and run again after its tracking ended.
        if (gun === null || gun >= last) return { gun: null, start: first, end: last }
        return { gun, start: gun - PRE_START, end: last }
    }, [boats, race])
    const time = chosenTime ?? gun ?? start

    const points = useMemo(() => {
        const sailed = boats.flatMap(boat => boat.positions.filter(p => p.timestamp >= start).map((p): LatLon => [p.lat, p.lon]))
        return sailed.length > 0 ? sailed : (race?.courseBuoys ?? []).map((mark): LatLon => [mark.buoy.lat, mark.buoy.lon])
    }, [boats, start, race])

    useEffect(() => {
        if (!playing) return
        let last = Date.now()
        const interval = setInterval(() => {
            const now = Date.now()
            const step = (now - last) * speed
            last = now
            setTime(current => Math.min(end, (current ?? gun ?? start) + step))
        }, TICK)
        return () => clearInterval(interval)
    }, [playing, speed, start, end, gun])

    useEffect(() => {
        if (playing && time >= end) setPlaying(false)
    }, [playing, time, end])

    const togglePlay = () => {
        if (!playing && time >= end) setTime(gun ?? start)
        setPlaying(!playing)
    }

    if (error) return <p className='p-6'>The tracks can't be loaded: {error.message}</p>
    if (!race || !tracks) return <p className='p-6'>Loading tracks…</p>
    const message = problem(tracks, end > 0)
    if (message) return <p className='p-6'>{message}</p>

    const focus = boats.find(boat => boat.id === highlighted)
    return (
        <div ref={wrapper} className='flex h-[75vh] min-w-0 flex-col gap-3 bg-background'>
            <div className='flex min-h-0 flex-1 flex-col gap-3 md:flex-row'>
                <div className='relative z-0 min-h-0 flex-1'>
                    <MapContainer center={[51.6, -1.9]} zoom={9} className='h-full w-full'>
                        <TileLayer
                            maxZoom={20}
                            maxNativeZoom={19}
                            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                            url='https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
                        />
                        <Course marks={race.courseBuoys ?? []} />
                        {focus && (
                            <Polyline key={focus.id} positions={trackBetween(focus.positions, start, end)} pathOptions={{ color: focus.color, weight: 2, opacity: 0.4 }} />
                        )}
                        {boats.map(boat => (
                            <BoatMarker key={boat.id} boat={boat} time={time} highlighted={boat.id === highlighted} />
                        ))}
                        <FitOnce points={points} />
                    </MapContainer>
                </div>
                <div className='flex max-h-32 flex-col gap-1 overflow-y-auto md:max-h-none md:w-56'>
                    {boats.map(boat => (
                        <button
                            key={boat.id}
                            type='button'
                            aria-pressed={boat.id === highlighted}
                            onClick={() => setHighlighted(boat.id === highlighted ? undefined : boat.id)}
                            className={`flex items-center gap-2 rounded px-2 py-1 text-left text-sm hover:bg-accent ${boat.id === highlighted ? 'bg-accent font-bold' : ''}`}
                        >
                            <span className='size-3 shrink-0 rounded-sm' style={{ background: boat.color }} />
                            <span className='flex-1 truncate'>
                                {boat.sailNumber} {boat.name}
                            </span>
                            {boat.positions.length === 0 ? (
                                <span className='text-muted-foreground'>No data</span>
                            ) : boat.highres ? (
                                <span title={HIGHRES_TEXT}>
                                    <Satellite className='size-4' aria-label='High-res' />
                                </span>
                            ) : (
                                <span title={LIVE_TEXT}>
                                    <Radio className='size-4' aria-label='Live' />
                                </span>
                            )}
                        </button>
                    ))}
                    <div className='mt-auto space-y-1 pt-2 text-xs text-muted-foreground'>
                        <p className='flex items-center gap-1'>
                            <Satellite className='size-3 shrink-0' /> High-res log
                        </p>
                        <p className='flex items-center gap-1'>
                            <Radio className='size-3 shrink-0' /> Live points
                        </p>
                    </div>
                </div>
            </div>
            {tracks.status === 'RUNNING' && (
                <div className='flex items-center gap-2 text-sm'>
                    Still being tracked. This is the race so far.
                    <Button size='sm' variant='outline' onClick={() => refetch()} disabled={isFetching}>
                        <RefreshCw className='size-4' /> Update
                    </Button>
                </div>
            )}
            <div className='flex items-center gap-3'>
                <Button size='icon' aria-label={playing ? 'Pause' : 'Play'} onClick={togglePlay}>
                    {playing ? <Pause /> : <Play />}
                </Button>
                <span className='w-20 text-center text-lg tabular-nums' aria-label='Race time'>
                    {raceClock(time - (gun ?? start))}
                </span>
                <input
                    type='range'
                    aria-label='Time in the race'
                    className='min-w-0 flex-1'
                    min={start}
                    max={end}
                    step={1000}
                    value={time}
                    onChange={e => setTime(Number(e.target.value))}
                />
                <Button variant='outline' aria-label='Playback speed' onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])}>
                    {speed}x
                </Button>
                <Button
                    size='icon'
                    variant='outline'
                    aria-label='Full screen'
                    onClick={() => (document.fullscreenElement ? document.exitFullscreen() : wrapper.current?.requestFullscreen())}
                >
                    <Maximize />
                </Button>
            </div>
        </div>
    )
}
