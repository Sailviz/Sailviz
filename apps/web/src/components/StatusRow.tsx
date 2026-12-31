import { useTrackableStatus } from '@hooks/use-trackable-status'
import { useHorns } from '@hooks/use-horns'

function StatusItem({ label, connected }: { label: string; connected: boolean }) {
    return (
        <div className='flex items-center gap-2'>
            <span className={`h-2 w-2 rounded-full ${connected ? 'bg-green-500' : 'bg-red-500'}`} />
            {label} {connected ? 'connected' : 'disconnected'}
        </div>
    )
}

// The row at the bottom of the club home page: what the club's equipment is
// connected to.
export function StatusRow() {
    const trackable = useTrackableStatus()
    const { horns } = useHorns()

    return (
        <div className='mt-auto flex flex-wrap items-center gap-6 border-t px-6 py-3 text-sm text-muted-foreground empty:hidden'>
            {trackable && trackable !== 'off' && <StatusItem label='Trackable' connected={trackable === 'connected'} />}
            {horns?.map(horn => (
                <StatusItem key={horn.serialNumber} label={`Horn (${horn.name})`} connected={horn.connected} />
            ))}
        </div>
    )
}
