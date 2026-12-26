import { type ChangeEvent, useState } from 'react'
import { Button } from './ui/button'
import { Input } from './ui/input'
import Papa from 'papaparse'
import ProgressModal from './layout/dashboard/ProgressModal'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { orpcClient } from '@lib/orpc'
import { columnName, readEntries, wantsTrackers, type EntryLine } from '@lib/entryFile'
import type { BoatType } from '@sailviz/types'

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

const parseFile = (file: File) =>
    new Promise<Papa.ParseResult<EntryLine>>((resolve, reject) =>
        // Empty lines are kept, so that line numbers in messages are right.
        Papa.parse<EntryLine>(file, { header: true, transformHeader: columnName, complete: resolve, error: reject })
    )

export function EntryFileUpload({ raceId }: { raceId: string }) {
    const [progressValue, setProgressValue] = useState(0)
    const [progressMax, setProgressMax] = useState(0)
    const [progressOpen, setProgressOpen] = useState(false)
    const race = useQuery(orpcClient.race.find.queryOptions({ input: { raceId: raceId } })).data
    const boats = useQuery(orpcClient.boat.org.session.queryOptions()).data as BoatType[] | undefined

    const queryClient = useQueryClient()

    const createResultMutation = useMutation(orpcClient.result.create.mutationOptions())

    const uploadEntries = async (file: File) => {
        if (!race || !boats) throw new Error('The race is still loading. Try again in a moment.')
        const { data: lines, meta } = await parseFile(file)
        const trackers = wantsTrackers(lines) ? await queryClient.fetchQuery(orpcClient.trackable.device.list.queryOptions({ input: { orgId: race.series!.orgId } })) : []
        const fleets = race.fleets.map(fleet => ({ id: fleet.id, name: fleet.fleetSettings.name }))
        const { entries, problems } = readEntries(meta.fields ?? [], lines, { boats, fleets, trackers })
        if (problems.length > 0) {
            alert(`Nothing was entered. Correct the file and upload it again.\n\n${problems.join('\n')}`)
            return
        }

        setProgressValue(0)
        setProgressMax(entries.length)
        setProgressOpen(true)
        // One entry going wrong doesn't stop the others.
        const failed: string[] = []
        for (const [index, { line, ...entry }] of entries.entries()) {
            setProgressValue(index + 1)
            const name = `Line ${line} (${entry.sailNumber} ${entry.helm})`
            try {
                const result = await createResultMutation.mutateAsync(entry)
                if (result.trackingError) failed.push(`${name}: entered, but not tracked. ${result.trackingError}`)
            } catch (error) {
                failed.push(`${name}: not entered. ${messageOf(error)}`)
            }
        }
        setProgressOpen(false)
        for (const fleet of race.fleets) {
            queryClient.invalidateQueries({
                queryKey: orpcClient.fleet.find.key({ type: 'query', input: { fleetId: fleet.id } })
            })
        }
        if (failed.length > 0) alert(failed.join('\n'))
    }

    const entryFileUploadHandler = async (e: ChangeEvent<HTMLInputElement>) => {
        const inputEl = e.target
        const file = inputEl.files?.[0]
        // Reset the input so selecting the same file again will fire onChange
        inputEl.value = ''
        if (!file) return
        try {
            await uploadEntries(file)
        } catch (error) {
            alert(`Nothing was entered. ${messageOf(error)}`)
        }
    }

    return (
        <>
            <ProgressModal key={progressValue} isOpen={progressOpen} Value={progressValue} Max={progressMax} />
            <Button className='mx-1' onClick={() => document.getElementById('entryFileUpload')!.click()}>
                Upload Entries
            </Button>
            <Input id='entryFileUpload' type='file' accept='.csv' onChange={e => entryFileUploadHandler(e)} className='hidden' />
        </>
    )
}
