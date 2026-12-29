import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import type { RaceType, ResultType } from '@sailviz/types'
import { orpcClient } from '@lib/orpc'
import { raceClock } from '@lib/raceReplay'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'

type LapTimes = Awaited<ReturnType<typeof orpcClient.trackable.event.lapTimes.call>>
type BoatLaps = LapTimes['boats'][number]

const SOURCES = { highres: 'Full log', upload: 'Uploaded GPX', live: 'Live points' }

// What to know before trusting a boat's times. Times are ms.
function notesFor(boat: BoatLaps, recorded: number, retired: boolean, timeIsUp: boolean, nameOf: (resultId: string) => string): string[] {
    if (boat.from === null) return ['No positions from its tracker after its start.']
    const notes: string[] = []
    if (timeIsUp && !retired && boat.place === null) notes.push("No place, because its track doesn't show where it was when time ran out.")
    if (boat.closeTo.length > 0) notes.push(`Too close to call with ${boat.closeTo.map(nameOf).join(' and ')}.`)
    if (boat.place !== null && boat.outOfOrder) notes.push('It passed a mark out of order, so it may be further ahead than this.')
    if (boat.late) notes.push(`Its track starts ${raceClock(boat.from - boat.start)} after its start, so its first laps may be missing.`)
    if (boat.gap) notes.push('Its track has gaps, so laps may be missing.')
    if (boat.source === 'live') notes.push('Timed from the points sent live, which is less accurate.')
    const wide = boat.laps.flatMap((lap, i) => (lap.wide ? [i + 1] : []))
    if (wide.length > 0) notes.push(`Crossed just past the end of the line on lap ${wide.join(', ')}.`)
    if (recorded > 0 && boat.laps.length !== recorded) notes.push(`${boat.laps.length} timed by the tracker, but ${recorded} recorded.`)
    return notes
}

// Each lap's own time, with the time since the boat's start below it. Ends are ms.
function LapCells({ ends, start, columns }: { ends: number[]; start: number; columns: number }) {
    return Array.from({ length: columns }, (_, i) => (
        <TableCell key={i} className='tabular-nums'>
            {i < ends.length && (
                <>
                    {raceClock(ends[i] - (i === 0 ? start : ends[i - 1]))}
                    {i > 0 && <span className='block text-xs text-muted-foreground'>{raceClock(ends[i] - start)}</span>}
                </>
            )}
        </TableCell>
    ))
}

