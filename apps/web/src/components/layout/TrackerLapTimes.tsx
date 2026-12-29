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
function notesFor(boat: BoatLaps, gun: number, recorded: number): string[] {
    if (boat.from === null) return ['No positions from its tracker after the gun.']
    const notes: string[] = []
    if (boat.late) notes.push(`Its track starts ${raceClock(boat.from - gun)} after the gun, so its first laps may be missing.`)
    if (boat.gap) notes.push('Its track has gaps, so laps may be missing.')
    if (boat.source === 'live') notes.push('Timed from the points sent live, which is less accurate.')
    const wide = boat.laps.flatMap((lap, i) => (lap.wide ? [i + 1] : []))
    if (wide.length > 0) notes.push(`Crossed just past the end of the line on lap ${wide.join(', ')}.`)
    if (recorded > 0 && boat.laps.length !== recorded) notes.push(`${boat.laps.length} timed by the tracker, but ${recorded} recorded.`)
    return notes
}

// Each lap's own time, with the time since the gun below it. Ends are ms.
function LapCells({ ends, gun, columns }: { ends: number[]; gun: number; columns: number }) {
    return Array.from({ length: columns }, (_, i) => (
        <TableCell key={i} className='tabular-nums'>
            {i < ends.length && (
                <>
                    {raceClock(ends[i] - (i === 0 ? gun : ends[i - 1]))}
                    {i > 0 && <span className='block text-xs text-muted-foreground'>{raceClock(ends[i] - gun)}</span>}
                </>
            )}
        </TableCell>
    ))
}

function LapTimesTable({ race, lapTimes }: { race: RaceType; lapTimes: LapTimes }) {
    const timed = new Map(lapTimes.boats.map(boat => [boat.resultId, boat]))
    const rows = race.fleets
        .flatMap(fleet => (fleet.results ?? []).map((entry: ResultType) => ({ entry, gun: fleet.startTime * 1000 })))
        .flatMap(({ entry, gun }) => {
            const boat = timed.get(entry.id)
            const recorded = entry.laps.map(lap => lap.time * 1000).sort((a, b) => a - b)
            return boat ? [{ entry, gun, boat, recorded }] : []
        })
        .sort((a, b) => a.entry.SailNumber.localeCompare(b.entry.SailNumber, undefined, { numeric: true }))
    if (rows.length === 0) return <p>No boats in this race have a tracker.</p>
    const columns = Math.max(1, ...rows.map(({ boat, recorded }) => Math.max(boat.laps.length, recorded.length)))

    return (
        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead>Boat</TableHead>
                    <TableHead>Times from</TableHead>
                    {Array.from({ length: columns }, (_, i) => (
                        <TableHead key={i}>Lap {i + 1}</TableHead>
                    ))}
                </TableRow>
            </TableHeader>
            {rows.map(({ entry, gun, boat, recorded }) => {
                const notes = notesFor(boat, gun, recorded.length)
                return (
                    <TableBody key={entry.id} className='border-b'>
                        <TableRow className='border-0'>
                            <TableCell rowSpan={2} className='align-top font-medium'>
                                {entry.SailNumber} {entry.Helm}
                            </TableCell>
                            <TableCell>Tracker{boat.source && ` (${SOURCES[boat.source].toLowerCase()})`}</TableCell>
                            <LapCells ends={boat.laps.map(lap => lap.time)} gun={gun} columns={columns} />
                        </TableRow>
                        <TableRow className='border-0 text-muted-foreground'>
                            <TableCell>Recorded</TableCell>
                            <LapCells ends={recorded} gun={gun} columns={columns} />
                        </TableRow>
                        {notes.length > 0 && (
                            <TableRow className='border-0'>
                                <TableCell colSpan={columns + 2} className='whitespace-normal pt-0 text-xs text-muted-foreground'>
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
                        <DialogDescription>Each lap&apos;s time, with the time since the gun below it. The results still use the recorded laps.</DialogDescription>
                    </DialogHeader>
                    <TrackerLapTimes race={race} />
                </DialogContent>
            </Dialog>
        </>
    )
}
