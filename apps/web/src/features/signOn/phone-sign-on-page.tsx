import { useEffect, useRef, useState } from 'react'
import { ORPCError } from '@orpc/client'
import { skipToken, useQuery } from '@tanstack/react-query'
import { Link, useLoaderData } from '@tanstack/react-router'
import { SailVizIcon } from '@components/icons/sailviz-icon'
import { EntryForm, emptyEntry, findEmptyFields, type EntryErrors, type EntryValues } from '@components/layout/SignOn/EntryForm'
import { Button } from '@components/ui/button'
import { LoginForm } from '@components/login-form'
import { Switch } from '@components/ui/switch'
import { orpcClient } from '@lib/orpc'
import { keepPhoneEntries, phoneEntries } from '@lib/phoneEntries'
import type { Session } from '@lib/session'
import { SaveDetails } from './save-details'

// What happened to one race of the last sign-on.
interface Outcome {
    race: string
    boat: string
    // Why it isn't signed on. Null if it is.
    problem: string | null
}

const PhoneSignOnPage = ({ slug }: { slug: string }) => {
    const { data: club, error } = useQuery(orpcClient.signOn.club.queryOptions({ input: { slug }, retry: false }))

    const session: Session = useLoaderData({ from: '__root__' })
    // Practice mode logs people in without an account.
    const user = session?.user.isAnonymous ? undefined : session?.user
    const { data: savedBoats } = useQuery(orpcClient.user.signOnProfile.all.queryOptions({ enabled: !!user, staleTime: Infinity }))
    const [tokensOnPhone, setTokensOnPhone] = useState(phoneEntries)
    const { data: unsaved = [] } = useQuery(orpcClient.signOn.entries.queryOptions({ input: !user && tokensOnPhone.length > 0 ? { slug, tokens: tokensOnPhone } : skipToken }))
    const [loggingIn, setLoggingIn] = useState(false)
    const [isMine, setIsMine] = useState(true)

    const [values, setValues] = useState<EntryValues>(emptyEntry)
    const [invalid, setInvalid] = useState<EntryErrors>({})
    const [outcomes, setOutcomes] = useState<Outcome[]>([])
    const [submitting, setSubmitting] = useState(false)
    // A token for each entry. Trying again sends the same one, so if only the answer was lost
    // the server finds the entry it already saved. Changing anything makes it a new entry: someone
    // else entering the same boat must not be told they are signed on.
    const tokens = useRef<Record<string, string>>({})

    const races = club?.races ?? []
    const onlyFleet = races.length === 1 ? races[0]!.fleets[0]!.id : null

    // With one race there is nothing to pick.
    useEffect(() => {
        if (onlyFleet) setValues(current => ({ ...current, fleetIds: [onlyFleet] }))
    }, [onlyFleet])

    // Boats they have saved that can be entered here.
    const myBoats = (savedBoats ?? []).flatMap(saved => {
        const boat = club?.boats.find(boat => boat.id === saved.Boat.id)
        return boat ? { id: saved.id, helm: saved.Helm, crew: saved.Crew, sailNumber: saved.SailNumber, boat } : []
    })
    const fillIn = ({ helm, crew, sailNumber, boat }: (typeof myBoats)[number]) => {
        changeValues({ helm, crew, sailNumber, boat })
        setIsMine(true)
    }
    const firstBoat = myBoats[0]
    useEffect(() => {
        if (firstBoat) fillIn(firstBoat)
    }, [firstBoat?.id])

    const changeValues = (changes: Partial<EntryValues>) => {
        setValues(current => ({ ...current, ...changes }))
        setInvalid(current => ({ ...current, ...Object.fromEntries(Object.keys(changes).map(field => [field, false])) }))
    }

    const submit = async () => {
        const { boat, fleetIds, helm, crew, sailNumber } = values
        const errors = findEmptyFields(values)
        setInvalid(errors)
        if (Object.keys(errors).length > 0 || boat === null) return

        setSubmitting(true)
        const results: Outcome[] = []
        const notSignedOn: string[] = []
        for (const fleetId of fleetIds) {
            const race = races.find(race => race.fleets.some(fleet => fleet.id === fleetId))?.name ?? 'Race'
            const entry = { race, boat: `${boat.name} ${sailNumber}` }
            const token = (tokens.current[JSON.stringify([fleetId, helm, crew, boat.id, sailNumber])] ??= newToken())
            try {
                // without a time limit, a phone with a poor signal can wait for minutes
                await orpcClient.signOn.enter.call(
                    { slug, fleetId, helm, crew, boatId: boat.id, sailNumber, token, isMine: !!user && isMine },
                    { signal: AbortSignal.timeout(15_000) }
                )
                results.push({ ...entry, problem: null })
                if (!user) keepPhoneEntries([token])
            } catch (error) {
                results.push({ ...entry, problem: describe(error) })
                notSignedOn.push(fleetId)
            }
        }
        setSubmitting(false)
        setOutcomes(results)
        setTokensOnPhone(phoneEntries())
        // keep what they typed, for the races that are left
        setValues(notSignedOn.length > 0 ? { ...values, fleetIds: notSignedOn } : { ...emptyEntry, fleetIds: onlyFleet ? [onlyFleet] : [] })
        // An empty form is for someone else, unless they pick their own boat again.
        if (notSignedOn.length === 0 && myBoats.length > 0) setIsMine(false)
        window.scrollTo({ top: 0, behavior: 'smooth' })
    }

    const isDone = outcomes.length > 0 && outcomes.every(outcome => outcome.problem === null)

    return (
        <div className='mx-auto flex min-h-svh w-full max-w-lg flex-col gap-6 p-4'>
            <header className='flex items-center gap-3'>
                <SailVizIcon />
                <h1 className='text-2xl font-bold'>{club ? `${club.name} sign-on` : 'Race sign-on'}</h1>
            </header>

            {outcomes.map(outcome => (
                <OutcomeCard key={outcome.race} outcome={outcome} />
            ))}

            {!club && <p>{error ? `${describe(error)} Or use the club sign-on screen.` : "Loading today's races…"}</p>}
            {club && !club.enabled && <p>Phone sign-on is turned off for this club. Use the club sign-on screen.</p>}
            {club?.enabled && races.length === 0 && <p>No races are open for sign-on. A race closes when its start sequence begins.</p>}

            {unsaved.length > 0 && <SaveDetails key={tokensOnPhone[0]} entries={unsaved} justSignedOn={outcomes.some(outcome => outcome.problem === null)} />}
            {isDone && (
                <Button variant='outline' size='lg' onClick={() => setOutcomes([])}>
                    Sign on another boat or race
                </Button>
            )}
            {races.length > 0 && !user && unsaved.length === 0 && (
                <p className='text-sm'>
                    Have an account?{' '}
                    <button className='underline underline-offset-4' onClick={() => setLoggingIn(!loggingIn)}>
                        Log in
                    </button>{' '}
                    to sign on in one tap.
                </p>
            )}
            {loggingIn && !user && <LoginForm goTo={`/c/${slug}`} />}
            {races.length > 0 && !isDone && (
                <form
                    noValidate
                    onSubmit={e => {
                        e.preventDefault()
                        submit()
                    }}
                >
                    {myBoats.length > 0 && (
                        <div className='mb-4 flex flex-wrap gap-2'>
                            {myBoats.map(mine => (
                                <Button key={mine.id} type='button' variant='outline' onClick={() => fillIn(mine)}>
                                    {mine.helm}, {mine.boat.name} {mine.sailNumber}
                                </Button>
                            ))}
                        </div>
                    )}
                    <EntryForm
                        races={races.map(race => ({ ...race, name: `${race.time.slice(11, 16)} ${race.name}` }))}
                        boats={club?.boats}
                        values={values}
                        onChange={changeValues}
                        invalid={invalid}
                    />
                    {user && (
                        <label className='mb-6 flex items-center gap-3'>
                            <Switch checked={isMine} onCheckedChange={setIsMine} />
                            This is me. Add it to My Results.
                        </label>
                    )}
                    {invalid.fleetIds && <p className='mb-4 font-bold text-red-600'>Pick at least one race.</p>}
                    <Button type='submit' variant='green' size='big' className='mx-0 h-14' disabled={submitting}>
                        {submitting ? 'Signing on…' : 'Sign on'}
                    </Button>
                </form>
            )}

            {club && (
                <Link to='/club/$orgName' params={{ orgName: club.name }} className='py-4 text-center underline underline-offset-4'>
                    Recent results
                </Link>
            )}
        </div>
    )
}

const newToken = () => [...crypto.getRandomValues(new Uint8Array(32))].map(byte => byte.toString(16).padStart(2, '0')).join('')

function describe(error: unknown) {
    if (!(error instanceof ORPCError) || error.status >= 500) return 'No answer from SailViz. Check your signal and try again.'
    if (error.code === 'BAD_REQUEST') return 'Check the names and sail number. Use only letters and numbers.'
    if (error.code === 'CONFLICT') return 'This boat is already on the list. If you need help, see the race officer.'
    return `${error.message}.`
}

function OutcomeCard({ outcome: { race, boat, problem } }: { outcome: Outcome }) {
    return (
        <div role='status' className={`rounded-lg border-2 p-4 ${problem ? 'border-red-600' : 'border-green-600'}`}>
            <p className={`text-2xl font-bold ${problem ? 'text-red-600' : 'text-green-700'}`}>{problem ? 'NOT SIGNED ON' : "You're signed on"}</p>
            <p className='text-lg font-medium'>
                {boat}, {race}
            </p>
            {problem && <p>{problem}</p>}
        </div>
    )
}

export default PhoneSignOnPage
