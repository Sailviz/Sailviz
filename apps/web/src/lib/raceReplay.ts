import type { Position } from '@sailviz/types'

// Where a boat is at a moment of the race, worked out from its track. Times are ms.

// With a longer gap than this between points, a boat waits at the last one instead
// of gliding in a straight line to the next.
const MAX_GAP = 30_000
// Closer points than this say more about GPS noise than about where the boat points.
const MIN_HEADING_DISTANCE = 3 // metres

export type LatLon = [number, number]

export interface BoatState {
    position: LatLon
    heading: number
    // Nothing heard for a while: the boat may no longer be here.
    stale: boolean
}

/** Index of the last point at or before a time; -1 if there is none. */
function indexAt(track: Position[], time: number): number {
    let low = 0
    let high = track.length
    while (low < high) {
        const middle = (low + high) >> 1
        if (track[middle].timestamp <= time) low = middle + 1
        else high = middle
    }
    return low - 1
}

/** Metres north and east from a to b. Good enough over a race course. */
function offset(a: Position, b: Position): { north: number; east: number } {
    const metresPerDegree = 111_320
    return {
        north: (b.lat - a.lat) * metresPerDegree,
        east: (b.lon - a.lon) * metresPerDegree * Math.cos((a.lat * Math.PI) / 180)
    }
}

function headingAt(track: Position[], index: number): number {
    const to = track[Math.min(index + 1, track.length - 1)]
    for (let i = index; i >= 0; i--) {
        const { north, east } = offset(track[i], to)
        if (Math.hypot(north, east) >= MIN_HEADING_DISTANCE) return ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360
    }
    return 0
}

/** Steps of the golden angle keep neighbouring colours apart, however many boats there are. */
export function boatColor(index: number): string {
    return `hsl(${Math.round(index * 137.5) % 360} 85% 42%)`
}

export function boatAt(track: Position[], time: number, maxGap = MAX_GAP): BoatState | null {
    const index = indexAt(track, time)
    if (index < 0) return null
    const from = track[index]
    const to = track[index + 1]
    const heading = headingAt(track, index)
    if (to && to.timestamp - from.timestamp <= maxGap) {
        const part = (time - from.timestamp) / (to.timestamp - from.timestamp)
        return { position: [from.lat + (to.lat - from.lat) * part, from.lon + (to.lon - from.lon) * part], heading, stale: false }
    }
    return { position: [from.lat, from.lon], heading, stale: time - from.timestamp > maxGap }
}

/** The track between two times, ending where the boat is at the second. */
export function trackBetween(track: Position[], start: number, end: number, maxGap = MAX_GAP): LatLon[] {
    const boat = boatAt(track, end, maxGap)
    if (!boat) return []
    const points = track.slice(Math.max(0, indexAt(track, start)), indexAt(track, end) + 1).map((p): LatLon => [p.lat, p.lon])
    return [...points, boat.position]
}

/** Time since the gun, e.g. "12:05", "1:02:05" or "-4:30" before it. */
export function raceClock(ms: number): string {
    const total = Math.floor(ms / 1000)
    const seconds = Math.abs(total)
    const hours = Math.floor(seconds / 3600)
    const minutes = Math.floor((seconds % 3600) / 60)
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${total < 0 ? '-' : ''}${hours > 0 ? `${hours}:${pad(minutes)}` : minutes}:${pad(seconds % 60)}`
}
