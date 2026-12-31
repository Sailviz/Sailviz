import { useState } from 'react'
import { LoginForm } from '@components/login-form'
import { RegisterForm } from '@components/register-form'
import { Button } from '@components/ui/button'
import { setEntriesToClaim } from '@lib/phoneEntries'

interface PhoneEntry {
    token: string
    race: string
    isToday: boolean
    helm: string
    boat: string
    place: string | null
}

/** Offers to save this phone's entries to an account. My Results links them once there is a login. */
export function SaveDetails({ entries, justSignedOn }: { entries: PhoneEntry[]; justSignedOn: boolean }) {
    const [dismissed, setDismissed] = useState(false)
    const [form, setForm] = useState<'create' | 'login' | null>(null)
    const [chosen, setChosen] = useState<string | null>(null)

    // One phone may sign on several people.
    const people = [...new Set(entries.map(entry => entry.helm))]
    const me = people.length === 1 ? people[0]! : chosen
    const results = entries.filter(entry => entry.isToday && entry.place !== null)

    const open = (form: 'create' | 'login', helm = me) => {
        setForm(form)
        setChosen(helm)
        setEntriesToClaim(entries.filter(entry => entry.helm === helm).map(entry => entry.token))
    }

    if (form && me === null) {
        return (
            <Card>
                <p className='text-xl font-bold'>Which one is you?</p>
                {people.map(helm => (
                    <Button key={helm} size='lg' variant='outline' onClick={() => open(form, helm)}>
                        {helm}
                    </Button>
                ))}
            </Card>
        )
    }

    if (form) {
        const goTo = '/dashboard/me/races'
        const boats = [...new Set(entries.filter(entry => entry.helm === me).map(entry => entry.boat))]
        return (
            <Card>
                <p className='text-lg'>
                    Saving <b>{me}</b>, {boats.join(', ')}
                </p>
                {form === 'create' ? <RegisterForm name={me!} goTo={goTo} onLogin={() => open('login')} /> : <LoginForm goTo={goTo} onRegister={() => open('create')} />}
            </Card>
        )
    }

    const buttons = (save: string) => (
        <>
            <Button size='lg' variant='green' onClick={() => open('create')}>
                {save}
            </Button>
            <Button size='lg' variant='outline' onClick={() => open('login')}>
                I have an account: log in
            </Button>
        </>
    )

    if (justSignedOn && !dismissed) {
        return (
            <Card>
                <p className='text-xl font-bold'>Save your details for next time?</p>
                <p>Sign on in one tap, and keep all your results in one place.</p>
                {buttons('Save my details')}
                <Button size='lg' variant='ghost' onClick={() => setDismissed(true)}>
                    No thanks
                </Button>
            </Card>
        )
    }

    if (!justSignedOn && results.length > 0) {
        return (
            <Card>
                {results.map(({ token, race, helm, boat, place }) => (
                    <div key={token}>
                        <p className='text-2xl font-bold'>{/^\d+$/.test(place!) ? `Position ${place}` : place}</p>
                        <p>
                            {helm}, {boat}, {race}
                        </p>
                    </div>
                ))}
                {buttons('Save this to My Results')}
            </Card>
        )
    }

    return (
        <p className='text-center text-sm'>
            Want your results in one place?{' '}
            <button className='underline underline-offset-4' onClick={() => open('create')}>
                Save your details
            </button>
        </p>
    )
}

const Card = ({ children }: { children: React.ReactNode }) => <section className='flex flex-col gap-3 rounded-lg border-2 p-4'>{children}</section>
