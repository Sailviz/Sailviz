import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { orpcClient } from '@lib/orpc'

// Abandons a race after asking, then goes to its page.
export function useAbandonRace(raceId: string) {
    const navigate = useNavigate()
    const queryClient = useQueryClient()
    const abandon = useMutation(orpcClient.race.abandon.mutationOptions())

    return async () => {
        if (!confirm("Abandon this race? It won't count towards the series, and it can't be run again.")) return
        try {
            const { stopError } = await abandon.mutateAsync({ id: raceId })
            if (stopError) alert(`The race is abandoned, but its tracking couldn't be stopped: ${stopError}`)
        } catch (error) {
            alert(`The race couldn't be abandoned: ${error instanceof Error ? error.message : 'unknown error'}`)
            return
        }
        await queryClient.invalidateQueries({ queryKey: orpcClient.race.key() })
        queryClient.invalidateQueries({ queryKey: orpcClient.series.key() })
        navigate({ to: '/dashboard/Race/' + raceId })
    }
}
