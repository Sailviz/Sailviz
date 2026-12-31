import { createFileRoute } from '@tanstack/react-router'
import PhoneSignOnPage from '@features/signOn/phone-sign-on-page'

// The address on a club's sign-on poster, so it must never change.
function Page() {
    const { slug } = Route.useParams()
    return <PhoneSignOnPage key={slug} slug={slug} />
}

export const Route = createFileRoute('/c/$slug')({
    component: Page
})
