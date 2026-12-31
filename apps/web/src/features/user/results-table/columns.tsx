import { type ColumnDef } from '@tanstack/react-table'
import type { InferContractRouterOutputs } from '@orpc/contract'
import type { ORPCcontract } from '@sailviz/api/contract'
import { CellAction } from './cell-action'

export type UserResult = InferContractRouterOutputs<typeof ORPCcontract>['user']['results']['all']['results'][number]

export const columns: ColumnDef<UserResult>[] = [
    {
        accessorKey: 'race',
        header: 'Race'
    },
    {
        accessorKey: 'place',
        header: 'Position',
        cell: ({ row }) => row.original.place ?? 'No result yet'
    },
    {
        accessorKey: 'boat',
        header: 'Boat'
    },
    {
        accessorKey: 'time',
        header: 'Time',
        cell: ({ row }) => {
            const time = row.original.time
            return time ? new Date(time).toLocaleString() : 'N/A'
        }
    },
    {
        id: 'actions',
        cell: ({ row }) => <CellAction raceId={row.original.raceId} />
    }
]
