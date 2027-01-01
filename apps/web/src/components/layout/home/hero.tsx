import { MoveRight } from 'lucide-react'
import { Button } from '@components/ui/button'
import { Link } from '@tanstack/react-router'

export function Hero() {
    return (
        <div className='w-full bg-linear-to-b from-blue-500 to-blue-700 text-white py-12 lg:py-20'>
            <div className='container mx-auto px-4 flex gap-6 items-center flex-col text-center'>
                <h1 className='text-4xl md:text-6xl max-w-3xl tracking-tighter font-bold'>Run your club's racing from one screen</h1>
                <p className='text-lg md:text-xl leading-relaxed tracking-tight max-w-3xl'>
                    Sign boats on, run the start, record laps and get corrected results, without the paper and spreadsheets. Made for clubs run by volunteers.
                </p>
                <div className='flex flex-col sm:flex-row gap-3'>
                    <Button asChild size='lg' className='bg-yellow-400 text-black hover:bg-yellow-500'>
                        <Link to='/Demo'>
                            Try a practice race <MoveRight />
                        </Link>
                    </Button>
                    <Button asChild size='lg' className='bg-white text-blue-700 hover:bg-gray-100'>
                        <Link to='/Pricing' hash='contact'>
                            Talk to us about your club
                        </Link>
                    </Button>
                </div>
                <p className='font-medium'>Free trial for the 2027 season</p>
                <img
                    src='/images/home-race-screen.png'
                    alt='The race screen: the race timer, and a card for each boat to tap when it completes a lap'
                    width={1920}
                    height={898}
                    className='w-full h-auto max-w-5xl mt-4 rounded-lg shadow-2xl'
                />
            </div>
        </div>
    )
}
