import { useQuery } from '@tanstack/react-query'
import { useLoaderData } from '@tanstack/react-router'
import { type Session } from '@sailviz/auth/client'
import { orpcClient } from '@lib/orpc'

// Whether SailViz can talk to Trackable for the active club, checked every minute.
// Undefined until known, and without an active club.
export function useTrackableStatus() {
    const session: Session | null = useLoaderData({ from: `__root__` })

    const { data } = useQuery(
        orpcClient.trackable.status.queryOptions({
            enabled: Boolean(session?.session?.activeOrganizationId),
            refetchInterval: 60_000
        })
    )
    return data?.state
}
