import { useEffect, useMemo, useRef, useState } from 'react'
import { MapContainer, Polyline, TileLayer } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ChartLine, FileUp, Maximize, Pause, Play, Radio, RefreshCw, Satellite } from 'lucide-react'
import { orpcClient } from '@lib/orpc'
import { boatColor, raceClock, trackBetween, type LatLon } from '@lib/raceReplay'
import type { Position } from '@sailviz/types'
import { Button } from '@components/ui/button'
import { BoatMarker, FitOnce } from './BoatMarker'
import { CourseLayer } from './CourseLayer'

const PRE_START = 5 * 60_000 // how far the slider goes back before the gun
const TICK = 100
const SPEEDS = [1, 2, 4, 8, 16, 32]

// Where a boat's track came from.
const SOURCES = {
    highres: { Icon: Satellite, label: 'High-res', legend: 'High-res log', text: 'High-res: the full log from the tracker' },
    upload: { Icon: FileUp, label: 'Uploaded', legend: 'Uploaded GPX', text: 'Uploaded: a GPX file from the sailor' },
    live: { Icon: Radio, label: 'Live', legend: 'Live points', text: 'Live: the points sent during the race' }
}

interface ReplayBoat {
    id: string
    name: string
    sailNumber: string
    color: string
    source: keyof typeof SOURCES | null
    activityId: string | null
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

function problem(tracks: { status: string | null; trackingError: string | null; boats: unknown[] }, hasPositions: boolean): string | null {
    if (hasPositions) return null
    if (tracks.trackingError) return `The tracks can't be loaded: ${tracks.trackingError}`
    if (tracks.status === null) return "This race isn't set up in Trackable, and nobody has uploaded a track of it."
    if (tracks.boats.length === 0) return 'No boats in this race have a tracker, and nobody has uploaded a track.'
    if (tracks.status === 'DRAFT') return "Tracking hasn't started yet."
    if (tracks.status === 'RUNNING') return 'Nothing received from the trackers yet.'
    return "The trackers didn't record any positions for this race."
}

function SourceIcon({ source }: { source: ReplayBoat['source'] }) {
    if (source === null) return <span className='text-muted-foreground'>No data</span>
    const { Icon, label, text } = SOURCES[source]
    return (
        <span title={text}>
            <Icon className='size-4' aria-label={label} />
        </span>
    )
}

// Replays a race on one clock: every boat with a tracker or an uploaded track.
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
                color: boatColor(i),
                source: boat.source,
                activityId: boat.activityId,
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
                        {/* Labels would hide among the boats' sail numbers */}
                        <CourseLayer marks={race.courseBuoys ?? []} labels={false} />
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
                        <div key={boat.id} className='flex items-center gap-1'>
                            <button
                                type='button'
                                aria-pressed={boat.id === highlighted}
                                onClick={() => setHighlighted(boat.id === highlighted ? undefined : boat.id)}
                                className={`flex min-w-0 flex-1 items-center gap-2 rounded px-2 py-1 text-left text-sm hover:bg-accent ${boat.id === highlighted ? 'bg-accent font-bold' : ''}`}
                            >
                                <span className='size-3 shrink-0 rounded-sm' style={{ background: boat.color }} />
                                <span className='flex-1 truncate'>
                                    {boat.sailNumber} {boat.name}
                                </span>
                                <SourceIcon source={boat.source} />
                            </button>
                            {/* Keeps the icons in line where there is no analysis */}
                            <span className='flex size-7 shrink-0'>
                                {boat.activityId && (
                                    <Button asChild size='icon' variant='ghost' className='m-0 size-7'>
                                        <Link
                                            to='/Dashboard/me/activity/$activityId'
                                            params={{ activityId: boat.activityId }}
                                            title='Analysis: laps, tacks and gybes'
                                            aria-label={`Analysis of ${boat.sailNumber}`}
                                        >
                                            <ChartLine />
                                        </Link>
                                    </Button>
                                )}
                            </span>
                        </div>
                    ))}
                    <div className='mt-auto space-y-1 pt-2 text-xs text-muted-foreground'>
                        {Object.values(SOURCES).map(({ Icon, legend }) => (
                            <p key={legend} className='flex items-center gap-1'>
                                <Icon className='size-3 shrink-0' /> {legend}
                            </p>
                        ))}
                        <p className='flex items-center gap-1'>
                            <ChartLine className='size-3 shrink-0' /> Analysis
                        </p>
                    </div>
                </div>
            </div>
            {tracks.trackingError && (
                <div role='status' className='flex items-center gap-2 text-sm'>
                    Boats may be missing. The trackers&apos; tracks can&apos;t be loaded: {tracks.trackingError}
                    <Button size='sm' variant='outline' onClick={() => refetch()} disabled={isFetching}>
                        <RefreshCw className='size-4' /> Try Again
                    </Button>
                </div>
            )}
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
