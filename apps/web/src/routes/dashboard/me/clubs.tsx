import { orpcClient } from '@lib/orpc'
import { type Session } from '@lib/session'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, useLoaderData } from '@tanstack/react-router'
import * as Types from '@sailviz/types'
import { Button } from '@components/ui/button'
import { StarIcon } from 'lucide-react'
import PageContainer from '@components/layout/page-container'
export const Route = createFileRoute('/Dashboard/me/clubs')({
    component: RouteComponent
})

// Its own component because each card loads its club's banner with a hook, and the number of cards in a list changes.
function ClubCard({ club, starred, onStar }: { club: Types.Org; starred: boolean; onStar: () => void }) {
    const banner = useQuery(orpcClient.image.orgBanner.queryOptions({ input: { orgId: club.id } })).data

    return (
        <Link to={'/dashboard/me/club/' + club.name} className='flex flex-col w-full max-w-96 p-6 border-2 rounded shadow-xl'>
            <div className='relative'>
                <Button
                    variant='outline'
                    size='icon'
                    className='rounded-full absolute -top-4 -right-4'
                    aria-label={starred ? 'Remove from starred clubs' : 'Add to starred clubs'}
                    onClick={e => {
                        e.preventDefault()
                        onStar()
                    }}
                >
                    {starred ? <StarIcon color='gold' fill='gold' /> : <StarIcon />}
                </Button>
                <img src={banner || 'https://placehold.co/600x300'} alt='' width={600} height={300} />
            </div>
            <h2 className='text-2xl text-gray-700'>{club.name}</h2>
        </Link>
    )
}

function RouteComponent() {
    const queryClient = useQueryClient()
    const session: Session = useLoaderData({ from: `__root__` })
    const orgs = useQuery(orpcClient.organization.all.queryOptions()).data as Types.Org[]

    const favouriteOrgs = useQuery(orpcClient.user.favouriteOrgs.queryOptions()).data as Types.userFavouriteOrgsType[]

    const addFavouriteMutation = useMutation(orpcClient.user.addFavourite.mutationOptions())

    const addFavourite = async (orgId: string) => {
        console.log('Adding favourite organization:', orgId)
        try {
            await addFavouriteMutation.mutateAsync({ orgId })
            await queryClient.invalidateQueries({
                queryKey: orpcClient.user.favouriteOrgs.key({ type: 'query' })
            })
        } catch (error) {
            console.error('Error adding favourite organization:', error)
        }
    }

    const removeFavouriteMutation = useMutation(orpcClient.user.removeFavourite.mutationOptions())
    const removeFavourite = async (orgId: string) => {
        console.log('Removing favourite organization:', orgId)
        try {
            await removeFavouriteMutation.mutateAsync({ orgId })
            await queryClient.invalidateQueries({
                queryKey: orpcClient.user.favouriteOrgs.key({ type: 'query' })
            })
        } catch (error) {
            console.error('Error removing favourite organization:', error)
        }
    }

    if (!session.user || !orgs) {
        return <div>Loading...</div>
    }

    const favouriteIds = favouriteOrgs?.map(favourite => favourite.orgId) ?? []
    const sortedOrgs = [...orgs].sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()))

    return (
        <PageContainer scrollable={true}>
            <div className='flex flex-1 flex-col space-y-4 md:px-6'>
                <h1 className='text-2xl font-bold mb-4'>Starred Clubs</h1>
                <div className='flex flex-row flex-wrap gap-6'>
                    {sortedOrgs
                        .filter(org => favouriteIds.includes(org.id))
                        .map(club => (
                            <ClubCard key={club.id} club={club} starred={true} onStar={() => removeFavourite(club.id)} />
                        ))}
                </div>
                <h1 className='text-2xl font-bold my-4'>All Clubs</h1>
                <div className='flex flex-row flex-wrap gap-6'>
                    {sortedOrgs
                        .filter(org => !favouriteIds.includes(org.id))
                        .map(club => (
                            <ClubCard key={club.id} club={club} starred={false} onStar={() => addFavourite(club.id)} />
                        ))}
                </div>
            </div>
        </PageContainer>
    )
}
