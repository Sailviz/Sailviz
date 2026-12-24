import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import dayjs from 'dayjs'
import { orpcClient } from '@lib/orpc'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'

// The club's Trackable API key. The API never sends a saved key back, only its
// first characters, which match the list in Trackable.
export function TrackableConnection() {
    const queryClient = useQueryClient()
    const [apiKey, setApiKey] = useState('')

    const { data: connection, error: loadError } = useQuery(orpcClient.trackable.connection.find.queryOptions())
    const { data: status } = useQuery(orpcClient.trackable.status.queryOptions())

    const refresh = () => queryClient.invalidateQueries({ queryKey: orpcClient.trackable.key() })

    const save = useMutation(
        orpcClient.trackable.connection.save.mutationOptions({
            onSuccess: () => {
                setApiKey('')
                return refresh()
            }
        })
    )
    const remove = useMutation(orpcClient.trackable.connection.remove.mutationOptions({ onSuccess: refresh }))

    if (loadError) return <p className='mx-6 mb-6 text-sm text-destructive'>Couldn't load the Trackable connection: {loadError.message}</p>
    if (!connection) return <p className='mx-6 mb-6 text-sm text-muted-foreground'>Loading...</p>

    const error = save.error ?? remove.error

    return (
        <div className='mx-6 mb-6 max-w-xl space-y-3'>
            {connection.keyStart ? (
                <div className='flex items-center justify-between gap-4'>
                    <div>
                        <p>
                            API key <span className='font-mono'>{connection.keyStart}…</span>
                        </p>
                        <p className='text-sm text-muted-foreground'>
                            Added {dayjs(connection.updatedAt).format('D MMM YYYY')}
                            {status?.state === 'connected' && ', connected'}
                            {status?.state === 'rejected' && ', not accepted by Trackable'}
                            {status?.state === 'unreachable' && ", can't reach Trackable"}
                        </p>
                    </div>
                    <Button
                        variant='red'
                        disabled={remove.isPending}
                        onClick={() => {
                            if (confirm("Remove this key? Boats won't be tracked until another is added.")) remove.mutate({})
                        }}
                    >
                        Remove
                    </Button>
                </div>
            ) : (
                <p>Create an API key on your club's Integrations page in Trackable, then paste it here.</p>
            )}
            <form
                className='flex gap-2'
                onSubmit={e => {
                    e.preventDefault()
                    remove.reset()
                    save.mutate({ apiKey })
                }}
            >
                <Input
                    type='password'
                    autoComplete='off'
                    aria-label='Trackable API key'
                    placeholder={connection.keyStart ? 'Paste a new key to replace it' : 'tk_…'}
                    value={apiKey}
                    onChange={e => setApiKey(e.target.value)}
                />
                <Button type='submit' disabled={save.isPending || apiKey.trim() === ''}>
                    {save.isPending ? 'Checking' : 'Save'}
                </Button>
            </form>
            {error && <p className='text-sm text-destructive'>{error.message}</p>}
        </div>
    )
}