function LapTimesTable({ race, lapTimes }: { race: RaceType; lapTimes: LapTimes }) {
    const timed = new Map(lapTimes.boats.map(boat => [boat.resultId, boat]))
    const rows = race.fleets
        .flatMap(fleet => fleet.results ?? [])
        .flatMap((entry: ResultType) => {
            const boat = timed.get(entry.id)
            const recorded = entry.laps.map(lap => lap.time * 1000).sort((a, b) => a - b)
            return boat ? [{ entry, boat, recorded }] : []
        })
        .sort(
            (a, b) =>
                (a.boat.place ?? Infinity) - (b.boat.place ?? Infinity) || a.entry.SailNumber.localeCompare(b.entry.SailNumber, undefined, { numeric: true })
        )
    if (rows.length === 0) return <p>No boats in this race have a tracker.</p>
    const columns = Math.max(1, ...rows.map(({ boat, recorded }) => Math.max(boat.laps.length, recorded.length)))
    const nameOf = (resultId: string) => rows.find(({ entry }) => entry.id === resultId)?.entry.SailNumber ?? 'another boat'
    // Recorded positions count every boat, so here they are counted again among the boats the trackers placed.
    const pursuit = lapTimes.end !== null
    const timeIsUp = pursuit && lapTimes.end! <= Date.now()
    const recordedOrder = rows
        .filter(({ entry, boat }) => boat.place !== null && entry.PursuitPosition > 0)
        .sort((a, b) => a.entry.PursuitPosition - b.entry.PursuitPosition)
        .map(({ entry }) => entry.id)
    const recordedPlace = (entry: ResultType) => entry.resultCode || recordedOrder.indexOf(entry.id) + 1 || ''

    return (
        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead>Boat</TableHead>
                    <TableHead>Times from</TableHead>
                    {pursuit && <TableHead>Place</TableHead>}
                    {Array.from({ length: columns }, (_, i) => (
                        <TableHead key={i}>Lap {i + 1}</TableHead>
                    ))}
                </TableRow>
            </TableHeader>
            {rows.map(({ entry, boat, recorded }) => {
                const notes = notesFor(boat, recorded.length, entry.resultCode !== '', timeIsUp, nameOf)
                return (
                    <TableBody key={entry.id} className='border-b'>
                        <TableRow className='border-0'>
                            <TableCell rowSpan={2} className='align-top font-medium'>
                                {entry.SailNumber} {entry.Helm}
                            </TableCell>
                            <TableCell>Tracker{boat.source && ` (${SOURCES[boat.source].toLowerCase()})`}</TableCell>
                            {pursuit && <TableCell className='font-medium'>{boat.place}</TableCell>}
                            <LapCells ends={boat.laps.map(lap => lap.time)} start={boat.start} columns={columns} />
                        </TableRow>
                        <TableRow className='border-0 text-muted-foreground'>
                            <TableCell>Recorded</TableCell>
                            {pursuit && <TableCell>{recordedPlace(entry)}</TableCell>}
                            <LapCells ends={recorded} start={boat.start} columns={columns} />
                        </TableRow>
                        {notes.length > 0 && (
                            <TableRow className='border-0'>
                                <TableCell colSpan={columns + (pursuit ? 3 : 2)} className='whitespace-normal pt-0 text-xs text-muted-foreground'>
                                    {notes.join(' ')}
                                </TableCell>
                            </TableRow>
                        )}
                    </TableBody>
                )
            })}
        </Table>
    )
}

function TrackerLapTimes({ race }: { race: RaceType }) {
    const {
        data: lapTimes,
        error,
        refetch,
        isFetching
    } = useQuery(
        orpcClient.trackable.event.lapTimes.queryOptions({
            input: { raceId: race.id },
            // Trackable has to send every track to work these out.
            refetchOnWindowFocus: false,
            staleTime: 60_000,
            retry: false
        })
    )
    if (error) return <p>The lap times can't be loaded: {error.message}</p>
    if (!lapTimes) return <p>Timing laps…</p>
    if (lapTimes.problem) return <p>{lapTimes.problem}</p>
    return (
        <div className='flex min-w-0 flex-col gap-3'>
            {lapTimes.trackingError && <p role='status'>The trackers&apos; tracks can&apos;t be loaded: {lapTimes.trackingError}</p>}
            {lapTimes.status === 'RUNNING' && <p role='status'>Still being tracked. These are the laps so far.</p>}
            {lapTimes.end !== null && (
                <p className='text-sm'>
                    {lapTimes.end <= Date.now()
                        ? 'Places are where the boats were on the course when time ran out, counting only the boats the trackers could place.'
                        : 'Places appear when time runs out.'}
                </p>
            )}
            <LapTimesTable race={race} lapTimes={lapTimes} />
            <Button variant='outline' size='sm' className='self-start' onClick={() => refetch()} disabled={isFetching}>
                <RefreshCw className={isFetching ? 'size-4 animate-spin' : 'size-4'} /> Update
            </Button>
        </div>
    )
}

// Only to compare with the recorded laps: nothing here changes the results.
export function TrackerLapTimesButton({ race }: { race: RaceType }) {
    const [open, setOpen] = useState(false)
    if (!race.trackableEventId || race.fleets.every(fleet => fleet.startTime === 0)) return null
    return (
        <>
            <Button onClick={() => setOpen(true)}>Tracker Lap Times</Button>
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent className='max-h-[90vh] max-w-full overflow-y-auto md:max-w-10/12'>
                    <DialogHeader>
                        <DialogTitle>Tracker lap times</DialogTitle>
                        <DialogDescription>Each lap&apos;s time, with the time since the boat&apos;s start below it. The results still use the recorded laps.</DialogDescription>
                    </DialogHeader>
                    <TrackerLapTimes race={race} />
                </DialogContent>
            </Dialog>
        </>
    )
}
