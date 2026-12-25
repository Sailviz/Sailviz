import { DialogContent, Dialog, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { orpcClient } from '@lib/orpc'
import type { ResultType } from '@sailviz/types'
import { useQuery } from '@tanstack/react-query'
import RaceReplay, { raceTracksQuery } from '../RaceReplay'
import ActivityMap from '../ActivityMap'

// A tracked boat opens the replay of the whole race. Its uploaded activity is shown
// instead if it had no tracker, or the tracker recorded nothing.
export default function MapDialog({ open, result, onClose }: { open: boolean; result: ResultType | undefined; onClose: () => void }) {
    const { data: fleet } = useQuery(orpcClient.fleet.find.queryOptions({ input: { fleetId: result?.fleetId || '' }, enabled: !!result }))
    const raceId = fleet?.raceId ?? ''
    const tracked = !!result?.trackableParticipantId
    const activityId = result?.activityId ?? ''

    const { data: tracks, isError } = useQuery(raceTracksQuery(raceId, open && tracked))
    const noTrack = isError || (!!tracks && !tracks.boats.some(boat => boat.resultId === result?.id && boat.positions.length > 0))
    // Signing on makes an empty activity, so check that something was uploaded to it.
    const { data: activity, isLoading: checkingUpload } = useQuery(
        orpcClient.activity.find.queryOptions({ input: { activityId }, enabled: open && activityId !== '' && (!tracked || noTrack) })
    )
    const showUpload = (!tracked || noTrack) && !!activity?.s3Key

    return (
        <Dialog open={open} onOpenChange={onClose}>
            <DialogContent className={showUpload ? 'max-w-8/12' : 'max-w-full md:max-w-10/12'}>
                {showUpload ? (
                    <ActivityMap raceId={raceId} windowHeight={600} activityId={activityId} />
                ) : (
                    <>
                        <DialogHeader>
                            <DialogTitle>{tracked ? 'Race replay' : 'Track'}</DialogTitle>
                        </DialogHeader>
                        {checkingUpload ? (
                            <p className='p-6'>Loading tracks…</p>
                        ) : tracked ? (
                            <RaceReplay raceId={raceId} resultId={result?.id} />
                        ) : (
                            <p className='p-6'>This boat had no tracker, and no track has been uploaded for it.</p>
                        )}
                    </>
                )}
            </DialogContent>
        </Dialog>
    )
}
