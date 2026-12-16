import { Fragment } from 'react'
import * as Types from '@sailviz/types'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { formatDuration, lapColor, lapKey, type TrackSelection } from '@lib/activityLaps'

const MS_TO_KNOTS = 1.943844
const METRES_PER_NM = 1852

const METHOD_LABEL: Record<Types.LapAnalysis['method'], string> = {
    startLine: 'Laps timed at the start/finish line.',
    courseMark: 'Laps timed at the first course mark',
    inferredMark:
        'No course marks for this race, so the marks (yellow, numbered) were inferred from where the boat keeps rounding, and laps are timed at Mark 1. Use Edit marks on the map to correct them.',
    none: ''
}

/**
 * Laps found in the activity, grouped by race. Clicking a lap highlights it on
 * the map; clicking it again clears the selection.
 */
export function LapTable({
    lapAnalysis,
    selection,
    onSelect
}: {
    lapAnalysis: Types.LapAnalysis
    selection: TrackSelection | null
    onSelect: (selection: TrackSelection | null) => void
}) {
    const { laps } = lapAnalysis
    const races = [...new Set(laps.map(l => l.race))]
    const multipleRaces = races.length > 1

    // Fastest lap in each race, shown in bold
    const fastest = new Map<number, string>()
    for (const race of races) {
        const best = laps.filter(l => l.race === race).reduce((a, b) => (b.duration < a.duration ? b : a))
        fastest.set(race, lapKey(best))
    }

    const methodLabel =
        lapAnalysis.method === 'courseMark' && lapAnalysis.mark?.name ? `${METHOD_LABEL.courseMark} (${lapAnalysis.mark.name}).` : METHOD_LABEL[lapAnalysis.method]

    return (
        <div className='space-y-2'>
            <p className='text-sm text-muted-foreground'>{methodLabel} Click a lap to highlight it on the map.</p>
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead className='w-6' />
                        <TableHead>Lap</TableHead>
                        <TableHead>Start</TableHead>
                        <TableHead className='text-right'>Time</TableHead>
                        <TableHead className='text-right'>Distance</TableHead>
                        <TableHead className='text-right'>Avg speed</TableHead>
                        <TableHead className='text-right'>Tacks</TableHead>
                        <TableHead className='text-right'>Gybes</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {races.map(race => {
                        const raceLaps = laps.filter(l => l.race === race)
                        const raceTime = raceLaps.reduce((a, l) => a + l.duration, 0)
                        return (
                            <Fragment key={race}>
                                {multipleRaces && (
                                    <TableRow className='bg-muted/40 hover:bg-muted/40'>
                                        <TableCell />
                                        <TableCell colSpan={2} className='font-medium'>
                                            Race {race}
                                        </TableCell>
                                        <TableCell className='text-right font-medium tabular-nums'>{formatDuration(raceTime)}</TableCell>
                                        <TableCell colSpan={4} />
                                    </TableRow>
                                )}
                                {raceLaps.map(lap => {
                                    const key = lapKey(lap)
                                    const index = laps.indexOf(lap)
                                    const selected = key === selection?.key
                                    return (
                                        <TableRow
                                            key={key}
                                            data-state={selected ? 'selected' : undefined}
                                            className='cursor-pointer'
                                            onClick={() => onSelect(selected ? null : { key, start: lap.start, end: lap.end })}
                                        >
                                            <TableCell>
                                                <span className='inline-block h-3 w-3 rounded-full' style={{ backgroundColor: lapColor(index) }} />
                                            </TableCell>
                                            <TableCell>{lap.number}</TableCell>
                                            <TableCell className='tabular-nums'>{new Date(lap.start).toLocaleTimeString()}</TableCell>
                                            <TableCell className={`text-right tabular-nums ${fastest.get(race) === key ? 'font-bold' : ''}`}>
                                                {formatDuration(lap.duration)}
                                            </TableCell>
                                            <TableCell className='text-right tabular-nums'>{(lap.distance / METRES_PER_NM).toFixed(2)} NM</TableCell>
                                            <TableCell className='text-right tabular-nums'>{(lap.avgSpeed * MS_TO_KNOTS).toFixed(1)} kn</TableCell>
                                            <TableCell className='text-right tabular-nums'>{lap.tacks}</TableCell>
                                            <TableCell className='text-right tabular-nums'>{lap.gybes}</TableCell>
                                        </TableRow>
                                    )
                                })}
                            </Fragment>
                        )
                    })}
                </TableBody>
            </Table>
        </div>
    )
}
