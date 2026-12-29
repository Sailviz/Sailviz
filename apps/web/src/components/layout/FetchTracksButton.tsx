import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { RaceType } from '@sailviz/types'
import { orpcClient } from '@lib/orpc'
import { Button } from '@components/ui/button'

// Trackers upload their full log after a race, and SailViz is told when they do.
// This is for when a log seems to be missing.
export function FetchTracksButton({ race }: { race: RaceType }) {
    const queryClient = useQueryClient()
    const fetchTracks = useMutation(
        orpcClient.trackable.event.fetchTracks.mutationOptions({
            onSuccess: () =>
                Promise.all([
                    queryClient.invalidateQueries({ queryKey: orpcClient.trackable.event.tracks.key({ input: { raceId: race.id } }) }),
                    queryClient.invalidateQueries({ queryKey: orpcClient.trackable.event.lapTimes.key({ input: { raceId: race.id } }) }),
                    queryClient.invalidateQueries({ queryKey: orpcClient.race.find.key({ type: 'query' }) })
                ])
        })
    )

    if (!race.trackableEventId || race.fleets.every(fleet => fleet.startTime === 0)) return null
    const { data, error, isPending } = fetchTracks
    return (
        <>
            <Button disabled={isPending} onClick={() => fetchTracks.mutate({ raceId: race.id })}>
                {isPending ? 'Fetching…' : 'Fetch High-Res Tracks'}
            </Button>
            <div role='status' className='w-full text-center text-sm'>
                {error && <p className='text-destructive'>Tracks not fetched: {error.message}</p>}
                {data && (
                    <p>
                        {data.tracked === 0
                            ? 'No boats in this race have a tracker.'
                            : `${data.highres} of ${data.tracked} trackers have uploaded. ${data.updated} ${data.updated === 1 ? 'activity' : 'activities'} updated.`}
                        {data.missing.length > 0 && ` Not uploaded yet: ${data.missing.join(', ')}.`}
                    </p>
                )}
            </div>
        </>
    )
}
