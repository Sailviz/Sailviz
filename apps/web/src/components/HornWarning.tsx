import { useHorns } from '@hooks/use-horns'
import { Alert, AlertDescription, AlertTitle } from '@components/ui/alert'

// Shown to the race officer when a horn won't sound. `error` is from the last signal.
export function HornWarning({ error }: { error: Error | null }) {
    const { horns } = useHorns()
    const disconnected = horns?.filter(horn => !horn.connected) ?? []

    if (!error && disconnected.length === 0) return null

    return (
        <div className='p-2'>
            <Alert variant='destructive'>
                <AlertTitle>{error ? 'The last horn signal failed' : 'Horn disconnected'}</AlertTitle>
                <AlertDescription>{error ? error.message : `${disconnected.map(horn => horn.name).join(', ')} won't sound. Check the power and network.`}</AlertDescription>
            </Alert>
        </div>
    )
}
