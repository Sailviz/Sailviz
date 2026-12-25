import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import dayjs from 'dayjs'
import { orpcClient } from '@lib/orpc'
import type { RaceType } from '@sailviz/types'
import { Button } from '@components/ui/button'

/** How old a buoy's position is, e.g. "12 min ago" or "24/12 at 14:05". */
export function positionAge(at: Date | null | undefined): string {
    if (!at) return 'age unknown'
    const minutes = Math.round((Date.now() - at.getTime()) / 60_000)
    if (minutes < 1) return 'just now'
    if (minutes < 60) return `${minutes} min ago`
    return dayjs(at).format('DD/MM [at] HH:mm')
}

// Moves the course's buoys to where their trackers are, for the race officer to check
// on the map. Trackers that are asleep are woken, and can be asked again once their GPS has a position.
export function MoveableBuoys({ race }: { race: RaceType }) {
    const queryClient = useQueryClient()
    const { data: org } = useQuery(orpcClient.organization.session.queryOptions())
    const update = useMutation(
        orpcClient.race.course.updatePositions.mutationOptions({
            onSettled: () => queryClient.invalidateQueries({ queryKey: orpcClient.race.find.key({ type: 'query' }) })
        })
    )

    const hasMoveable = race.courseBuoys?.some(mark => mark.buoy.isMoveable) ?? false
    if (!org?.orgData?.trackableEnabled) return null
    const whyNot = race.fleets.some(fleet => fleet.startTime !== 0)
        ? 'The race has started, so its buoy positions are fixed.'
        : hasMoveable
          ? null
          : 'This course has no moveable buoys.'

    return (
        <>
            <Button variant='warning' className='m-2' disabled={update.isPending || whyNot !== null} onClick={() => update.mutate({ raceId: race.id })}>
                {update.isPending ? 'Asking the trackers…' : 'Update Moveable Buoy Positions'}
            </Button>
            {whyNot && <p className='mx-2 max-w-72 text-sm text-muted-foreground'>{whyNot}</p>}
            <div role='status' className='mx-2 max-w-72 text-sm'>
                {update.error && <p className='text-destructive'>Positions not updated: {update.error.message}</p>}
                {update.data?.gateways === 0 && update.data.buoys.some(buoy => buoy.outcome === 'noReply') && (
                    <p className='text-destructive'>No Trackable gateway is connected, so the trackers couldn't be asked.</p>
                )}
                {update.data?.buoys.map(({ name, outcome, positionAt }) => (
                    <p key={name} className={outcome === 'updated' ? '' : 'text-destructive'}>
                        <b>{name}</b>:{' '}
                        {outcome === 'updated'
                            ? 'updated'
                            : outcome === 'waking'
                              ? `no reply. Its GPS has been asked to turn on, so try again in a minute. Showing its last known position (${positionAge(positionAt)}).`
                              : outcome === 'noReply'
                                ? `no reply. Showing its last known position (${positionAge(positionAt)}).`
                                : outcome === 'noTracker'
                                  ? 'not updated, it has no tracker.'
                                  : "not updated, Trackable doesn't have its tracker."}
                    </p>
                ))}
                {update.data && <p>Check the course on the map before starting.</p>}
            </div>
        </>
    )
}
