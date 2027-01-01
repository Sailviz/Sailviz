import { SailVizIcon } from '@components/icons/sailviz-icon'
import { NavigationMenu, NavigationMenuItem, NavigationMenuLink, NavigationMenuList } from '../../ui/navigation-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@components/ui/dropdown-menu'
import { Link } from '@tanstack/react-router'
import { Button } from '@components/ui/button'
import { Menu } from 'lucide-react'

const pages = [
    { title: 'Home', url: '/' },
    { title: 'Clubs', url: '/club' },
    { title: 'Pricing', url: '/Pricing' }
]

export default function HomeNav() {
    return (
        <header className='w-full z-40 sticky top-0 left-0 bg-background'>
            <div className='container relative mx-auto px-4 min-h-20 flex gap-4 flex-row justify-between lg:grid lg:grid-cols-3 items-center'>
                <Link to={'/'} className='justify-start items-center gap-4 flex flex-row'>
                    <SailVizIcon />
                    <p className='font-bold text-inherit'>SailViz</p>
                </Link>
                <div className='justify-center items-center gap-4 lg:flex hidden flex-row'>
                    <NavigationMenu className='flex justify-start items-start'>
                        <NavigationMenuList className='flex justify-start gap-4 flex-row'>
                            {pages.map(page => (
                                <NavigationMenuItem key={page.url}>
                                    <NavigationMenuLink href={page.url}>{page.title}</NavigationMenuLink>
                                </NavigationMenuItem>
                            ))}
                        </NavigationMenuList>
                    </NavigationMenu>
                </div>
                <div className='flex justify-end items-center gap-1 sm:gap-4'>
                    <Link to={'/Login'}>
                        <Button variant='outline'>Sign in</Button>
                    </Link>
                    <Button asChild className='hidden sm:inline-flex'>
                        <Link to='/Pricing' hash='contact'>
                            Set up your club
                        </Link>
                    </Button>
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button variant='ghost' size='icon' className='lg:hidden' aria-label='Menu'>
                                <Menu />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align='end'>
                            {pages.map(page => (
                                <DropdownMenuItem key={page.url} asChild className='py-3 text-base'>
                                    <a href={page.url}>{page.title}</a>
                                </DropdownMenuItem>
                            ))}
                            <DropdownMenuItem asChild className='py-3 text-base sm:hidden'>
                                <Link to='/Pricing' hash='contact'>
                                    Set up your club
                                </Link>
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            </div>
        </header>
    )
}
