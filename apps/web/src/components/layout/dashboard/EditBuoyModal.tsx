import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { orpcClient } from '@lib/orpc'
import * as Types from '@sailviz/types'
import { Switch } from '@components/ui/switch'
import { TrackerSelect } from '@components/TrackerSelect'
import BuoyPositionMap from './BuoyPositionMap'

export default function EditBuoyDialog({ buoy, open, onClose }: { buoy: Types.BuoyType | undefined; open: boolean; onClose?: () => void }) {
    const [name, setName] = useState('')
    const [isMoveable, setIsMoveable] = useState(false)
    const [isStartLine, setIsStartLine] = useState(false)
    const [lat, setLat] = useState(0)
    const [lon, setLon] = useState(0)
    const [trackerId, setTrackerId] = useState<string | null>(null)

    const onError = (error: Error) => alert(error.message)
    const buoyUpdateMutation = useMutation(orpcClient.buoy.update.mutationOptions({ onError }))
    const buoyDeleteMutation = useMutation(orpcClient.buoy.delete.mutationOptions({ onError }))
    const { data: trackers } = useQuery(
        orpcClient.trackable.device.list.queryOptions({ input: { orgId: buoy?.orgId ?? '', withBuoys: true }, enabled: open && isMoveable && !!buoy })
    )
    const { data: clubBuoys } = useQuery(orpcClient.buoy.session.queryOptions({ enabled: open }))
    const queryClient = useQueryClient()

    const editBuoy = async (buoy: Types.BuoyType) => {
        await buoyUpdateMutation.mutateAsync(buoy)
        queryClient.invalidateQueries({
            queryKey: orpcClient.buoy.session.key({ type: 'query' })
        })
        onClose && onClose()
    }

    const deleteBuoy = (buoyId: string) => async () => {
        if (confirm('Delete this buoy?')) {
            await buoyDeleteMutation.mutateAsync({ boatId: buoyId })
            queryClient.invalidateQueries({
                queryKey: orpcClient.buoy.session.key({ type: 'query' })
            })
            onClose && onClose()
        }
    }

    useEffect(() => {
        if (buoy === undefined) return
        setName(buoy.name)
        setIsMoveable(buoy.isMoveable)
        setIsStartLine(buoy.isStartLine)
        setLat(buoy.lat)
        setLon(buoy.lon)
        setTrackerId(buoy.trackerId || null)
        // Opening again starts from the saved buoy, not from a move that was never saved
    }, [buoy, open])

    return (
        <Dialog open={open} onOpenChange={open ? onClose : undefined}>
            <DialogContent className='max-w-8/12'>
                <DialogTitle className='flex flex-col gap-1'>Edit Buoy</DialogTitle>
                <div className='flex w-full'>
                    <div className='flex flex-col px-6 w-full'>
                        <p className='text-2xl font-bold'>Name</p>

                        <Input id='name' type='text' value={name} onChange={e => setName(e.target.value)} placeholder='J Bloggs' autoComplete='off' />
                    </div>
                    <div className='flex flex-col px-6 w-full'>
                        <p className='text-2xl font-bold'>Lat</p>
                        <Input id='py' type='number' value={lat.toString()} onChange={e => setLat(parseFloat(e.target.value))} autoComplete='off' />
                    </div>
                    <div className='flex flex-col px-6 w-full'>
                        <p className='text-2xl font-bold'>Lon</p>
                        <Input id='crew' type='number' value={lon.toString()} onChange={e => setLon(parseFloat(e.target.value))} autoComplete='off' />
                    </div>
                    <div className='flex flex-col px-6 w-full'>
                        <p className='text-xl font-bold'>Moveable</p>
                        <Switch checked={isMoveable} onCheckedChange={setIsMoveable} className='mt-2' />
                    </div>
                    <div className='flex flex-col px-6 w-full'>
                        <p className='text-xl font-bold'>Start Line</p>
                        <Switch checked={isStartLine} onCheckedChange={setIsStartLine} aria-label='Start line' className='mt-2' />
                    </div>
                    {isMoveable ? (
                        <div className='flex flex-col px-6 w-full'>
                            <p className='text-xl font-bold'>Tracker</p>
                            <TrackerSelect trackers={trackers} value={trackerId} onChange={setTrackerId} />
                        </div>
                    ) : (
                        <></>
                    )}
                </div>
                {buoy && (
                    <BuoyPositionMap
                        buoy={buoy}
                        lat={lat}
                        lon={lon}
                        others={clubBuoys?.filter(b => b.id !== buoy.id) ?? []}
                        onMove={(lat, lon) => {
                            setLat(lat)
                            setLon(lon)
                        }}
                    />
                )}
                <DialogFooter>
                    <Button variant={'red'} onClick={deleteBuoy(buoy?.id || '')}>
                        Delete Buoy
                    </Button>
                    <Button onClick={() => editBuoy({ ...buoy!, name, lat, lon, trackerId, isMoveable, isStartLine })}>Save</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
