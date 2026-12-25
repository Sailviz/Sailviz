import { useRef, useState, type ChangeEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MapPin, Upload } from 'lucide-react'
import { orpcClient } from '@lib/orpc'
import type { ResultType } from '@sailviz/types'
import { Button } from '@components/ui/button'
import { useUploadGPXFile } from '@features/activities/upload'

// The map button of an entry, and for its own sailor a button to upload a track until there is one.
export function TrackCell({ result, userId, onOpenMap }: { result: ResultType; userId: string; onOpenMap: () => void }) {
    const queryClient = useQueryClient()
    const input = useRef<HTMLInputElement>(null)
    const [uploading, setUploading] = useState(false)
    const { uploadGPXFile } = useUploadGPXFile()
    const createActivity = useMutation(orpcClient.activity.create.mutationOptions())
    const linkToResult = useMutation(orpcClient.activity.linkToResult.mutationOptions())

    const own = result.userId === userId
    // Signing on makes an empty activity, so having one doesn't mean that something was uploaded.
    const { data: activity } = useQuery(orpcClient.activity.find.queryOptions({ input: { activityId: result.activityId ?? '' }, enabled: own && !!result.activityId }))
    const canUpload = own && (!result.activityId || (!!activity && !activity.s3Key))
    const mayHaveTrack = !!result.trackableParticipantId || (!!result.activityId && !canUpload)

    const upload = async (e: ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        // So that choosing the same file again is noticed
        e.target.value = ''
        if (!file) return
        setUploading(true)
        try {
            let activityId = result.activityId
            if (!activityId) {
                activityId = (await createActivity.mutateAsync({ userId })).id
                await linkToResult.mutateAsync({ activityId, resultId: result.id })
            }
            if (!(await uploadGPXFile(file, activityId))) throw new Error("the file couldn't be sent")
        } catch (error) {
            alert(`Track not uploaded: ${error instanceof Error ? error.message : error}. Check that it is a GPX file with times, and try again.`)
        }
        // Also after an error, as the activity may have been made.
        await Promise.all([
            queryClient.invalidateQueries({ queryKey: orpcClient.fleet.find.key({ type: 'query' }) }),
            queryClient.invalidateQueries({ queryKey: orpcClient.race.find.key({ type: 'query' }) }),
            queryClient.invalidateQueries({ queryKey: orpcClient.activity.find.key({ type: 'query' }) }),
            queryClient.invalidateQueries({ queryKey: orpcClient.trackable.event.tracks.key({ type: 'query' }) })
        ])
        setUploading(false)
    }

    return (
        <div className='flex justify-center gap-1'>
            {mayHaveTrack && (
                <Button aria-label='Map' onClick={onOpenMap}>
                    <MapPin />
                </Button>
            )}
            {canUpload && (
                <>
                    <Button aria-label='Upload track' title='Upload a GPX file' disabled={uploading} onClick={() => input.current?.click()}>
                        <Upload className={uploading ? 'animate-pulse' : ''} />
                    </Button>
                    <input ref={input} type='file' accept='.gpx' aria-label='GPX file' onChange={upload} className='hidden' />
                </>
            )}
        </div>
    )
}
