import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useLoaderData } from '@tanstack/react-router'
import { type Session } from '@sailviz/auth/client'
import { orpcClient } from '@lib/orpc'

// The active club's horns and whether they are connected, and a way to sound them all.
export function useHorns() {
    const session: Session | null = useLoaderData({ from: `__root__` })
    const queryClient = useQueryClient()

    const listOptions = orpcClient.horn.list.queryOptions({
        enabled: Boolean(session?.session?.activeOrganizationId),
        refetchInterval: 5_000
    })
    const { data: horns } = useQuery(listOptions)

    const soundHorns = useMutation(
        orpcClient.horn.sound.mutationOptions({
            // Never held back until the network returns: a late signal is worse than none.
            networkMode: 'always',
            onSuccess: ({ missed }) => {
                // Shows them as disconnected at once
                if (missed.length > 0) queryClient.invalidateQueries({ queryKey: listOptions.queryKey })
            }
        })
    )

    // All the horns go in one request, so that they sound together. The list is read
    // when the signal is given, as the race timer can hold on to an old copy of this.
    const sound = (duration: number) => {
        const serialNumbers = queryClient.getQueryData(listOptions.queryKey)?.map(horn => horn.serialNumber) ?? []
        if (serialNumbers.length > 0) soundHorns.mutate({ serialNumbers, duration })
    }

    return { horns, sound, error: soundHorns.error }
}
