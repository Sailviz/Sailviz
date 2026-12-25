import { useEffect, useMemo, useState } from 'react'
import { MapContainer, TileLayer } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import { useQuery } from '@tanstack/react-query'
import { orpcClient } from '@lib/orpc'
import { boatColor, type LatLon } from '@lib/raceReplay'
import { lateAfter } from '@lib/trackerStatus'
import { useLiveRace, type LiveRace } from '@hooks/use-live-race'
import { BoatMarker, FitOnce } from './BoatMarker'
import { CourseLayer } from './CourseLayer'

function note(live: LiveRace | undefined): string | null {
    if (!live) return 'Connecting…'
    if (live.status === null) return "This race isn't being tracked."
    if (live.status === 'FINISHED') return 'Tracking has finished for this race.'
    if (!live.connected) return "Can't reach the trackers at the moment. Trying again…"
    if (live.status === 'DRAFT') return "Tracking hasn't started yet."
    if (live.tracks.size === 0) return 'Nothing received from the trackers yet.'
    return null
}

/** The race's course and where its tracked boats are now. `hideUntracked`: show nothing for a race without tracking. */
export default function LiveRaceMap({ raceId, className = 'h-[60vh]', hideUntracked = false }: { raceId: string; className?: string; hideUntracked?: boolean }) {
    const { data: race } = useQuery(orpcClient.race.find.queryOptions({ input: { raceId } }))
    const live = useLiveRace(raceId)
    const [now, setNow] = useState(Date.now)

    useEffect(() => {
        const interval = setInterval(() => setNow(Date.now()), 1000)
        return () => clearInterval(interval)
    }, [])

    // Every tracked boat has its colour from the start, so it doesn't change as others appear
    const entries = useMemo(
        () =>
            (race?.fleets ?? [])
                .flatMap(fleet => fleet.results ?? [])
                .filter(entry => entry.trackableParticipantId)
                .sort((a, b) => a.SailNumber.localeCompare(b.SailNumber, undefined, { numeric: true }))
                .map((entry, i) => ({ id: entry.id, sailNumber: entry.SailNumber, color: boatColor(i) })),
        [race]
    )
    const course = race?.courseBuoys ?? []
    const boats = entries.flatMap(entry => {
        const positions = live?.tracks.get(entry.id)
        return positions?.length ? { ...entry, positions } : []
    })
    const points = [...course.map((mark): LatLon => [mark.buoy.lat, mark.buoy.lon]), ...boats.map(({ positions }): LatLon => [positions.at(-1)!.lat, positions.at(-1)!.lon])]
    const time = now + (live?.clockOffset ?? 0)
    const message = note(live)

    if (hideUntracked && (!live || live.status === null)) return null

    return (
        <div className={`relative z-0 w-full ${className}`}>
            <MapContainer center={[51.6, -1.9]} zoom={9} className='h-full w-full'>
                <TileLayer
                    maxZoom={20}
                    maxNativeZoom={19}
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                    url='https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
                />
                {/* Labels would hide among the boats' sail numbers */}
                <CourseLayer marks={course} labels={false} />
                {boats.map(boat => (
                    // The newest point can be a moment ahead of our clock
                    <BoatMarker key={boat.id} boat={boat} time={Math.max(time, boat.positions.at(-1)!.timestamp)} maxGap={lateAfter(live!.positionRate)} />
                ))}
                {race && <FitOnce points={points} />}
            </MapContainer>
            {message && (
                <p role='status' className='absolute bottom-6 left-2 z-[1000] rounded bg-background/90 px-3 py-1 text-sm shadow'>
                    {message}
                </p>
            )}
        </div>
    )
}
