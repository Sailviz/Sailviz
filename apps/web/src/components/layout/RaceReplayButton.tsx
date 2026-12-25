import { useState } from 'react'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@components/ui/dialog'
import type { RaceType } from '@sailviz/types'
import { useQuery } from '@tanstack/react-query'
import RaceReplay, { raceTracksQuery } from './RaceReplay'

// Only for races that have started, with tracking set up or a track that someone uploaded.
export function RaceReplayButton({ race }: { race: RaceType }) {
    const [open, setOpen] = useState(false)
    const started = race.fleets.some(fleet => fleet.startTime > 0)
    // Signing on makes an empty activity, so having one doesn't mean that something was uploaded.
    const mayHaveUploads = started && !race.trackableEventId && race.fleets.some(fleet => fleet.results?.some(entry => entry.activityId))
    const { data: tracks } = useQuery(raceTracksQuery(race.id, mayHaveUploads))
    const uploaded = tracks?.boats.some(boat => boat.positions.length > 0)
    if (!started || !(race.trackableEventId || uploaded)) return null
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
