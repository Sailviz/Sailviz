import type * as Types from '@sailviz/types'

// Distinct colours for laps on the map and in the lap table, cycled if there are more laps.
// Kept clear of the track's magenta.
const LAP_COLORS = ['#2563eb', '#16a34a', '#ea580c', '#7c3aed', '#0d9488', '#ca8a04', '#db2777', '#4d7c0f']

export function lapColor(index: number): string {
    return LAP_COLORS[index % LAP_COLORS.length]
}

/** A stretch of the track picked in the lap or leg tables, to highlight on the map. */
export interface TrackSelection {
    key: string
    start: number // ms
    end: number // ms
}

/** Stable key for a lap, used to select it in the table and on the map. */
export function lapKey(lap: Types.ActivityLap): string {
    return `${lap.race}-${lap.number}`
}

/** The laps of an analysis; older analyses stored `{}` here. */
export function lapsOf(analysis: Types.Activity['activityAnalysis']): Types.LapAnalysis | null {
    const laps = analysis?.laps as Types.LapAnalysis | undefined
    return laps && Array.isArray(laps.laps) ? laps : null
}

export function formatDuration(ms: number): string {
    const total = Math.round(ms / 1000)
    const h = Math.floor(total / 3600)
    const m = Math.floor((total % 3600) / 60)
    const s = total % 60
    const mmss = `${String(m).padStart(h ? 2 : 1, '0')}:${String(s).padStart(2, '0')}`
    return h ? `${h}:${mmss}` : mmss
}

/** Stable key for a leg of a lap. */
export function legKey(lap: Types.ActivityLap, legIndex: number): string {
    return `${lapKey(lap)}-leg-${legIndex}`
}
