import { useState } from 'react'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@components/ui/dialog'
import type { RaceType } from '@sailviz/types'
import RaceReplay from './RaceReplay'

// Only for races that have started with tracking set up.
export function RaceReplayButton({ race }: { race: RaceType }) {
    const [open, setOpen] = useState(false)
    if (!race.trackableEventId || race.fleets.every(fleet => fleet.startTime === 0)) return null
    return (
        <>
            <Button onClick={() => setOpen(true)}>Replay</Button>
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent className='max-w-full md:max-w-10/12'>
                    <DialogHeader>
                        <DialogTitle>Race replay</DialogTitle>
                    </DialogHeader>
                    <RaceReplay raceId={race.id} />
                </DialogContent>
            </Dialog>
        </>
    )
}
