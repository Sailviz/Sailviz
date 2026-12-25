import { useTheme } from 'next-themes'
import { type ChangeEvent, useEffect, useState } from 'react'
import Select, { type CSSObjectWithLabel } from 'react-select'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTrigger } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Switch } from '@components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@components/ui/tabs'
import { Button } from '@components/ui/button'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { orpcClient } from '@lib/orpc'
import * as Types from '@sailviz/types'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import isTauriRuntime from '../../../is-tauri'
import { TrackerSelect, type Tracker } from '@components/TrackerSelect'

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
                setBoatError(true)
                setSailNumError(true)
            }
        })
    )

    const [open, setOpen] = useState(false)
    const [helm, setHelm] = useState('')
    const [crew, setCrew] = useState('')
    const [sailNumber, setSailNumber] = useState('')
    const [trackerId, setTrackerId] = useState<string | null>(null)
    const [submitting, setSubmitting] = useState(false)

    const queryClient = useQueryClient()

    const { theme } = useTheme()

    const [selectedRaces, setSelectedRaces] = useState<string[]>([])
    //array of fleets, dimensionally equal to selectedRaces
    const [selectedFleets, setSelectedFleets] = useState<string[]>([])
    const [selectedBoat, setSelectedBoat] = useState({ label: '', value: {} as Types.BoatType })

    const [helmError, setHelmError] = useState(false)
    const [boatError, setBoatError] = useState(false)
    const [sailNumError, setSailNumError] = useState(false)

    let options: { label: string; value: Types.BoatType }[] = []

    //set the first boat as the selected boat
    if (boats && boats.length > 0) {
        boats.forEach((boat: Types.BoatType) => {
            options.push({ value: boat as Types.BoatType, label: boat.name })
        })
    }

    const CapitaliseInput = (e: ChangeEvent<HTMLInputElement>) => {
        const sentence = e.target.value.split(' ')
        const capitalizedWords = sentence.map(word => word.charAt(0).toUpperCase() + word.slice(1))
        const capitalisedSentence = capitalizedWords.join(' ')
        if (e.target.id == 'helm') setHelm(capitalisedSentence)
        if (e.target.id == 'crew') setCrew(capitalisedSentence)
    }

    const updateRaceSelection = (race: Types.RaceType, value: boolean) => {
        if (value) {
            console.log(race)
            setSelectedRaces([...new Set([...selectedRaces, race.id])])
            //add the first fleet of race to pre-select it
            setSelectedFleets([...new Set([...selectedFleets, race.fleets[0]!.id])])
        } else {
            setSelectedRaces(selectedRaces.filter(value => value != race.id))
            //remove all fleets from the selected fleets that are in this race

            setSelectedFleets(selectedFleets.filter(value => !race.fleets.flatMap(fleet => fleet.id).includes(value)))
        }
    }

    const Submit = async () => {
        //don't process submission if it's disabled
        if (submitting) return

        //check if all fields are filled in
        let error = false
        if (helm == '') {
            setHelmError(true)
            error = true
        }
        if (selectedBoat.label == '') {
            setBoatError(true)
            error = true
        }
        if (sailNumber == '') {
            setSailNumError(true)
            error = true
        }
        //check that at least one fleet is selected
        console.log(selectedFleets.length)
        if (selectedFleets.length <= 0) {
            alert('Please select at least one race')
            error = true
        }
        if (error) return

        //call submit for each fleet selected. One race going wrong doesn't stop the others
        setSubmitting(true)
        const problems: string[] = []
        let entered = 0
        for (const fleetId of selectedFleets) {
            const race = todaysRaces?.find(race => race.fleets.some(fleet => fleet.id == fleetId))
            const raceName = `${race?.series?.name} ${race?.number}`
            try {
                const result = await createResultMutation.mutateAsync({ fleetId, helm, crew, boat: selectedBoat.value, sailNumber, trackerId })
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
        setHelmError(false)
        setBoatError(false)
        setSailNumError(false)
        setHelm('')
        setCrew('')
        setSailNumber('')
        setSelectedRaces([])
        setSelectedFleets([])
        setSelectedBoat({ label: '', value: {} as Types.BoatType })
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
                <div className='flex w-full'>
                    <div className='flex flex-col px-6 w-full'>
                        <p className='text-2xl font-bold'>Helm</p>

                        <Input
                            id='helm'
                            type='text'
                            value={helm}
                            onChange={e => {
                                setHelmError(false)
                                CapitaliseInput(e)
                            }}
                            placeholder='J Bloggs'
                            autoComplete='off'
                            isInvalid={helmError}
                        />
                    </div>
                    <div className='flex flex-col px-6 w-full'>
                        <p className='text-2xl font-bold'>Crew</p>
                        <Input id='crew' type='text' value={crew} onChange={CapitaliseInput} autoComplete='off' />
                    </div>
                    <div className='flex flex-col px-6 w-full'>
                        <p className='text-2xl font-bold'>Class</p>
                        <Select
                            id='Class'
                            className=' w-56 text-3xl'
                            options={options}
                            value={selectedBoat}
                            onChange={choice => {
                                setBoatError(false)
                                setSelectedBoat(choice!)
                            }}
                            styles={{
                                control: provided =>
                                    ({
                                        ...provided,
                                        border: boatError ? '2px solid #f31260' : 'none',
                                        padding: '0.5rem',
                                        fontSize: '1rem',
                                        borderRadius: '0.5rem',
                                        color: 'white',
                                        backgroundColor: theme == 'dark' ? '#27272a' : '#f4f4f5',
                                        '&:hover': {
                                            backgroundColor: theme == 'dark' ? '#3f3f46' : '#e4e4e7'
                                        }
                                    }) as CSSObjectWithLabel,
                                option: (provided, state) =>
                                    ({
                                        ...provided,
                                        color: theme == 'dark' ? 'white' : 'black',
                                        backgroundColor: theme == 'dark' ? (state.isSelected ? '#27272a' : '#18181b') : state.isSelected ? '#f4f4f5' : 'white',
                                        '&:hover': {
                                            backgroundColor: theme == 'dark' ? '#3f3f46' : '#d4d4d8'
                                        }
                                    }) as CSSObjectWithLabel,
                                menu: provided =>
                                    ({
                                        ...provided,
                                        backgroundColor: theme == 'dark' ? '#18181b' : 'white',
                                        border: theme == 'dark' ? '2px solid #3f3f46' : '2px solid #d4d4d8',
                                        fontSize: '1rem'
                                    }) as CSSObjectWithLabel,
                                input: provided =>
                                    ({
                                        ...provided,
                                        color: theme == 'dark' ? 'white' : 'black'
                                    }) as CSSObjectWithLabel,
                                singleValue: provided =>
                                    ({
                                        ...provided,
                                        color: theme == 'dark' ? 'white' : 'black'
                                    }) as CSSObjectWithLabel
                            }}
                        />
                    </div>
                    <div className='flex flex-col px-6 w-full'>
                        <p className='text-2xl font-bold'>Sail Number</p>
                        <Input
                            type='text'
                            id='SailNum'
                            autoComplete='off'
                            onChange={e => {
                                setSailNumError(false)
                                setSailNumber(e.target.value)
                            }}
                            isInvalid={sailNumError}
                        />
                    </div>
                </div>

                <div className='flex flex-row'>
                    <div className='flex flex-col flex-2'>
                        <div className='text-4xl font-extrabold p-6'>Select Races</div>
                        {todaysRaces.map(race => {
                            if (race.fleets.some(fleet => fleet.startTime != 0)) {
                                //a fleet in the race has started so don't allow entry
                                return <div key={race.id + 'finished'}></div>
                            }

                            return (
                                <div className='mx-6 mb-10' key={race.id + 'select'}>
                                    <div className='flex flex-row'>
                                        <div className='py-2 font-bold px-4'>
                                            {race.series!.name} {race.number}
                                        </div>
                                        <Switch
                                            id={race.id + 'Switch'}
                                            onCheckedChange={value => {
                                                updateRaceSelection(race, value)
                                            }}
                                            color='success'
                                        />
                                        <Tabs
                                            aria-label='Options'
                                            className='px-3'
                                            value={selectedFleets.find(fleetId => race.fleets.flatMap(fleet => fleet.id).includes(fleetId))}
                                            color='primary'
                                            //insert the selected fleet into the selectedFleets array at the index of the race
                                            onValueChange={key => {
                                                console.log(key.toString())
                                                // remove fleets associated with this race
                                                let arr = selectedFleets.filter(value => !race.fleets.flatMap(fleet => fleet.id).includes(value))
                                                arr.push(key.toString())
                                                setSelectedFleets(arr)
                                            }}
                                        >
                                            {/* show buttons for each fleet in a series */}
                                            <TabsList>
                                                {race.fleets.map((fleet: Types.FleetType) => {
                                                    return (
                                                        <TabsTrigger
                                                            key={fleet.id + 'select'}
                                                            value={fleet.id}
                                                            disabled={selectedRaces.findIndex(r => r == race.id) == -1 ? true : false}
                                                            className='data-[state=active]:bg-green-500'
                                                        >
                                                            {fleet.fleetSettings.name}
                                                        </TabsTrigger>
                                                    )
                                                })}
                                            </TabsList>
                                        </Tabs>
                                        {race.Type == 'Pursuit' ? (
                                            <div className='pl-6 py-auto text-2xl font-bold text-gray-700'>
                                                Start Time: {String(Math.floor((selectedBoat.value.pursuitStartTime || 0) / 60)).padStart(2, '0')}:
                                                {String((selectedBoat.value.pursuitStartTime || 0) % 60).padStart(2, '0')}
                                            </div>
                                        ) : (
                                            <></>
                                        )}
                                    </div>
                                </div>
                            )
                        })}
                    </div>
                    {showTrackers && (
                        <div className='flex flex-col px-6'>
                            <p className='text-2xl font-bold'>Tracker</p>
                            <TrackerSelect trackers={trackers} value={trackerId} onChange={setTrackerId} />
                        </div>
                    )}
                </div>
                <DialogFooter>
                    <Button color='success' onClick={Submit} disabled={submitting}>
                        Submit
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
