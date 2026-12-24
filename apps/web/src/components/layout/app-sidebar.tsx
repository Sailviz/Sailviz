import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@components/ui/collapsible'

import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarGroup,
    SidebarGroupLabel,
    SidebarHeader,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarMenuSub,
    SidebarMenuSubButton,
    SidebarMenuSubItem,
    SidebarRail
} from '@components/ui/sidebar'
import { ChevronRight } from 'lucide-react'
import { Link } from '@tanstack/react-router'
import { SailVizIcon } from '../icons/sailviz-icon'
import { ThemeSwitcher } from '../ui/ThemeSwitcher'
import { OrgSwitcher } from './org-switcher'
import { useTauriVersion } from '@hooks/use-tauri-version'
import { useClubOwner } from '@hooks/use-club-owner'

export default function AppSidebar({ navCollections }: { navCollections: NavCollection[] }) {
    const tauriVersion = useTauriVersion()
    const { isOwner } = useClubOwner()
    const visibleCollections = navCollections.filter(collection => !collection.ownerOnly || isOwner)

    const pathname = window.location.pathname

    return (
        <Sidebar className='border-r-2'>
            <SidebarHeader>
                <div className='flex justify-center'>
                    <div className='text-sidebar-accent-foreground flex gap-2 py-2'>
                        <div className=' flex aspect-square size-8 items-center justify-center rounded-lg'>
                            <SailVizIcon />
                        </div>
                        <div className='grid flex-1 text-left text-xlg leading-tight'>
                            <span className='truncate font-semibold flex items-center h-full'>SailViz</span>
                        </div>
                    </div>
                </div>
                <OrgSwitcher />
            </SidebarHeader>
            <SidebarContent className='overflow-x-hidden'>
                {visibleCollections.map((collection, index) => {
                    return (
                        <SidebarGroup key={collection.title + index}>
                            <SidebarGroupLabel>{collection.title}</SidebarGroupLabel>
                            <SidebarMenu>
                                {collection.items.map(item => {
                                    return item?.items && item?.items?.length > 0 ? (
                                        <Collapsible key={item.title} asChild defaultOpen={item.isActive} className='group/collapsible'>
                                            <SidebarMenuItem>
                                                <CollapsibleTrigger asChild>
                                                    <SidebarMenuButton tooltip={item.title} isActive={pathname === item.url} size='lg'>
                                                        {item.icon}
                                                        <span className='text-xl'>{item.title}</span>
                                                        <ChevronRight className='ml-auto transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90' />
                                                    </SidebarMenuButton>
                                                </CollapsibleTrigger>
                                                <CollapsibleContent>
                                                    <SidebarMenuSub>
                                                        {/*@ts-ignore*/}
                                                        {item.items?.map(subItem => (
                                                            <SidebarMenuSubItem key={subItem.title}>
                                                                <SidebarMenuSubButton asChild isActive={pathname === subItem.url}>
                                                                    <Link to={subItem.url}>
                                                                        <span className='text-xl'>{subItem.title}</span>
                                                                    </Link>
                                                                </SidebarMenuSubButton>
                                                            </SidebarMenuSubItem>
                                                        ))}
                                                    </SidebarMenuSub>
                                                </CollapsibleContent>
                                            </SidebarMenuItem>
                                        </Collapsible>
                                    ) : (
                                        <SidebarMenuItem key={item.title}>
                                            <SidebarMenuButton asChild tooltip={item.title} isActive={pathname === item.url} size='lg'>
                                                <Link to={item.url}>
                                                    {item.icon}
                                                    <span className='text-xl'>{item.title}</span>
                                                </Link>
                                            </SidebarMenuButton>
                                        </SidebarMenuItem>
                                    )
                                })}
                                <SidebarMenuItem key={'tauriVersion'}></SidebarMenuItem>
                            </SidebarMenu>
                        </SidebarGroup>
                    )
                })}
            </SidebarContent>
            <SidebarFooter>
                <div className='text-center'>
                    <ThemeSwitcher />
                </div>
                {tauriVersion && <span className='text-center text-sm text-muted-foreground'>Version: {tauriVersion}</span>}
            </SidebarFooter>
            <SidebarRail />
        </Sidebar>
    )
}
