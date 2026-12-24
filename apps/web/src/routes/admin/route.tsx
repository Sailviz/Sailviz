import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'

// Guards every page under /admin. This only decides what the browser shows:
// the API refuses admin calls from anyone without the admin role.
export const Route = createFileRoute('/admin')({
    beforeLoad: ({ context }) => {
        const session = context?.auth
        if (!session) {
            throw redirect({ to: '/Login' })
        }
        if (!session.user?.role?.split(',').includes('admin')) {
            throw redirect({ to: '/dashboard' })
        }
    },
    component: Outlet
})
