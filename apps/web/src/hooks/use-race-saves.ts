import { useRef } from 'react'
import { useQueryClient, type QueryKey } from '@tanstack/react-query'

/**
 * Keeps a race screen's optimistic updates in place while they are being saved. A reload
 * meanwhile would bring back the race from before them, so reloads wait: the last save
 * to end does one. Call `begin` before each optimistic update and `end` once it is saved
 * or has failed. Spread `refetchOptions` into the race's query.
 */
export function useRaceSaves(queryKey: QueryKey) {
    const queryClient = useQueryClient()
    const pending = useRef(0)
    const nothingPending = () => pending.current === 0

    const reload = () => {
        if (nothingPending()) queryClient.invalidateQueries({ queryKey })
    }
    const begin = async () => {
        pending.current += 1
        // one that is already on its way would undo the optimistic update
        await queryClient.cancelQueries({ queryKey })
    }
    const end = () => {
        pending.current -= 1
        reload()
    }
    return { begin, end, reload, refetchOptions: { refetchOnWindowFocus: nothingPending, refetchOnReconnect: nothingPending } }
}
