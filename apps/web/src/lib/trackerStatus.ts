// How a tracker is doing, from how long ago it was heard. A few missed reports are normal over radio.

const MISSED_LATE = 6
const MISSED_LOST = 24
const LOW_BATTERY = 20 // percent
// Before the race a tracker only answers when asked, so an answer counts for a while
const CHECKED_FOR = 15 * 60_000

export type TrackerHealth = 'good' | 'late' | 'lost' | 'unknown'

/** A tracker that reports every `rate` seconds is late after this many ms. */
export function lateAfter(rate: number): number {
    return Math.max(30_000, rate * MISSED_LATE * 1000)
}

export function trackerHealth(heardAgo: number | null, rate: number, running: boolean): TrackerHealth {
    if (!running) return heardAgo !== null && heardAgo <= CHECKED_FOR ? 'good' : 'unknown'
    if (heardAgo === null || heardAgo > Math.max(120_000, rate * MISSED_LOST * 1000)) return 'lost'
    return heardAgo > lateAfter(rate) ? 'late' : 'good'
}

export const isBatteryLow = (battery: number | null) => battery !== null && battery < LOW_BATTERY

/** E.g. "10 s ago", "3 min ago", "2 h ago". */
export function agoText(ms: number): string {
    const seconds = Math.round(ms / 1000)
    if (seconds < 90) return `${seconds} s ago`
    const minutes = Math.round(seconds / 60)
    if (minutes < 90) return `${minutes} min ago`
    const hours = Math.round(minutes / 60)
    return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`
}
