import { useEffect, useState } from 'react'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTrigger } from '@components/ui/dialog'
import { Button } from '@components/ui/button'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { orpcClient } from '@lib/orpc'
import * as Types from '@sailviz/types'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import isTauriRuntime from '../../../is-tauri'
import { TrackerSelect, type Tracker } from '@components/TrackerSelect'
import { EntryForm, emptyEntry, findEmptyFields, type EntryErrors, type EntryValues } from './EntryForm'

export default function CreateResultModal({
    todaysRaces,
    boats,
    trackers,
    showTrackers
}: {
    todaysRaces: Types.RaceType[]
    boats: Types.BoatType[]
    trackers: Tracker[] | undefined
    // Whether the club uses Trackable.
    showTrackers: boolean
}) {
    const createResultMutation = useMutation(
        orpcClient.result.create.mutationOptions({
            onError: _ => {
                setInvalid({ boat: true, sailNumber: true })
            }
        })
    )

    const [open, setOpen] = useState(false)
    const [values, setValues] = useState<EntryValues>(emptyEntry)
    const [invalid, setInvalid] = useState<EntryErrors>({})
    const [trackerId, setTrackerId] = useState<string | null>(null)
    const [submitting, setSubmitting] = useState(false)

    const queryClient = useQueryClient()

    const changeValues = (changes: Partial<EntryValues>) => {
        setValues(current => ({ ...current, ...changes }))
        // the field just changed is no longer wrong
        setInvalid(current => ({ ...current, ...Object.fromEntries(Object.keys(changes).map(field => [field, false])) }))
    }

    // a race with a fleet that has started can't be entered
    const openRaces = todaysRaces
        .filter(race => race.fleets.every(fleet => fleet.startTime == 0))
        .map(race => ({
            id: race.id,
            name: `${race.series!.name} ${race.number}`,
            type: race.Type,
            fleets: race.fleets.map(fleet => ({ id: fleet.id, name: fleet.fleetSettings.name }))
        }))

    const Submit = async () => {
        //don't process submission if it's disabled
        if (submitting) return

        const { boat } = values
        const errors = findEmptyFields(values)
        setInvalid(errors)
        if (errors.fleetIds) alert('Please select at least one race')
        if (Object.keys(errors).length > 0 || boat == null) return

        //call submit for each fleet selected. One race going wrong doesn't stop the others
        setSubmitting(true)
        const problems: string[] = []
        let entered = 0
        for (const fleetId of values.fleetIds) {
            const race = todaysRaces?.find(race => race.fleets.some(fleet => fleet.id == fleetId))
            const raceName = `${race?.series?.name} ${race?.number}`
            try {
                const result = await createResultMutation.mutateAsync({
                    fleetId,
                    helm: values.helm,
                    crew: values.crew,
                    boat: { id: boat.id },
                    sailNumber: values.sailNumber,
                    trackerId
                })
                entered++
                if (result.trackingError) problems.push(`${raceName}: entered, but not tracked. ${result.trackingError}`)
            } catch (error) {
                problems.push(`${raceName}: not entered. ${error instanceof Error ? error.message : error}`)
            }
        }
        setSubmitting(false)
        todaysRaces.forEach(race => {
            queryClient.invalidateQueries({
                queryKey: orpcClient.race.find.key({ type: 'query', input: { raceId: race.id } })
            })
        })

        if (problems.length > 0) alert(problems.join('\n'))
        // Stay open to put things right, unless some races were entered.
        if (entered > 0) setOpen(false)
    }

    const clearFields = async () => {
        console.log('clearing fields')
        setInvalid({})
        setValues(emptyEntry)
        setTrackerId(null)
    }

    useEffect(() => {
        if (isTauriRuntime()) {
            invoke('start_nfc_events')
            listen('nfc-event', async e => {
                console.log(e)
                let res = await invoke('scan_nfc')
                console.log(res)
                console.log(trackers?.find(tracker => tracker.id == res))
                const tracker = trackers?.find(tracker => tracker.id === res)
                if (!tracker) return
                setTrackerId(tracker.id)
            })
        }
    }, [trackers])

    return (
        <Dialog
            open={open}
            onOpenChange={e => {
                clearFields()
                setOpen(e)
            }}
        >
            <DialogTrigger asChild>
                <Button variant={'green'} size={'big'} aria-label='add entry'>
                    Add Entry
                </Button>
            </DialogTrigger>
            <DialogContent className='max-w-8/12'>
                <DialogHeader className='flex flex-col gap-1'>Create New Entry</DialogHeader>
                <EntryForm races={openRaces} boats={boats} values={values} onChange={changeValues} invalid={invalid}>
                    {showTrackers && (
                        <div className='flex flex-col px-6'>
                            <p className='text-2xl font-bold'>Tracker</p>
                            <TrackerSelect trackers={trackers} value={trackerId} onChange={setTrackerId} />
                        </div>
                    )}
                </EntryForm>
                <DialogFooter>
                    <Button color='success' onClick={Submit} disabled={submitting}>
                        Submit
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
