import type { RaceType } from '@sailviz/types'

/** Whether a race is being sailed now: started, not abandoned, and not over. */
export function isRaceLive(race: RaceType): boolean {
    if (race.abandoned) return false
    const starts = race.fleets.map(fleet => fleet.startTime).filter(time => time !== 0)
    if (starts.length === 0) return false
    if (race.Type === 'Pursuit') {
        // Everyone finishes at the same time
        return starts[0] + race.series!.settings.pursuitLength * 60 > Date.now() / 1000
    }
    return race.fleets.flatMap(fleet => fleet.results ?? []).some(result => result.finishTime === 0 && result.resultCode === '')
}
