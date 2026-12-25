import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { orpcClient } from '@lib/orpc'
import { Switch } from '@components/ui/switch'

export function PublicLiveMapSetting() {
    const queryClient = useQueryClient()
    const { data: club } = useQuery(orpcClient.organization.session.queryOptions())
    const setPublic = useMutation(
        orpcClient.trackable.setPublicLiveMap.mutationOptions({
            onSuccess: () => queryClient.invalidateQueries({ queryKey: orpcClient.organization.session.key() })
        })
    )

    if (!club?.orgData) return null

    return (
        <div className='mx-6 mb-6 max-w-xl space-y-2'>
            <label className='flex items-center justify-between gap-4'>
                Show the live map to everyone
                <Switch checked={club.orgData.publicLiveMap} disabled={setPublic.isPending} onCheckedChange={isPublic => setPublic.mutate({ isPublic })} />
            </label>
            <p className='text-sm text-muted-foreground'>
                Anyone can see where your boats are during a race, with their sail numbers. Turn this off to show it only to people logged in to your club. Results aren&apos;t
                affected.
            </p>
            {setPublic.error && <p className='text-sm text-destructive'>{setPublic.error.message}</p>}
        </div>
    )
}
