import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { orpcClient } from '@lib/orpc'
import * as Types from '@sailviz/types'
import { ImageCategory, ImageUpload, OwnerType } from '@components/ImageUpload'

// custom: one of the club's own flags. Otherwise a standard flag, which only platform admins can change.
export default function EditFlagDialog({ custom, flag, open, onClose }: { custom: boolean; flag: Types.Flag | undefined; open: boolean; onClose?: () => void }) {
    const [name, setName] = useState('')
    const [s3key, setS3key] = useState('')

    const flagUpdateMutation = useMutation((custom ? orpcClient.flag.org.update : orpcClient.flag.standard.update).mutationOptions())
    const flagDeleteMutation = useMutation((custom ? orpcClient.flag.org.delete : orpcClient.flag.standard.delete).mutationOptions())
    const queryClient = useQueryClient()

    const imageUrlQuery = useQuery({
        ...orpcClient.image.getURL.queryOptions({ input: { s3key } }),
        enabled: s3key !== ''
    })

    const refreshFlags = () => {
        queryClient.invalidateQueries({
            queryKey: (custom ? orpcClient.flag.org.custom : orpcClient.flag.standard.all).key({ type: 'query' })
        })
    }

    const editFlag = async (flag: Types.Flag) => {
        await flagUpdateMutation.mutateAsync(flag)
        refreshFlags()
        onClose && onClose()
    }

    const deleteFlag = (flagId: string) => async () => {
        if (confirm('Are you sure you want to delete this flag?')) {
            await flagDeleteMutation.mutateAsync({ flagId: flagId })
            refreshFlags()
            onClose && onClose()
        }
    }

    useEffect(() => {
        if (flag === undefined) return
        setName(flag.name)
        setS3key(flag.s3key)
    }, [flag])

    return (
        <Dialog open={open} onOpenChange={open ? onClose : undefined}>
            <DialogContent className='max-w-8/12'>
                <DialogTitle className='flex flex-col gap-1'>Edit Flag</DialogTitle>
                <div className='flex w-full'>
                    <div className='flex flex-col px-6 w-full'>
                        <p className='text-2xl font-bold'>Name</p>

                        <Input id='name' type='text' value={name} onChange={e => setName(e.target.value)} placeholder='J Bloggs' autoComplete='off' />
                    </div>
                    <ImageUpload buttonText='Replace Image' owner={custom ? OwnerType.organization : OwnerType.public} category={ImageCategory.flag} s3key={setS3key} />
                    {s3key !== '' && imageUrlQuery.data && <img src={imageUrlQuery.data} alt='' width={200} height={200} className='border-2'></img>}
                </div>
                <DialogFooter>
                    <Button variant={'red'} onClick={deleteFlag(flag?.id || '')}>
                        Delete
                    </Button>
                    <Button onClick={() => editFlag({ ...flag!, name, s3key })}>Save</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
