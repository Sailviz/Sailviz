import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Button } from '@components/ui/button'
import { orpcClient } from '@lib/orpc'

export function Stats() {
    const { data: laps } = useQuery(orpcClient.lap.global.queryOptions())

    return (
        <div className='w-full bg-white text-gray-950 py-16 lg:py-24'>
            <div className='container mx-auto px-4 flex flex-col gap-4 items-center text-center'>
                <h2 className='text-3xl md:text-4xl tracking-tight font-bold'>In use at Whitefriars Sailing Club</h2>
                {laps !== undefined && <p className='text-lg text-gray-600'>{laps.toLocaleString('en-GB')} laps recorded with SailViz so far.</p>}
                <Button asChild variant='outline'>
                    <Link to='/club/$orgName' params={{ orgName: 'WhitefriarsSC' }}>
                        See their results
                    </Link>
                </Button>
            </div>
        </div>
    )
}
