import { useState } from 'react'
import * as Types from '@sailviz/types'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { formatDuration, lapColor, legKey, type TrackSelection } from '@lib/activityLaps'

const MS_TO_KNOTS = 1.943844

type Metric = 'time' | 'speed' | 'distance' | 'tacks'

const METRICS: { id: Metric; label: string }[] = [
    { id: 'time', label: 'Time' },
    { id: 'speed', label: 'Avg speed' },
    { id: 'distance', label: 'Distance sailed' },
    { id: 'tacks', label: 'Tacks & gybes' }
]

const KIND_LABEL: Record<Types.ActivityLeg['kind'], string> = {
    upwind: 'Upwind',
    reach: 'Reach',
    downwind: 'Downwind',
    unknown: ''
}

/** Value of a leg for a metric, and whether lower is better. */
function metricValue(leg: Types.ActivityLeg, metric: Metric): number {
    switch (metric) {
        case 'time':
            return leg.duration
        case 'speed':
            return leg.avgSpeed
        case 'distance':
            return leg.distance
        case 'tacks':
            return leg.tacks + leg.gybes
    }
}
const LOWER_IS_BETTER: Record<Metric, boolean> = { time: true, speed: false, distance: true, tacks: true }

function formatMetric(value: number, metric: Metric): string {
    switch (metric) {
        case 'time':
            return formatDuration(value)
        case 'speed':
            return `${(value * MS_TO_KNOTS).toFixed(1)} kn`
        case 'distance':
            return `${Math.round(value)} m`
        case 'tacks':
            return String(value)
    }
}

/** Difference from the best, e.g. "+0:12", "−0.4 kn", "+35 m". */
function formatDiff(value: number, best: number, metric: Metric): string {
    const diff = value - best
    switch (metric) {
        case 'time':
            return `+${formatDuration(diff)}`
        case 'speed':
            return `−${(Math.abs(diff) * MS_TO_KNOTS).toFixed(1)} kn`
        case 'distance':
            return `+${Math.round(diff)} m`
        case 'tacks':
            return `+${diff}`
    }
}

interface LegRow {
    from: string
    to: string
    kind: Types.ActivityLeg['kind']
    courseDistance: number | null
    /** The lap's leg for each lap column, or null if that lap has no such leg. */
    cells: (Types.ActivityLeg | null)[]
    legIndexes: (number | null)[]
}

/**
 * Each leg of the course compared across laps: one row per leg, one column per
 * lap, best in each row highlighted and the rest shown against it. Clicking a
 * cell highlights that leg on the map.
 */
