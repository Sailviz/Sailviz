import { useRef } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { QRCodeSVG } from 'qrcode.react'
import { OwnerOnly } from '@components/OwnerOnly'
import { PageSkeleton } from '@components/layout/PageSkeleton'
import { server } from '@components/URL'
import { ActionButton } from '@components/ui/action-button'
import { Button } from '@components/ui/button'
import { Switch } from '@components/ui/switch'
import { orpcClient } from '@lib/orpc'

function Page() {
    const queryClient = useQueryClient()
    const code = useRef<SVGSVGElement>(null)
    const { data: club } = useQuery(orpcClient.organization.session.queryOptions())
    const setEnabled = useMutation(
        orpcClient.signOn.setEnabled.mutationOptions({
            onSuccess: () => queryClient.invalidateQueries({ queryKey: orpcClient.organization.session.key() })
        })
    )

    if (!club) return <PageSkeleton />

    const url = `${server}/c/${club.slug}`
    const isOn = club.orgData?.phoneSignOn ?? false

    console.log(club.orgData)

    return (
        <div className='flex max-w-xl flex-col gap-6 p-6'>
            <h1 className='text-2xl font-bold'>Public SignOn</h1>
            <div className='space-y-2'>
                <label className='flex items-center justify-between gap-4'>
                    Let sailors sign on from their phones
                    <Switch checked={isOn} disabled={setEnabled.isPending} onCheckedChange={enabled => setEnabled.mutate({ enabled })} />
                </label>
                <p className='text-sm text-muted-foreground'>
                    {isOn
                        ? "Anyone with this code can enter today's races until the start sequence begins. Your sign-on screen works as usual."
                        : 'The page tells sailors to use the club sign-on screen. The code stays the same if you turn this on later.'}
                </p>
                {setEnabled.error && <p className='text-sm text-destructive'>{setEnabled.error.message}</p>}
            </div>

            <QRCodeSVG ref={code} value={url} size={320} level='Q' marginSize={4} bgColor='#ffffff' fgColor='#000000' title={`Sign on at ${club.name}`} />
            <p className='break-all font-medium'>{url}</p>

            <div className='flex flex-wrap gap-2'>
                <ActionButton action={() => navigator.clipboard.writeText(url)} before='Copy link' during='Copying…' after='Copied' variant='outline' />
                <Button asChild variant='outline'>
                    <a href={url} target='_blank' rel='noreferrer'>
                        Open page
                    </a>
                </Button>
                <Button onClick={() => downloadPng(code.current!, `${club.slug}-sign-on.png`)}>Download PNG</Button>
            </div>
            <p className='text-sm text-muted-foreground'>On a poster, print the code at least 10 cm wide and keep the white border around it.</p>
        </div>
    )
}

// Draws the code on the page again, large enough to print. Every square gets a whole
// number of pixels, or their edges would be blurred.
function downloadPng(code: SVGSVGElement, fileName: string) {
    const squares = code.viewBox.baseVal.width
    const scale = Math.ceil(2000 / squares)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = squares * scale
    const context = canvas.getContext('2d')!
    context.scale(scale, scale)
    for (const path of code.querySelectorAll('path')) {
        context.fillStyle = path.getAttribute('fill')!
        context.fill(new Path2D(path.getAttribute('d')!))
    }
    const link = document.createElement('a')
    link.href = canvas.toDataURL('image/png')
    link.download = fileName
    link.click()
}

export const Route = createFileRoute('/Dashboard/SignOnQRCode/')({
    component: () => (
        <OwnerOnly>
            <Page />
        </OwnerOnly>
    )
})
