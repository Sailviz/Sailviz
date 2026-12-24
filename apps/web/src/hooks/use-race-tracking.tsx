import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import type { Org, RaceType } from '@sailviz/types'
import { orpcClient } from '@lib/orpc'
import { Button } from '@components/ui/button'
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@components/ui/alert-dialog'

type Problem = { reason: string; blockedBy: { raceId: string; name: string }[]; canRetry: boolean }

// Starts and stops a race's tracking for the race screens. The club chooses whether
// a race waits for Trackable or starts without it. Render `dialog` on the screen.
export function useRaceTracking(race: RaceType | undefined, club: Org | undefined) {
    const startEvent = useMutation(orpcClient.trackable.event.start.mutationOptions())
    const stopEvent = useMutation(orpcClient.trackable.event.stop.mutationOptions())

    const [problem, setProblem] = useState<Problem | null>(null)
    // The start sequence, held until tracking runs. Null when the race didn't wait.
    const [heldStart, setHeldStart] = useState<(() => Promise<void>) | null>(null)
    const [busy, setBusy] = useState(false)

    const enabled = club?.orgData?.trackableEnabled ?? false
    const waits = club?.orgData?.trackableWaitToStart ?? false

    // Asks for tracking to start. Returns what went wrong, or null.
    const requestStart = async (): Promise<Problem | null> => {
        try {
            const { reason, blockedBy } = await startEvent.mutateAsync({ raceId: race!.id })
            return reason === null ? null : { reason, blockedBy, canRetry: true }
        } catch (error) {
            return { reason: error instanceof Error ? error.message : "Can't reach SailViz", blockedBy: [], canRetry: true }
        }
    }

    const start = async (startSequence: () => Promise<void>) => {
        if (busy) return
        if (!enabled) return startSequence()

        if (!waits) {
            // Without an event there is nothing to start; the race's page says so.
            if (!race!.trackableEventId) return startSequence()
            // The pop-up waits for the sequence's flag window to open, or that would
            // cover it.
            const [, result] = await Promise.allSettled([startSequence(), requestStart()])
            if (result.status === 'fulfilled') setProblem(result.value)
            return
        }

        let found: Problem | null = { reason: "This race isn't set up in Trackable. You can set it up on the race's page.", blockedBy: [], canRetry: false }
        if (race!.trackableEventId) {
            setBusy(true)
            found = await requestStart()
            setBusy(false)
        }
        if (found === null) return startSequence()
        setHeldStart(() => startSequence)
        setProblem(found)
    }

    const close = () => {
        setProblem(null)
        setHeldStart(null)
    }

    const runHeldStart = () => {
        heldStart?.()
        close()
    }

    const retry = async () => {
        setBusy(true)
        const found = await requestStart()
        setBusy(false)
        if (found) setProblem(found)
        else runHeldStart()
    }

    const stopOthersAndRetry = async () => {
        setBusy(true)
        try {
            for (const other of problem!.blockedBy) {
                const { stopError } = await stopEvent.mutateAsync({ raceId: other.raceId })
                if (stopError) {
                    setProblem({ ...problem!, reason: stopError })
                    return
                }
            }
        } catch (error) {
            setProblem({ ...problem!, reason: error instanceof Error ? error.message : "Can't reach SailViz" })
            return
        } finally {
            setBusy(false)
        }
        await retry()
    }

    // For when the race is scored. Scoring carries on if this fails.
    const stop = async () => {
        if (!race?.trackableEventId) return
        try {
            const { stopError } = await stopEvent.mutateAsync({ raceId: race.id })
            if (stopError) alert(`Tracking couldn't be stopped: ${stopError}`)
        } catch {
            alert("Tracking couldn't be stopped")
        }
    }

    const others = problem?.blockedBy.map(other => other.name).join(', ')

    const dialog = (
        <AlertDialog open={problem !== null}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>Tracking hasn't started</AlertDialogTitle>
                    <AlertDialogDescription asChild>
                        <div className='space-y-2'>
                            <p>{problem?.reason}</p>
                            {others && <p>Still being tracked: {others}. Stopping it ends its tracking for good.</p>}
                            <p>{heldStart ? "The start sequence hasn't begun." : "The race is running, but boats aren't being tracked."}</p>
                        </div>
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter className='sm:flex-wrap'>
                    <Button variant='outline' disabled={busy} onClick={close}>
                        {heldStart ? 'Cancel' : 'Carry on without tracking'}
                    </Button>
                    {heldStart && (
                        <Button variant='outline' disabled={busy} onClick={runHeldStart}>
                            Start without tracking
                        </Button>
                    )}
                    {others && (
                        <Button variant='red' disabled={busy} onClick={stopOthersAndRetry}>
                            {heldStart ? 'Stop tracking it and start' : 'Stop tracking it and try again'}
                        </Button>
                    )}
                    {problem?.canRetry && (
                        <Button disabled={busy} onClick={retry}>
                            {busy ? 'Trying' : 'Try again'}
                        </Button>
                    )}
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    )

    return { start, stop, dialog, waiting: busy && problem === null }
}
