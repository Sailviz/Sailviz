import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import type { RaceType } from '@sailviz/types'
import { orpcClient } from '@lib/orpc'
import { trackerHealth, type TrackerHealth } from '@lib/trackerStatus'

export interface BoatTracker {
    health: TrackerHealth
    /** Ms since it was heard, when `at`. */
    heardAgo: number | null
    at: number
    battery: number | null
}

/** How the trackers in a race are doing, for the race screens. */
export function useTrackers(race: RaceType | undefined) {
    const tracked = !!race?.trackableEventId && race.fleets.some(fleet => fleet.results?.some(result => result.trackableParticipantId))
    // Until when the answers of woken trackers are still coming in
    const [wakingUntil, setWakingUntil] = useState(0)

    const query = useQuery(
        orpcClient.trackable.event.trackers.queryOptions({
            input: { raceId: race?.id ?? '' },
            enabled: tracked,
            refetchInterval: () => (Date.now() < wakingUntil ? 2_000 : 10_000),
            retry: false
        })
    )
    const wake = useMutation(
        orpcClient.trackable.event.wakeTrackers.mutationOptions({
            // They are asked one a second
            onSuccess: ({ asked }) => {
                setWakingUntil(Date.now() + asked * 1000 + 5_000)
                query.refetch()
            }
        })
    )

    const { data, dataUpdatedAt: at } = query
    const running = data?.status === 'RUNNING'
    const trackers = new Map(
        data?.boats.map(({ resultId, heardAgo, battery }): [string, BoatTracker] => [
            resultId,
            { health: trackerHealth(heardAgo, data.positionRate, running), heardAgo, battery, at }
        ])
    )
    return { tracked, status: data?.status, trackers, failed: query.isError, wake, waking: wake.isPending || Date.now() < wakingUntil }
}
