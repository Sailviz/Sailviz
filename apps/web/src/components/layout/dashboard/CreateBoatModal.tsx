import { useState } from 'react'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTrigger } from '@components/ui/dialog'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { orpcClient } from '@lib/orpc'
import * as Types from '@sailviz/types'

// custom: the club's own boat. Otherwise a standard boat, which only platform admins can add.
export default function CreateBoatDialog({ custom }: { custom: boolean }) {
    const createClubBoatMutation = useMutation(orpcClient.boat.org.create.mutationOptions())
    const createStandardBoatMutation = useMutation(orpcClient.boat.standard.create.mutationOptions())
    const createBoatMutation = custom ? createClubBoatMutation : createStandardBoatMutation
    const queryClient = useQueryClient()

    const [boatName, setBoatName] = useState('')
    const [PY, setPY] = useState(0)
    const [Crew, setCrew] = useState(0)

    const [open, setOpen] = useState(false)

    const createBoat = async (boat: Types.BoatType) => {
        await createBoatMutation.mutateAsync({
            name: boat.name,
            crew: boat.crew,
            py: boat.py
        })
        queryClient.invalidateQueries({
            queryKey: (custom ? orpcClient.boat.org.session : orpcClient.boat.standard.all).key({ type: 'query' })
        })
        setOpen(false)
    }

    const clearFields = () => {
        setBoatName('')
        setPY(0)
        setCrew(0)
    }

    return (
        <Dialog
            open={open}
            onOpenChange={open => {
                setOpen(open)
                clearFields()
            }}
        >
            <DialogTrigger asChild aria-label='new boat'>
                <Button>Create New Boat</Button>
            </DialogTrigger>
            <DialogContent className='max-w-8/12'>
                <DialogHeader className='flex flex-col gap-1'>New Boat</DialogHeader>
                <div className='flex w-full'>
                    <div className='flex flex-col px-6 w-full'>
                        <p className='text-2xl font-bold'>Name</p>

                        <Input id='name' type='text' value={boatName} onChange={e => setBoatName(e.target.value)} autoComplete='off' />
                    </div>
                    <div className='flex flex-col px-6 w-full'>
                        <p className='text-2xl font-bold'>PY</p>
                        <Input id='py' type='number' value={PY.toString()} onChange={e => setPY(parseInt(e.target.value))} autoComplete='off' />
                    </div>
                    <div className='flex flex-col px-6 w-full'>
                        <p className='text-2xl font-bold'>Crew</p>
                        <Input id='crew' type='number' value={Crew.toString()} onChange={e => setCrew(parseInt(e.target.value))} autoComplete='off' />
                    </div>
                </div>
                <DialogFooter>
                    <Button color='primary' onClick={() => createBoat({ name: boatName, py: PY, crew: Crew } as Types.BoatType)}>
                        Create
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
