import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { orpcClient } from '@lib/orpc'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'

export function TrackableStartSetting() {
    const queryClient = useQueryClient()
    const { data: club } = useQuery(orpcClient.organization.session.queryOptions())
    const setWait = useMutation(
        orpcClient.trackable.setWaitToStart.mutationOptions({
            onSuccess: () => queryClient.invalidateQueries({ queryKey: orpcClient.organization.session.key() })
        })
    )

    if (!club?.orgData) return null

    return (
        <div className='mx-6 mb-6 max-w-xl space-y-2'>
            <p>If tracking can't start</p>
            <Select
                value={club.orgData.trackableWaitToStart ? 'wait' : 'continue'}
                disabled={setWait.isPending}
                onValueChange={value => setWait.mutate({ wait: value === 'wait' })}
            >
                <SelectTrigger aria-label="If tracking can't start" className='w-full'>
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value='continue'>Start the race anyway</SelectItem>
                    <SelectItem value='wait'>Wait for Trackable</SelectItem>
                </SelectContent>
            </Select>
            {setWait.error && <p className='text-sm text-destructive'>{setWait.error.message}</p>}
        </div>
    )
}
