import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { RaceType } from '@sailviz/types'
import { orpcClient } from '@lib/orpc'
import { Alert, AlertDescription, AlertTitle } from '@components/ui/alert'
import { Button } from '@components/ui/button'

// For a race that was added while Trackable couldn't be reached. Only before the
// start: trackers are linked to the event as boats sign on.
export function RaceEventBanner({ race }: { race: RaceType }) {
    const queryClient = useQueryClient()
    const { data: club } = useQuery(orpcClient.organization.session.queryOptions())
    const createEvent = useMutation(
        orpcClient.trackable.event.create.mutationOptions({
            onSuccess: () => queryClient.invalidateQueries({ queryKey: orpcClient.race.find.key({ type: 'query' }) })
        })
    )

    const started = race.fleets.some(fleet => fleet.startTime !== 0)
    if (!club?.orgData?.trackableEnabled || race.trackableEventId || race.abandoned || started) return null

    return (
        <Alert variant='destructive'>
            <AlertTitle>This race isn't set up in Trackable</AlertTitle>
            <AlertDescription className='flex flex-wrap items-center justify-between gap-2'>
                <p>{createEvent.error ? createEvent.error.message : "Boats won't be tracked until its event is created."}</p>
                <Button disabled={createEvent.isPending} onClick={() => createEvent.mutate({ raceId: race.id })}>
                    {createEvent.isPending ? 'Creating' : 'Create event'}
                </Button>
            </AlertDescription>
        </Alert>
    )
}
