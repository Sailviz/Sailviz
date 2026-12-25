import { useState } from 'react'
import { MapPinned, Radio } from 'lucide-react'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@components/ui/dialog'
import type { useTrackers } from '@hooks/use-trackers'
import LiveRaceMap from '../LiveRaceMap'

/** The race screens' tracker summary, wake-up before the start, and live map. */
export function RaceTrackingBar({ raceId, tracking }: { raceId: string; tracking: ReturnType<typeof useTrackers> }) {
    const { tracked, status, trackers, failed, wake, waking } = tracking
    const [mapOpen, setMapOpen] = useState(false)
    if (!tracked) return null

    const good = [...trackers.values()].filter(tracker => tracker.health === 'good').length
    const problem = wake.error?.message ?? (wake.data?.gateways === 0 ? 'No Trackable gateway is connected' : null)
    return (
        <div className='ml-auto flex items-center gap-2 px-3 text-sm'>
            <span role='status' className={`hidden whitespace-nowrap md:inline ${failed || problem ? 'text-destructive' : 'text-muted-foreground'}`}>
                {failed ? "Can't check the trackers" : (problem ?? (status ? `${good} of ${trackers.size} trackers heard` : ''))}
            </span>
            {status === 'DRAFT' && (
                <Button
                    variant='outline'
                    title='Turns their GPS on. It turns off again after 30 minutes if the race does not start.'
                    disabled={waking}
                    onClick={() => wake.mutate({ raceId })}
                >
                    <Radio className='size-4' /> {waking ? 'Waking…' : 'Wake Up Trackers'}
                </Button>
            )}
            <Button variant='outline' onClick={() => setMapOpen(true)}>
                <MapPinned className='size-4' /> Live Map
            </Button>
            <Dialog open={mapOpen} onOpenChange={setMapOpen}>
                <DialogContent className='max-w-full md:max-w-10/12'>
                    <DialogHeader>
                        <DialogTitle>Live map</DialogTitle>
                    </DialogHeader>
                    <LiveRaceMap raceId={raceId} className='h-[75vh]' />
                </DialogContent>
            </Dialog>
        </div>
    )
}
