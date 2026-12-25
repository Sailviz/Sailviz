import { OwnerOnly } from '@components/OwnerOnly'
import { createFileRoute, useLoaderData } from '@tanstack/react-router'
import { PageSkeleton } from '@components/layout/PageSkeleton'
import { AVAILABLE_PERMISSIONS, userHasPermission } from '@components/helpers/users'
import { title } from '@components/layout/home/primitaves'
import { type Session } from '@sailviz/auth/client'
import { useQuery } from '@tanstack/react-query'
import { orpcClient } from '@lib/orpc'
import { TrackableConnection } from '@components/TrackableConnection'
import { TrackableStartSetting } from '@components/TrackableStartSetting'
import { PublicLiveMapSetting } from '@components/PublicLiveMapSetting'
import BuoyTable from '@components/tables/BuoyTable'
import CreateBuoyDialog from '@components/layout/dashboard/CreateBuoyModal'

function Page() {
    const session: Session = useLoaderData({ from: `__root__` })

    const { data: org } = useQuery(orpcClient.organization.session.queryOptions())

    if (session == undefined || org == null) {
        return <PageSkeleton />
    }

    if (!org.orgData!.trackableEnabled) {
        return (
            <div>
                <p>Trackable is not enabled for your club, contact support for more information</p>
            </div>
        )
    }

    if (!userHasPermission(session.user, AVAILABLE_PERMISSIONS.trackableView)) {
        return (
            <div>
                <p> These Settings are unavailable to you.</p>
            </div>
        )
    }

    return (
        <div>
            <div className='p-6'>
                <h1 className={title({ color: 'blue' })}>Trackable Settings</h1>
            </div>
            <TrackableConnection />
            <TrackableStartSetting />
            <PublicLiveMapSetting />
            <BuoyTable />
            <CreateBuoyDialog />
        </div>
    )
}

export const Route = createFileRoute('/Dashboard/Trackable/')({
    component: () => (
        <OwnerOnly>
            <Page />
        </OwnerOnly>
    )
})
