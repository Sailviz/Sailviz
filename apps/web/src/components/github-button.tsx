import { Button } from '@components/ui/button'
import { signIn } from '@sailviz/auth/client'
import { Github } from 'lucide-react'

/** Logs in with GitHub, or makes an account the first time. */
export function GitHubButton({ goTo = '/dashboard/me' }: { goTo?: string }) {
    const handleGitHubLogin = async () => {
        const callbackURL = import.meta.env.VITE_BASE_URL + goTo
        // On success the browser leaves for GitHub, which sends it back to callbackURL
        // logged in, so there is no session to check here.
        const { error } = await signIn.social({ provider: 'github', callbackURL }).catch(error => ({ error }))
        if (error) alert('Could not reach GitHub to log in. Please try again.')
    }

    return (
        <Button onClick={handleGitHubLogin} className='w-full' variant='outline'>
            <Github />
            <span>Continue with GitHub</span>
        </Button>
    )
}
