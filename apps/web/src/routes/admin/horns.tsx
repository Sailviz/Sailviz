import { createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import dayjs from 'dayjs'
import { orpcClient } from '@lib/orpc'
import { title } from '@components/layout/home/primitaves'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'

function Page() {
    const { data: horns, error } = useQuery(orpcClient.horn.all.queryOptions({ refetchInterval: 5_000 }))

    return (
        <div className='flex flex-col h-full'>
            <div className='p-6'>
                <h1 className={title({ color: 'blue' })}>Horns</h1>
            </div>
            <div className='p-6'>
                {error && <p className='text-sm text-destructive'>Couldn't load the horns: {error.message}</p>}
                {horns?.length === 0 && <p className='text-sm text-muted-foreground'>No horns are connected or adopted.</p>}
                {horns && horns.length > 0 && (
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Serial number</TableHead>
                                <TableHead>Club</TableHead>
                                <TableHead>Name</TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead>Address</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {horns.map(horn => (
                                <TableRow key={horn.serialNumber ?? `${horn.address} ${horn.connectedAt?.toISOString()}`}>
                                    <TableCell className='font-mono'>{horn.serialNumber ?? 'Needs firmware update'}</TableCell>
                                    <TableCell>{horn.clubName ?? 'Not adopted'}</TableCell>
                                    <TableCell>{horn.name}</TableCell>
                                    <TableCell>{horn.connectedAt ? `Connected since ${dayjs(horn.connectedAt).format('D MMM, HH:mm')}` : 'Disconnected'}</TableCell>
                                    <TableCell>{horn.address}</TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                )}
            </div>
        </div>
    )
}

export const Route = createFileRoute('/admin/horns')({
    component: Page
})
