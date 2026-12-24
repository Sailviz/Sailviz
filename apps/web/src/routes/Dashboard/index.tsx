import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/Dashboard/')({
    beforeLoad: async ({ context }) => {
        const session = context?.auth
        console.log('Dashboard route beforeLoad, session:', session)
        if (!session) {
            throw redirect({ to: '/' })
        }

        console.log(session)
        throw redirect({ to: '/dashboard/home' })
    }
})