export function LegComparison({
    laps,
    selection,
    onSelect
}: {
    laps: Types.ActivityLap[]
    selection: TrackSelection | null
    onSelect: (selection: TrackSelection | null) => void
}) {
    const [metric, setMetric] = useState<Metric>('time')
    const lapsWithLegs = laps.filter(l => l.legs && l.legs.length > 0)
    if (lapsWithLegs.length < 2) return null

    // Rows: legs in the order they're first sailed
    const rows: LegRow[] = []
    lapsWithLegs.forEach((lap, column) => {
        lap.legs!.forEach((leg, legIndex) => {
            let row = rows.find(r => r.from === leg.from && r.to === leg.to)
            if (!row) {
                row = {
                    from: leg.from,
                    to: leg.to,
                    kind: 'unknown',
                    courseDistance: leg.courseDistance,
                    cells: lapsWithLegs.map(() => null),
                    legIndexes: lapsWithLegs.map(() => null)
                }
                rows.push(row)
            }
            row.cells[column] = leg
            row.legIndexes[column] = legIndex
        })
    })
    // Point of sail: what most laps agree on (a wind shift can change it on one lap)
    for (const row of rows) {
        const counts = new Map<Types.ActivityLeg['kind'], number>()
        for (const leg of row.cells) if (leg && leg.kind !== 'unknown') counts.set(leg.kind, (counts.get(leg.kind) ?? 0) + 1)
        row.kind = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'unknown'
    }

    const best = (row: LegRow) => {
        const values = row.cells.filter((c): c is Types.ActivityLeg => c !== null).map(c => metricValue(c, metric))
        return LOWER_IS_BETTER[metric] ? Math.min(...values) : Math.max(...values)
    }
    // Only rows sailed on every lap make a fair combined best
    const completeRows = rows.filter(r => r.cells.every(c => c !== null))
    const bestLegsTime = completeRows.reduce((sum, r) => sum + Math.min(...r.cells.map(c => c!.duration)), 0)
    const fastestLap = Math.min(...lapsWithLegs.map(l => l.duration))
    const multipleRaces = new Set(lapsWithLegs.map(l => l.race)).size > 1

    return (
        <div className='space-y-2'>
            <div className='flex flex-wrap items-center gap-2'>
                {METRICS.map(m => (
                    <button
                        key={m.id}
                        type='button'
                        onClick={() => setMetric(m.id)}
                        className={`rounded border px-2 py-1 text-sm ${metric === m.id ? 'bg-primary text-primary-foreground' : 'bg-background'}`}
                    >
                        {m.label}
                    </button>
                ))}
            </div>
            <p className='text-sm text-muted-foreground'>
                Best in each row is highlighted; others show how far off it they were. Click a cell to see that leg on the map.
            </p>
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead>Leg</TableHead>
                        {lapsWithLegs.map(lap => (
                            <TableHead key={`${lap.race}-${lap.number}`} className='text-right'>
                                <span className='inline-flex items-center gap-1'>
                                    <span className='inline-block h-2.5 w-2.5 rounded-full' style={{ backgroundColor: lapColor(laps.indexOf(lap)) }} />
                                    {multipleRaces ? `R${lap.race} ` : ''}Lap {lap.number}
                                </span>
                            </TableHead>
                        ))}
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {rows.map(row => {
                        const rowBest = best(row)
                        return (
                            <TableRow key={`${row.from}-${row.to}`}>
                                <TableCell>
                                    <div className='font-medium'>
                                        {row.from} → {row.to}
                                    </div>
                                    <div className='text-xs text-muted-foreground'>
                                        {[KIND_LABEL[row.kind], row.courseDistance !== null ? `${row.courseDistance} m` : ''].filter(Boolean).join(' · ')}
                                    </div>
                                </TableCell>
                                {row.cells.map((leg, column) => {
                                    if (!leg) return <TableCell key={column} className='text-right text-muted-foreground'>–</TableCell>
                                    const lap = lapsWithLegs[column]
                                    const key = legKey(lap, row.legIndexes[column]!)
                                    const value = metricValue(leg, metric)
                                    const isBest = value === rowBest
                                    const selected = selection?.key === key
                                    return (
                                        <TableCell
                                            key={column}
                                            onClick={() => onSelect(selected ? null : { key, start: leg.start, end: leg.end })}
                                            className={`cursor-pointer text-right tabular-nums ${selected ? 'bg-muted' : ''}`}
                                            title={`${formatDuration(leg.duration)} · ${(leg.avgSpeed * MS_TO_KNOTS).toFixed(1)} kn · ${leg.distance} m sailed · ${leg.tacks} tacks, ${leg.gybes} gybes`}
                                        >
                                            <div className={isBest ? 'font-bold text-green-700 dark:text-green-400' : ''}>{formatMetric(value, metric)}</div>
                                            {!isBest && <div className='text-xs text-muted-foreground'>{formatDiff(value, rowBest, metric)}</div>}
                                        </TableCell>
                                    )
                                })}
                            </TableRow>
                        )
                    })}
                </TableBody>
                {metric === 'time' && completeRows.length === rows.length && (
                    <TableFooter className='bg-muted/50 text-foreground'>
                        <TableRow>
                            <TableCell colSpan={lapsWithLegs.length + 1}>
                                Best legs combined: <span className='font-semibold tabular-nums'>{formatDuration(bestLegsTime)}</span>
                                <span className='text-muted-foreground'>
                                    {' '}
                                    ({formatDuration(fastestLap - bestLegsTime)} quicker than your fastest lap)
                                </span>
                            </TableCell>
                        </TableRow>
                    </TableFooter>
                )}
            </Table>
        </div>
    )
}
