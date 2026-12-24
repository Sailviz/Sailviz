import { useRouterState } from '@tanstack/react-router'

// True on pages under /admin.
export function useIsAdminArea(): boolean {
    return useRouterState({ select: s => s.location.pathname.toLowerCase().startsWith('/admin') })
}
