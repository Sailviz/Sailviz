import { Check } from 'lucide-react'
import { createFileRoute } from '@tanstack/react-router'
import HomeNav from '@components/layout/home/navbar'
import { Footer } from '@components/layout/home/footer'
import { ContactEmail } from '@components/layout/home/contact'

const features = ['Unlimited races', 'Unlimited entries', 'Multiple fleets', 'Live results', 'Email support']

/** What a club gets, and how to ask for it. Also shown to clubs without a plan, in their settings. */
export function TrialOffer() {
    return (
        <div className='flex flex-col gap-6 items-start'>
            <h1 className='text-4xl font-bold tracking-tight'>Free trial for the 2027 season</h1>
            <p className='text-lg text-muted-foreground'>Use SailViz for your club's racing in 2027, free. We'll help you get set up.</p>
            <ul className='space-y-4'>
                {features.map(feature => (
                    <li key={feature} className='flex items-start'>
                        <Check className='h-5 w-5 text-blue-600 mr-2 mt-0.5 shrink-0' />
                        {feature}
                    </li>
                ))}
            </ul>
            <section id='contact' className='w-full scroll-mt-24 rounded-lg border p-6 flex flex-col gap-3'>
                <h2 className='text-2xl font-bold'>Set up your club</h2>
                <p>Email us with your club's name and roughly how many boats you race. Ask about trackers too, if you'd like live tracking.</p>
                <div className='text-lg font-medium'>
                    <ContactEmail />
                </div>
            </section>
        </div>
    )
}

function Page() {
    return (
        <div className='flex min-h-svh flex-col'>
            <HomeNav />
            <main className='flex-1 w-full max-w-xl mx-auto px-4 py-12'>
                <TrialOffer />
            </main>
            <Footer />
        </div>
    )
}

export const Route = createFileRoute('/Pricing/')({
    component: Page
})
