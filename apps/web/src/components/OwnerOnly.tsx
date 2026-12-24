import { PageSkeleton } from '@components/layout/PageSkeleton'
import { useClubOwner } from '@hooks/use-club-owner'

// Wraps the club settings pages.
export function OwnerOnly({ children }: { children: React.ReactNode }) {
    const { isOwner, isLoading } = useClubOwner()

    if (isLoading) return <PageSkeleton />
    if (!isOwner) return <p className='p-6'>Only club owners can change these settings.</p>
    return children
}
