import { useTheme } from 'next-themes'
import type { ChangeEvent, ReactNode } from 'react'
import Select, { type CSSObjectWithLabel } from 'react-select'
import { Input } from '@components/ui/input'
import { Switch } from '@components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@components/ui/tabs'

export interface EntryBoat {
    id: string
    name: string
    pursuitStartTime: number
}

export interface EntryRace {
    id: string
    name: string
    type: string
    fleets: { id: string; name: string }[]
}

export interface EntryValues {
    helm: string
    crew: string
    sailNumber: string
    boat: EntryBoat | null
    // One for each race being entered.
    fleetIds: string[]
}

export type EntryErrors = Partial<Record<keyof EntryValues, boolean>>

export const emptyEntry: EntryValues = { helm: '', crew: '', sailNumber: '', boat: null, fleetIds: [] }

export function findEmptyFields(values: EntryValues): EntryErrors {
    const errors: EntryErrors = {}
    if (values.helm.trim() == '') errors.helm = true
    if (values.boat == null) errors.boat = true
    if (values.sailNumber.trim() == '') errors.sailNumber = true
    if (values.fleetIds.length == 0) errors.fleetIds = true
    return errors
}

const capitalise = (text: string) =>
    text
        .split(' ')
        .map(word => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ')

/** The boat and races of a new entry, for the club's sign-on screen and sailors' phones. `children` go beside the races. */
export function EntryForm({
    races,
    boats,
    values,
    onChange,
    invalid,
    children
}: {
    // Only races that can still be entered.
    races: EntryRace[]
    boats: EntryBoat[] | undefined
    values: EntryValues
    onChange: (changes: Partial<EntryValues>) => void
    invalid: EntryErrors
    children?: ReactNode
}) {
    const { theme } = useTheme()
    const options = boats?.map(boat => ({ value: boat, label: boat.name })) ?? []

    const fleetsWithout = (race: EntryRace) => values.fleetIds.filter(id => !race.fleets.some(fleet => fleet.id == id))

    return (
        <>
            <div className='flex w-full flex-col gap-4 md:flex-row md:gap-0'>
                <div className='flex flex-col md:px-6 w-full'>
                    <label htmlFor='helm' className='text-2xl font-bold'>
                        Helm
                    </label>
                    <Input
                        id='helm'
                        type='text'
                        value={values.helm}
                        onChange={(e: ChangeEvent<HTMLInputElement>) => onChange({ helm: capitalise(e.target.value) })}
                        placeholder='J Bloggs'
                        autoComplete='off'
                        isInvalid={invalid.helm}
                    />
                </div>
                <div className='flex flex-col md:px-6 w-full'>
                    <label htmlFor='crew' className='text-2xl font-bold'>
                        Crew
                    </label>
                    <Input
                        id='crew'
                        type='text'
                        value={values.crew}
                        onChange={(e: ChangeEvent<HTMLInputElement>) => onChange({ crew: capitalise(e.target.value) })}
                        autoComplete='off'
                        isInvalid={invalid.crew}
                    />
                </div>
                <div className='flex flex-col md:px-6 w-full'>
                    <label htmlFor='Class' className='text-2xl font-bold'>
                        Class
                    </label>
                    <Select
                        inputId='Class'
                        className='w-full md:w-56 text-3xl'
                        options={options}
                        value={values.boat ? { value: values.boat, label: values.boat.name } : { value: null, label: '' }}
                        onChange={choice => onChange({ boat: choice?.value ?? null })}
                        styles={{
                            control: provided =>
                                ({
                                    ...provided,
                                    border: invalid.boat ? '2px solid #f31260' : 'none',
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
                <div className='flex flex-col md:px-6 w-full'>
                    <label htmlFor='SailNum' className='text-2xl font-bold'>
                        Sail Number
                    </label>
                    <Input
                        type='text'
                        id='SailNum'
                        autoComplete='off'
                        value={values.sailNumber}
                        onChange={(e: ChangeEvent<HTMLInputElement>) => onChange({ sailNumber: e.target.value })}
                        isInvalid={invalid.sailNumber}
                    />
                </div>
            </div>

            <div className='flex flex-col md:flex-row'>
                <div className='flex flex-col flex-2'>
                    <div className='text-4xl font-extrabold py-6 md:px-6'>Select Races</div>
                    {races.map(race => {
                        const selected = values.fleetIds.find(id => race.fleets.some(fleet => fleet.id == id))
                        return (
                            <div className='md:mx-6 mb-10' key={race.id}>
                                <div className='flex flex-row flex-wrap items-center gap-y-2'>
                                    <label htmlFor={race.id + 'Switch'} className='py-2 pr-4 font-bold md:px-4'>
                                        {race.name}
                                    </label>
                                    <Switch
                                        id={race.id + 'Switch'}
                                        checked={selected != undefined}
                                        // the first fleet is already picked
                                        onCheckedChange={on => onChange({ fleetIds: on ? [...fleetsWithout(race), race.fleets[0]!.id] : fleetsWithout(race) })}
                                        color='success'
                                    />
                                    <Tabs
                                        aria-label='Options'
                                        className='px-3'
                                        value={selected ?? ''}
                                        color='primary'
                                        onValueChange={fleetId => onChange({ fleetIds: [...fleetsWithout(race), fleetId] })}
                                    >
                                        {/* show buttons for each fleet in a series */}
                                        <TabsList>
                                            {race.fleets.map(fleet => (
                                                <TabsTrigger key={fleet.id} value={fleet.id} disabled={selected == undefined} className='data-[state=active]:bg-green-500'>
                                                    {fleet.name}
                                                </TabsTrigger>
                                            ))}
                                        </TabsList>
                                    </Tabs>
                                    {race.type == 'Pursuit' && (
                                        <div className='md:pl-6 py-auto text-2xl font-bold text-gray-700'>
                                            Start Time: {String(Math.floor((values.boat?.pursuitStartTime || 0) / 60)).padStart(2, '0')}:
                                            {String((values.boat?.pursuitStartTime || 0) % 60).padStart(2, '0')}
                                        </div>
                                    )}
                                </div>
                            </div>
                        )
                    })}
                </div>
                {children}
            </div>
        </>
    )
}
