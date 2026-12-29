import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/Dashboard/')({
    beforeLoad: async ({ context }) => {
        const session = context?.auth
        if (!session) {
            throw redirect({ to: '/' })
        }

        throw redirect({ to: '/dashboard/home' })
    }
})
