import { useQuery } from '@tanstack/react-query'
import { useLoaderData } from '@tanstack/react-router'
import { client, type Session } from '@sailviz/auth/client'

// Whether the user owns the active club. This only decides what the browser shows:
// the API refuses settings changes from anyone who isn't an owner.
export function useClubOwner() {
    const session: Session | null = useLoaderData({ from: `__root__` })
    const orgId = session?.session?.activeOrganizationId ?? null

    const { data: role, isLoading } = useQuery({
        queryKey: ['clubRole', session?.user?.id, orgId],
        queryFn: async () => (await client.organization.getActiveMember()).data?.role ?? null,
        enabled: orgId !== null
    })

    return { isOwner: orgId !== null && (role?.split(',').includes('owner') ?? false), isLoading }
}
