import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { GitHubButton } from '@components/github-button'
import { signUp } from '@sailviz/auth/client'
import { useState } from 'react'
import { useNavigate, useRouter } from '@tanstack/react-router'

/** `goTo` is where to go afterwards, and `name` who the account is for, if known. */
export function RegisterForm({ name = '', goTo = '/dashboard/me', onLogin }: { name?: string; goTo?: string; onLogin?: () => void }) {
    const navigate = useNavigate()
    const router = useRouter()
    const [problem, setProblem] = useState('')
    const [submitting, setSubmitting] = useState(false)
    const [password, setPassword] = useState('')
    const [email, setEmail] = useState('')

    const createUser = async () => {
        setSubmitting(true)
        const { error } = await signUp.email({
            email: email,
            password: password,
            name,
            startPage: 'dashboard/me'
        })
        setSubmitting(false)
        if (error) {
            setProblem(error.message || 'No answer from SailViz. Check your signal and try again.')
            return
        }

        // so the pages know who is logged in
        await router.invalidate()
        navigate({ to: goTo })
    }
    return (
        <div className='flex flex-col gap-6'>
            <div className='flex flex-col gap-6'>
                <div className='flex flex-col items-center gap-2'>
                    <a href='#' className='flex flex-col items-center gap-2 font-medium'>
                        <span className='sr-only'>SailViz</span>
                    </a>
                    <h1 className='text-xl font-bold'>Welcome to SailViz.</h1>
                    <div className='text-center text-sm'>
                        Already have an account?{' '}
                        <a
                            href='/Login'
                            onClick={e => {
                                if (!onLogin) return
                                e.preventDefault()
                                onLogin()
                            }}
                            className='underline underline-offset-4'
                        >
                            Login
                        </a>
                    </div>
                </div>
            </div>
            <form
                onSubmit={e => {
                    e.preventDefault()
                    createUser()
                }}
            >
                <div className='flex flex-col gap-6'>
                    <div className='grid gap-2'>
                        Email
                        <Input id='email' name='email' type='email' autoComplete='email' required value={email} onChange={e => setEmail(e.target.value)} />
                    </div>
                    <div className='grid gap-2'>
                        Password
                        <Input
                            id='password'
                            name='password'
                            type='password'
                            autoComplete='new-password'
                            required
                            minLength={4}
                            value={password}
                            onChange={e => setPassword(e.target.value)}
                        />
                    </div>
                    {problem && (
                        <p role='alert' className='font-bold text-red-600'>
                            {problem}
                        </p>
                    )}
                    <Button type='submit' className='w-full' disabled={submitting}>
                        <span>Create Account</span>
                    </Button>
                </div>
            </form>
            <GitHubButton goTo={goTo} />
            {/* <div className='text-balance text-center text-xs text-muted-foreground [&_a]:underline [&_a]:underline-offset-4 hover:[&_a]:text-primary  '>
                By clicking continue, you agree to our <a href='#'>Terms of Service</a> and <a href='#'>Privacy Policy</a>.
            </div> */}
        </div>
    )
}
