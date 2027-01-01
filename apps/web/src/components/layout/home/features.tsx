import { Check } from 'lucide-react'
import { Button } from '@components/ui/button'
import { Link } from '@tanstack/react-router'

const raceFeatures = [
    { title: 'Run the start', text: 'The screen counts down and shows which flags to raise. Connect a horn and it sounds the signals too.' },
    { title: 'Record laps and finishes', text: 'Tap a boat as it crosses the line. Undo a wrong tap, or retire a boat, from the same screen.' },
    { title: 'Handicap and pursuit races', text: 'Race one fleet, or several with their own starts.' }
]

const clubNeeds = ['A tablet, touchscreen or laptop with a web browser', 'An internet connection where you run the race', 'Your usual horn and flags']

export const Features = () => (
    <div className='w-full bg-gray-100 text-gray-950 py-16 lg:py-24' id='features-section'>
        <div className='container mx-auto px-4 flex flex-col gap-16 lg:gap-24'>
            <div className='grid grid-cols-1 md:grid-cols-3 gap-10'>
                {raceFeatures.map(feature => (
                    <div key={feature.title} className='flex flex-col gap-2'>
                        <h2 className='text-xl font-semibold'>{feature.title}</h2>
                        <p className='text-gray-600'>{feature.text}</p>
                    </div>
                ))}
            </div>

            <div className='grid grid-cols-1 lg:grid-cols-2 gap-10 items-center'>
                <div className='flex flex-col gap-4'>
                    <h2 className='text-3xl md:text-4xl tracking-tight font-bold'>Sign on without the paper</h2>
                    <p className='text-lg text-gray-600'>
                        Sailors enter on a screen in the clubhouse, or scan a QR code and sign on from their phone. The race officer gets a list they can read, with no
                        retyping.
                    </p>
                </div>
                <img
                    src='/images/home-sign-on.png'
                    alt='The sign-on page on a phone, with the sailor, boat and races filled in'
                    width={780}
                    height={1660}
                    loading='lazy'
                    className='w-60 h-auto mx-auto rounded-3xl border-8 border-gray-900 shadow-xl'
                />
            </div>

            <div className='flex flex-col gap-6'>
                <div className='flex flex-col gap-4 max-w-3xl'>
                    <h2 className='text-3xl md:text-4xl tracking-tight font-bold'>Results as soon as racing ends</h2>
                    <p className='text-lg text-gray-600'>
                        SailViz works out the corrected times from each boat's handicap. Show live results on a clubhouse screen, and let sailors look them up at home.
                    </p>
                </div>
                <img
                    src='/images/home-results.png'
                    alt='A results table with each boat’s position, elapsed time, corrected time and laps'
                    width={1848}
                    height={795}
                    loading='lazy'
                    className='w-full h-auto rounded-lg border bg-white shadow-xl'
                />
            </div>

            <div className='grid grid-cols-1 lg:grid-cols-2 gap-10'>
                <div className='flex flex-col gap-4 rounded-lg bg-white p-6 border'>
                    <h2 className='text-2xl font-bold'>What your club needs</h2>
                    <ul className='flex flex-col gap-3'>
                        {clubNeeds.map(need => (
                            <li key={need} className='flex gap-3'>
                                <Check className='size-5 mt-0.5 shrink-0 text-blue-600' />
                                {need}
                            </li>
                        ))}
                    </ul>
                    <p className='text-gray-600'>We'll help you get set up.</p>
                </div>
                <div className='flex flex-col gap-4 items-start rounded-lg bg-white p-6 border'>
                    <h2 className='text-2xl font-bold'>Add live tracking (optional)</h2>
                    <p className='text-gray-600'>Put a Trackable tracker on each boat to follow the race live on a map and see every boat's lap times.</p>
                    <Button asChild variant='outline'>
                        <Link to='/Pricing' hash='contact'>
                            Ask about trackers
                        </Link>
                    </Button>
                </div>
            </div>
        </div>
    </div>
)
