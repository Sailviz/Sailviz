/**
 * How often to reload a list of entries (ms). Sailors sign on from their phones, which
 * closes when the first fleet gets its start time.
 */
export function untilStart(fleets: { startTime: number }[] | undefined) {
    return fleets?.every(fleet => fleet.startTime === 0) ? 5000 : (false as const)
}
