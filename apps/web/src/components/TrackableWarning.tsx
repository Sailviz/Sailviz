import { useTrackableStatus } from '@hooks/use-trackable-status'
import { Alert, AlertDescription, AlertTitle } from '@components/ui/alert'

const MESSAGES = {
    noKey: "This club hasn't added its Trackable API key. A club owner can add it under Settings, Trackable.",
    rejected: "Trackable doesn't accept this club's API key. A club owner can replace it under Settings, Trackable.",
    unreachable: "SailViz can't reach Trackable."
}

// Shown when the club uses Trackable but SailViz can't talk to it.
export function TrackableWarning() {
    const state = useTrackableStatus()

    if (!state || state === 'off' || state === 'connected') return null

    return (
        <div className='p-2'>
            <Alert variant='destructive'>
                <AlertTitle>Trackable disconnected</AlertTitle>
                <AlertDescription>{MESSAGES[state]} Racing works as normal, but boats won't be tracked.</AlertDescription>
            </Alert>
        </div>
    )
}
