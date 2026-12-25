import { DialogContent, Dialog, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { orpcClient } from '@lib/orpc'
import type { ResultType } from '@sailviz/types'
import { useQuery } from '@tanstack/react-query'
import RaceReplay, { raceTracksQuery } from '../RaceReplay'
import ActivityMap from '../ActivityMap'

// A boat with a track opens the replay of the whole race. Its uploaded activity is shown
// by itself if none of it was sailed during the race.
export default function MapDialog({ open, result, onClose }: { open: boolean; result: ResultType | undefined; onClose: () => void }) {
    const { data: fleet } = useQuery(orpcClient.fleet.find.queryOptions({ input: { fleetId: result?.fleetId || '' }, enabled: !!result }))
    const raceId = fleet?.raceId ?? ''
    const { data: tracks, isError } = useQuery(raceTracksQuery(raceId, open))
    const boat = tracks?.boats.find(boat => boat.resultId === result?.id)
    const activityId = boat?.positions.length === 0 ? boat.activityId : null

    return (
        <Dialog open={open} onOpenChange={onClose}>
            <DialogContent className={activityId ? 'max-w-8/12' : 'max-w-full md:max-w-10/12'}>
                {activityId ? (
                    <ActivityMap windowHeight={600} activityId={activityId} />
                ) : (
                    <>
                        <DialogHeader>
                            <DialogTitle>{tracks && !boat ? 'Track' : 'Race replay'}</DialogTitle>
                        </DialogHeader>
                        {boat || isError ? (
                            <RaceReplay raceId={raceId} resultId={result?.id} />
                        ) : (
                            <p className='p-6'>{tracks ? 'This boat had no tracker, and no track has been uploaded for it.' : 'Loading tracks…'}</p>
                        )}
                    </>
                )}
            </DialogContent>
        </Dialog>
    )
}
