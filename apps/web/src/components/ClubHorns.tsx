import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { orpcClient } from '@lib/orpc'
import { useHorns } from '@hooks/use-horns'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'

// The club's horns, for its owners to adopt and remove.
export function ClubHorns() {
    const queryClient = useQueryClient()
    const { horns } = useHorns()
    const [serialNumber, setSerialNumber] = useState('')
    const [name, setName] = useState('')

    const refresh = () => queryClient.invalidateQueries({ queryKey: orpcClient.horn.key() })
    const adopt = useMutation(
        orpcClient.horn.adopt.mutationOptions({
            onSuccess: () => {
                setSerialNumber('')
                setName('')
                return refresh()
            }
        })
    )
    const remove = useMutation(orpcClient.horn.remove.mutationOptions({ onSuccess: refresh }))
    const error = adopt.error ?? remove.error

    return (
        <div className='mx-6 mb-6 max-w-xl space-y-4'>
            {horns?.length === 0 && <p className='text-sm text-muted-foreground'>This club has no horns yet.</p>}
            {horns?.map(horn => (
                <div key={horn.serialNumber} className='flex items-center justify-between gap-4'>
                    <div>
                        <p>{horn.name}</p>
                        <p className='text-sm text-muted-foreground'>
                            <span className='font-mono'>{horn.serialNumber}</span>, {horn.connected ? 'connected' : 'disconnected'}
                        </p>
                    </div>
                    <Button
                        variant='red'
                        disabled={remove.isPending}
                        onClick={() => {
                            adopt.reset()
                            if (confirm(`Remove ${horn.name}? It won't sound for this club's races any more.`)) remove.mutate({ serialNumber: horn.serialNumber })
                        }}
                    >
                        Remove
                    </Button>
                </div>
            ))}
            <form
                className='space-y-2'
                onSubmit={e => {
                    e.preventDefault()
                    remove.reset()
                    adopt.mutate({ serialNumber, name })
                }}
            >
                <p className='text-sm text-muted-foreground'>To add a horn, connect it, then enter the serial number on its label.</p>
                <div className='flex gap-2'>
                    <Input
                        aria-label='Serial number'
                        placeholder='Serial number'
                        autoComplete='off'
                        className='font-mono'
                        value={serialNumber}
                        onChange={e => setSerialNumber(e.target.value)}
                        pattern='[\s:\-]*([0-9A-Fa-f][\s:\-]*){12}'
                        title='12 characters, each a digit or a letter from A to F'
                        required
                    />
                    <Input aria-label='Name' placeholder='Name, such as Race hut' maxLength={60} value={name} onChange={e => setName(e.target.value)} required />
                    <Button type='submit' disabled={adopt.isPending}>
                        Add horn
                    </Button>
                </div>
            </form>
            {error && <p className='text-sm text-destructive'>{error.message}</p>}
        </div>
    )
}
