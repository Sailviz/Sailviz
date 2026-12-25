import { useTheme } from 'next-themes'
import Select, { type CSSObjectWithLabel } from 'react-select'

export type Tracker = { id: string; name: string }

// Picks the tracker a boat carries. Null means none.
export function TrackerSelect({
    trackers,
    value,
    onChange,
    disabled = false
}: {
    trackers: Tracker[] | undefined
    value: string | null
    onChange: (trackerId: string | null) => void
    disabled?: boolean
}) {
    const { theme } = useTheme()
    const dark = theme == 'dark'
    const options = trackers?.map(tracker => ({ label: tracker.name, value: tracker.id })) ?? []
    // A boat can carry a tracker that is no longer in the list.
    const selected = value ? (options.find(option => option.value === value) ?? { label: value, value }) : null

    return (
        <Select<{ label: string; value: string }>
            inputId='trackerId'
            aria-label='Tracker'
            className='w-56 text-3xl'
            options={options}
            value={selected}
            onChange={choice => onChange(choice?.value ?? null)}
            isClearable
            isDisabled={disabled}
            menuPlacement='auto'
            placeholder='None'
            noOptionsMessage={() => 'No trackers found'}
            styles={{
                control: provided =>
                    ({
                        ...provided,
                        border: 'none',
                        padding: '0.5rem',
                        fontSize: '1rem',
                        borderRadius: '0.5rem',
                        backgroundColor: dark ? '#27272a' : '#f4f4f5',
                        '&:hover': { backgroundColor: dark ? '#3f3f46' : '#e4e4e7' }
                    }) as CSSObjectWithLabel,
                option: (provided, state) =>
                    ({
                        ...provided,
                        color: dark ? 'white' : 'black',
                        backgroundColor: dark ? (state.isSelected ? '#27272a' : '#18181b') : state.isSelected ? '#f4f4f5' : 'white',
                        '&:hover': { backgroundColor: dark ? '#3f3f46' : '#d4d4d8' }
                    }) as CSSObjectWithLabel,
                menu: provided =>
                    ({
                        ...provided,
                        backgroundColor: dark ? '#18181b' : 'white',
                        border: dark ? '2px solid #3f3f46' : '2px solid #d4d4d8',
                        fontSize: '1rem'
                    }) as CSSObjectWithLabel,
                input: provided => ({ ...provided, color: dark ? 'white' : 'black' }) as CSSObjectWithLabel,
                singleValue: provided => ({ ...provided, color: dark ? 'white' : 'black' }) as CSSObjectWithLabel
            }}
        />
    )
}
