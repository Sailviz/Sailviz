import { useTheme } from 'next-themes'
import { useEffect, useState } from 'react'
import Select, { type CSSObjectWithLabel } from 'react-select'
import { Dialog, DialogContent, DialogFooter, DialogHeader } from '@components/ui/dialog'
import { Button } from '@components/ui/button'
import { Switch } from '@components/ui/switch'
import { Input } from '@components/ui/input'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { orpcClient } from '@lib/orpc'
import type { BoatType, ResultType } from '@sailviz/types'
import { TrackerSelect } from '@components/TrackerSelect'

const resultCodeOptions = [
    { label: 'None', value: '' },
    { label: 'Did Not Finish', value: 'DNF' },
    { label: 'Did Not Start', value: 'DNS' },
    { label: 'Disqualified', value: 'DSQ' },
    { label: 'On Course Side', value: 'OCS' },
    { label: 'Not Sailed Course', value: 'NSC' }
]

export default function EditResultModal({
    open,
    result,
    advancedEdit,
    onClose
}: {
    open: boolean
    result: ResultType | undefined
    advancedEdit: boolean
    onClose: () => void
}) {
    const { data: fleet } = useQuery(orpcClient.fleet.find.queryOptions({ input: { fleetId: result?.fleetId || '' }, enabled: !!result }))

    const { theme } = useTheme()
    const boats = useQuery(orpcClient.boat.org.session.queryOptions()).data as BoatType[]

    const updateResultMutation = useMutation(orpcClient.result.update.mutationOptions())
    const deleteResultMutation = useMutation(orpcClient.result.delete.mutationOptions())

    const { data: race } = useQuery(orpcClient.race.find.queryOptions({ input: { raceId: fleet?.raceId ?? '' }, enabled: !!fleet }))
    const raceType = race?.Type ?? 'Handicap'

    // Trackable lets a boat's tracker change until the race starts.
    const { data: org } = useQuery(orpcClient.organization.session.queryOptions({ enabled: open }))
    const canChangeTracker =
        open &&
        org?.orgData?.trackableEnabled === true &&
        org.id === race?.series?.orgId &&
        !!race.trackableEventId &&
        !race.abandoned &&
        race.fleets.every(fleet => fleet.startTime === 0)
    const { data: trackers } = useQuery(orpcClient.trackable.device.list.queryOptions({ input: { orgId: org?.id ?? '' }, enabled: canChangeTracker }))
    const participantId = result?.trackableParticipantId ?? ''
    const { data: participant, isLoading: trackerLoading } = useQuery(
        orpcClient.trackable.participant.find.queryOptions({ input: { participantId }, enabled: canChangeTracker && participantId !== '' })
    )
    // Undefined until it is changed here.
    const [newTrackerId, setNewTrackerId] = useState<string | null | undefined>(undefined)
    const currentTrackerId = participantId === '' ? null : (participant?.trackerId ?? null)

    const queryClient = useQueryClient()

    const [viewLaps, setViewLaps] = useState(false)
    const [resultCodeOption, setResultCodeOption] = useState({ label: '', value: '' })
    const [boatOption, setBoatOption] = useState({ label: '', value: {} as BoatType })
    const [numberLaps, setNumberLaps] = useState(0)

    const [basicElapsed, setBasicElapsed] = useState('00:00:00')

    const [helm, setHelm] = useState('')
    const [crew, setCrew] = useState('')
    const [boat, setBoat] = useState<BoatType>({} as BoatType)
    const [sailNumber, setSailNumber] = useState('')

    const [handicapPosition, setHandicapPosition] = useState(0)
    const [pursuitPosition, setPursuitPosition] = useState(0)

    let options: { label: string; value: BoatType }[] = []
    boats?.forEach((boat: BoatType) => {
        options.push({ value: boat as BoatType, label: boat.name })
    })

    const submit = async () => {
        let finishTime = basicElapsed.split(':').reduce((acc, time) => 60 * acc + +time, 0) + fleet!.startTime
        if (basicElapsed == '00:00:00') {
            finishTime = 0 // if no time is set make finish time 0, effectively setting the boat to have not finished
        }
        const saved = await updateResultMutation.mutateAsync({
            ...result!,
            Helm: helm,
            Crew: crew,
            boat: boat,
            SailNumber: sailNumber,
            finishTime: finishTime,
            resultCode: resultCodeOption.value,
            numberLaps: numberLaps,
            PursuitPosition: pursuitPosition,
            HandicapPosition: handicapPosition,
            trackerId: canChangeTracker ? newTrackerId : undefined
        })
        if (saved.trackingError) alert(`Saved, but Trackable wasn't updated: ${saved.trackingError}`)

        await queryClient.invalidateQueries({
            queryKey: orpcClient.fleet.find.key({ type: 'query', input: { fleetId: fleet!.id } })
        })
        await queryClient.invalidateQueries({
            queryKey: orpcClient.race.find.key({ type: 'query', input: { raceId: fleet!.raceId } })
        })
        await queryClient.invalidateQueries({ queryKey: orpcClient.trackable.participant.find.key({ type: 'query' }) })

        onClose()
    }

    const onDelete = async (result: ResultType) => {
        const removed = await deleteResultMutation.mutateAsync({ id: result.id })
        if (removed.trackingError) alert(`Removed, but the boat is still in Trackable: ${removed.trackingError}`)
        await queryClient.invalidateQueries({
            queryKey: orpcClient.fleet.find.key({ type: 'query', input: { fleetId: fleet!.id } })
        })
        onClose()
    }

    useEffect(() => {
        if (result == undefined || fleet == undefined) {
            return
        }
        setHelm(result.Helm)
        setCrew(result.Crew)
        setBoat(result.boat)
        setHandicapPosition(result.HandicapPosition)
        setPursuitPosition(result.PursuitPosition)
        setSailNumber(result.SailNumber)
        setNumberLaps(result.numberLaps)
        setBasicElapsed(new Date(Math.max(0, (result.finishTime - fleet.startTime) * 1000)).toISOString().substring(11, 19))
        if (result.boat != null) {
            setBoatOption({ label: result.boat?.name, value: result.boat })
        } else {
            setBoatOption({ label: '', value: {} as BoatType })
        }
        setResultCodeOption(result.resultCode == '' ? { label: 'None', value: '' } : { label: result.resultCode, value: result.resultCode })
    }, [result, fleet])

    useEffect(() => setNewTrackerId(undefined), [result, open])

    return (
        <Dialog open={open} onOpenChange={() => onClose()}>
            <DialogContent className='max-w-full md:max-w-8/12' title='Edit Result'>
                <DialogHeader className='flex flex-col gap-1'>Edit Result</DialogHeader>
                <div className='-mx-4 no-scrollbar max-h-[65vh] overflow-y-auto px-4 md:max-h-full'>
                    <div className='flex  w-full flex-col md:flex-row'>
                        <div className='flex flex-col px-6 w-full'>
                            <p className='text-2xl font-bold'>Helm</p>

                            <Input type='text' value={helm} onChange={e => setHelm(e.target.value)} />
                        </div>

                        <div className='flex flex-col px-6 w-full'>
                            <p className='text-2xl font-bold'>Crew</p>

                            <Input type='text' value={crew} onChange={e => setCrew(e.target.value)} placeholder=' ' />
                        </div>

                        <div className='flex flex-col px-6 w-full'>
                            <p className='text-2xl font-bold'>Class</p>

                            <Select
                                id='Class'
                                className=' w-56 h-full text-3xl'
                                options={options}
                                value={boatOption}
                                onChange={choice => {
                                    setBoatOption(choice!)
                                    setBoat(choice!.value)
                                }}
                                styles={{
                                    control: provided =>
                                        ({
                                            ...provided,
                                            border: 'none',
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

                            <Input type='text' value={sailNumber} onChange={e => setSailNumber(e.target.value)} placeholder=' ' />
                        </div>
                    </div>
                    {canChangeTracker && (
                        <div className='flex flex-col px-6 mt-2'>
                            <p className='text-2xl font-bold'>Tracker</p>
                            <TrackerSelect
                                trackers={trackers}
                                value={newTrackerId === undefined ? currentTrackerId : newTrackerId}
                                onChange={setNewTrackerId}
                                disabled={trackerLoading}
                            />
                        </div>
                    )}
                    {advancedEdit ? (
                        <>
                            <div className='flex flex-row mt-2'>
                                <p className='text-2xl font-bold py-6'>Result Info</p>
                            </div>

                            <div className='flex flex-col md:flex-row mt-2'>
                                <div className='flex flex-col px-6 w-1/4'>
                                    <p className='text-2xl font-bold'>Finish Code</p>

                                    <Select
                                        id='editResultCode'
                                        className=' w-56 h-full text-3xl'
                                        options={resultCodeOptions}
                                        value={resultCodeOption}
                                        onChange={choice => setResultCodeOption(choice!)}
                                        styles={{
                                            control: provided =>
                                                ({
                                                    ...provided,
                                                    border: 'none',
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
                                {raceType == 'Handicap' ? (
                                    <div className='flex flex-col px-6 w-1/4'>
                                        <p className='text-2xl font-bold'>Position</p>

                                        <Input type='number' value={handicapPosition.toString()} onChange={e => setHandicapPosition(parseInt(e.target.value))} />
                                    </div>
                                ) : (
                                    <div className='flex flex-col px-6 w-1/4'>
                                        <p className='text-2xl font-bold'>Position</p>

                                        <Input type='number' value={pursuitPosition.toString()} onChange={e => setPursuitPosition(parseInt(e.target.value))} />
                                    </div>
                                )}

                                <div className='flex flex-row w-full'>
                                    <div className='flex flex-col px-6 w-full' key={numberLaps}>
                                        <p className='text-2xl font-bold'>Laps</p>

                                        <Input
                                            type='number'
                                            id='NumberofLaps'
                                            defaultValue={numberLaps.toString()}
                                            onChange={e => {
                                                setNumberLaps(parseInt(e.target.value))
                                            }}
                                        />
                                    </div>
                                    {raceType == 'Handicap' ? (
                                        <div className='flex flex-col px-6 w-full' key={basicElapsed}>
                                            <p className='text-2xl font-bold'>Finish Time</p>

                                            <Input
                                                type='time'
                                                step={'1'}
                                                defaultValue={basicElapsed}
                                                onBlur={e => {
                                                    setBasicElapsed(e.target.value)
                                                }}
                                            />
                                        </div>
                                    ) : (
                                        <div className='flex flex-col px-6 w-full' key={basicElapsed}></div>
                                    )}
                                </div>
                            </div>
                            <div className='flex flex-col md:flex-row mt-2 px-6'>
                                <Switch
                                    id={'AdvancedModeSwitch'}
                                    checked={viewLaps}
                                    onClick={() => {
                                        setViewLaps(!viewLaps)
                                    }}
                                />

                                <label className='text-2xl font-bold' htmlFor={'AdvancedModeSwitch'}>
                                    View Lap Data
                                </label>
                            </div>
                            {viewLaps ? (
                                <div className='flex flex-col md:flex-row w-full flex-wrap' id='LapData'>
                                    {result?.laps.map((lap: LapDataType, index: number) => {
                                        return (
                                            <div className='flex flex-col px-6 w-min' key={lap.time + index}>
                                                <p className='text-2xl font-bold p-2'>Lap {index + 1}</p>
                                                <div className='flex flex-row'>
                                                    {new Date(Math.max(0, (lap.time - fleet!.startTime) * 1000)).toISOString().substring(11, 19)}
                                                </div>
                                            </div>
                                        )
                                    })}
                                </div>
                            ) : (
                                <></>
                            )}
                        </>
                    ) : (
                        <></>
                    )}
                </div>
                <DialogFooter>
                    {advancedEdit ? (
                        <Button color='danger' onClick={() => onDelete(result!)}>
                            Remove
                        </Button>
                    ) : (
                        <></>
                    )}
                    <Button color='primary' onClick={submit}>
                        Save
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
