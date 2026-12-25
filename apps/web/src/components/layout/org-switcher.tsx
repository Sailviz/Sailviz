import * as React from 'react'
import { ChevronsUpDown, Plus, ShieldCheck } from 'lucide-react'

import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuTrigger
} from '@components/ui/dropdown-menu'
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from '@components/ui/sidebar'
import { client, type Session } from '@sailviz/auth/client'
import * as Types from '@sailviz/types'
import { useEffect } from 'react'
import { useLoaderData, useRouter } from '@tanstack/react-router'
import { useIsAdminArea } from '@hooks/use-admin-area'

export function OrgSwitcher() {
    const { isMobile } = useSidebar()
    const router = useRouter()
    const [active, setActive] = React.useState<Types.Org | null>(null)
    const [orgList, setOrgList] = React.useState<Types.Org[]>([])
    const [enabled, setEnabled] = React.useState(true)

    const orgs = client.useListOrganizations()
    // The old admin club, replaced by the Admin entry below. Its members still belong to it.
    const clubs = React.useMemo(() => orgs.data?.filter(org => org.id !== 'admin-id'), [orgs.data])
    const session: Session = useLoaderData({ from: `__root__` })
    const isAdminArea = useIsAdminArea()
    // The club list is only loaded once per page load, so it can be from before this
    // login: refused while signed out, or someone else's clubs.
    const userId = session?.user?.id
    useEffect(() => {
        if (userId) orgs.refetch()
    }, [userId])

    const isAdmin = session?.user?.role?.split(',').includes('admin') ?? false

    useEffect(() => {
        const organizations: Types.Org[] = []
        if (!session) {
            console.error('No session data available in OrgSwitcher')
            return
        }
        console.log('Session in OrgSwitcher:', session)
        if ((session as any).error) {
            router.navigate({ to: '/' })
            return
        }
        if (enabled) {
            clubs?.forEach(org => {
                organizations.push({
                    name: org.name,
                    logo: org.logo || '',
                    id: org.id,
                    slug: org.slug,
                    stripeCustomerId: '',
                    orgData: {} as Types.OrgDataType
                })
            })
            setOrgList(organizations)
        } else {
            // set to first org in list if not on personal page and org list is enabled, otherwise set to null for personal
            if (clubs && clubs.length > 0) {
                console.log('Setting active org to first in list:', clubs)
                setActive({
                    name: clubs[0].name,
                    logo: clubs[0].logo || '',
                    id: clubs[0].id,
                    slug: clubs[0].slug,
                    stripeCustomerId: '',
                    orgData: {} as Types.OrgDataType
                })
            }
        }
        // The session can arrive after the clubs: a password login doesn't reload the page.
    }, [clubs, enabled, session])

    useEffect(() => {
        async function fetchActiveOrg() {
            try {
                console.log('Fetching active organization for session:', session)
                if (session.user.startPage == 'dashboard/me') {
                    const org = await client.organization.getFullOrganization()
                    if (!org.data) {
                        setActive(null)
                        return
                    }
                    setActive({
                        name: org.data.name,
                        logo: org.data.logo || '',
                        id: org.data.id,
                        slug: org.data.slug,
                        orgData: {} as Types.OrgDataType,
                        stripeCustomerId: ''
                    })
                } else {
                    // disable changing org if the user has a specific start up page.
                    setEnabled(false)
                }
            } catch (error) {
                console.error('Error fetching active organization:', error)
            }
        }
        fetchActiveOrg()
    }, [session])

    function setActiveOrganization(org: Types.Org) {
        setActive(org)
        client.organization
            .setActive({
                organizationId: org.id,
                organizationSlug: org.slug
            })
            .then(async () => {
                // Now re-run route loaders so pages depending on loaders refresh.
                try {
                    await router.invalidate()
                } catch {}
                router.navigate({ to: '/dashboard' })
            })
    }

    function setPersonal() {
        // Immediately update local state so UI shows personal area
        setActive(null)
        client.organization
            .setActive({
                organizationId: null,
                organizationSlug: ''
            })
            .then(() => {
                // Navigate to personal area. server RPCs use authenticated user context.
                router.navigate({ to: '/dashboard/me' })
            })
    }

    // Render even when active is null; show personal as the selected state
    const isPersonal = active === null
    const displayName = isAdminArea ? 'Admin' : isPersonal ? 'My Races' : (active?.name ?? '')
    const displayLogo = isPersonal ? '' : (active?.logo ?? '')

    return (
        <SidebarMenu>
            <SidebarMenuItem>
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <SidebarMenuButton size='lg' className='data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground'>
                            <div className='bg-sidebar-primary text-sidebar-primary-foreground flex aspect-square size-8 items-center justify-center rounded-lg'>
                                {isAdminArea ? <ShieldCheck className='size-4' /> : displayLogo ? <img src={displayLogo} className='size-4' /> : <div className='size-4' />}
                            </div>
                            <div className='grid flex-1 text-left text-sm leading-tight'>
                                <span className='truncate font-semibold'>{displayName}</span>
                            </div>
                            <ChevronsUpDown className='ml-auto' />
                        </SidebarMenuButton>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                        className='w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg'
                        align='start'
                        side={isMobile ? 'bottom' : 'right'}
                        sideOffset={4}
                    >
                        {isAdmin && (
                            <>
                                <DropdownMenuItem onClick={() => router.navigate({ to: '/admin' })} className='gap-2 p-2'>
                                    <div className='flex size-6 items-center justify-center rounded-sm border'>
                                        <ShieldCheck className='size-4 shrink-0' />
                                    </div>
                                    Admin
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                            </>
                        )}
                        <DropdownMenuLabel className='text-muted-foreground text-xs'>Organisations</DropdownMenuLabel>
                        {/* Personal / Me option */}
                        {enabled && (
                            <DropdownMenuItem key={'personal'} onClick={() => setPersonal()} className={`gap-2 p-2 ${isPersonal ? 'font-semibold' : ''}`}>
                                <div className='flex size-6 items-center justify-center rounded-sm border'>
                                    <div className='size-4' />
                                </div>
                                My Races
                                <DropdownMenuShortcut>⌘0</DropdownMenuShortcut>
                            </DropdownMenuItem>
                        )}
                        {orgList.map((org, index) => (
                            <DropdownMenuItem
                                key={org.name}
                                onClick={() => setActiveOrganization(org)}
                                className={`gap-2 p-2 ${active && active.id === org.id ? 'font-semibold' : ''}`}
                            >
                                <div className='flex size-6 items-center justify-center rounded-sm border'>
                                    <img src={org.logo || ''} className='size-4 shrink-0' />
                                </div>
                                {org.name}
                                <DropdownMenuShortcut>⌘{index + 1}</DropdownMenuShortcut>
                            </DropdownMenuItem>
                        ))}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem className='gap-2 p-2'>
                            <div className='bg-background flex size-6 items-center justify-center rounded-md border'>
                                <Plus className='size-4' />
                            </div>
                            <div className='text-muted-foreground font-medium'>Add team</div>
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </SidebarMenuItem>
        </SidebarMenu>
    )
}
