import PageContainer from '@components/layout/page-container'
import { DataTableSkeleton } from '@components/ui/table/data-table-skeleton'
import UserResultsTable from '@features/user/results-table'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { Suspense } from 'react'
import { HomeScreenTip } from '@features/signOn/home-screen-tip'
import { orpcClient } from '@lib/orpc'
import { entriesToClaim, forgetClaimedEntries } from '@lib/phoneEntries'

function Page() {
    const { saved, problem } = Route.useLoaderData()
    return (
        <PageContainer scrollable={false}>
            <div className='flex flex-1 flex-col space-y-4'>
                {saved && <HomeScreenTip />}
                {problem && <p className='font-bold text-red-600'>Your entry isn't saved here yet. Check your signal, then load this page again.</p>}
                <Suspense fallback={<DataTableSkeleton columnCount={3} rowCount={10} />}>
                    <UserResultsTable />
                </Suspense>
            </div>
        </PageContainer>
    )
}

export const Route = createFileRoute('/Dashboard/me/races')({
    // Links the entries they chose to save after signing on from a phone, so that they
    // are in the list when it opens.
    loader: async ({ context }) => {
        // the home screen icon opens this page, whether or not they are still logged in
        if (!context.auth) throw redirect({ to: '/Login' })
        const tokens = entriesToClaim()
        if (tokens.length === 0) return { saved: false, problem: false }
        try {
            const { claimed } = await orpcClient.signOn.claim.call({ tokens })
            forgetClaimedEntries()
            return { saved: claimed > 0, problem: false }
        } catch {
            return { saved: false, problem: true }
        }
    },
    component: Page
})
