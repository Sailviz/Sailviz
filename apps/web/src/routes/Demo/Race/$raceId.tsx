import { useEffect } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import dayjs from 'dayjs'
import FleetHandicapResultsTable from '@components/tables/FleetHandicapResultsTable'
import { PageSkeleton } from '@components/layout/PageSkeleton'
import BackButton from '@components/layout/backButton'
import { Button } from '@components/ui/button'
import { useQuery } from '@tanstack/react-query'
import { orpcClient } from '@lib/orpc'
import type { RaceType } from '@sailviz/types'

function Page() {
    const navigate = useNavigate()

    const { raceId } = Route.useParams()

    const race = useQuery(orpcClient.race.find.queryOptions({ input: { raceId: raceId! } })).data as RaceType

    const openRacePanel = async () => {
        navigate({ to: '/Demo/HRace/' + race.id })
    }

    useEffect(() => {
        if (race != undefined) {
            console.log(race.Type)
        }
    }, [race])

    if (race == undefined) {
        return <PageSkeleton />
    }
    return (
        <>
            <div className='bg-green-500 text-center p-3 font-bold grid grid-cols-3 justify-items-start text-xl'>
                <BackButton route={'/'} />
                <div className='my-auto text-center justify-self-stretch'>Demo Mode</div>
            </div>

            <div id='race' className='h-full w-full overflow-y-auto'>
                <div className='flex flex-wrap justify-center gap-4 w-full'>
                    <div className='flex flex-wrap px-4 divide-y divide-solid w-full justify-center'>
                        <div className='py-4 w-3/5'>
                            <p className='text-sm text-muted-foreground'>
                                {race.series?.name} &gt; Race {race.number}
                            </p>
                            <p className='text-2xl'>{race.Type} Race</p>
                            <p className='text-2xl'>{dayjs(race.Time).format('DD/MM/YYYY HH:mm')}</p>
                        </div>
                        <div className='py-4 w-4/5'>
                            <div className='flex flex-wrap justify-center'>
                                <Button className='mx-1' onClick={() => openRacePanel()} variant={'green'}>
                                    Race Mode
                                </Button>
                                <Button disabled className='mx-1'>
                                    Calculate
                                </Button>
                                <Button className='mx-1' disabled>
                                    Upload Entries
                                </Button>
                            </div>
                        </div>
                        <div className='py-4 w-full'>
                            {race.fleets.map((fleet, index) => {
                                return (
                                    <div key={'fleetResults' + index}>
                                        <FleetHandicapResultsTable showTime={true} editable={false} fleetId={fleet.id} advancedEdit={false} />
                                    </div>
                                )
                            })}
                        </div>
                    </div>
                </div>
            </div>
        </>
    )
}

export const Route = createFileRoute('/Demo/Race/$raceId')({
    component: Page
})
