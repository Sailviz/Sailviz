import React, { useEffect } from 'react'
import dayjs from 'dayjs'
import FleetHandicapResultsTable from '@components/tables/FleetHandicapResultsTable'
import FleetPursuitResultsTable from '@components/tables/FleetPursuitResultsTable'
import { AVAILABLE_PERMISSIONS, userHasPermission } from '@components/helpers/users'
import { Input } from '@components/ui/input'
import { Button } from '@components/ui/button'
import { createFileRoute, Link, useLoaderData } from '@tanstack/react-router'
import { EntryFileUpload } from '@components/EntryFileUpload'
import { PageSkeleton } from '@components/layout/PageSkeleton'
import CreateResultModal from '@components/layout/dashboard/CreateResultModal'
import { calculateResults } from '@components/helpers/race'
import { SmoothSpinner } from '@components/icons/smooth-spinner'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { orpcClient } from '@lib/orpc'
import type { RaceType } from '@sailviz/types'
import type { Session } from '@sailviz/auth/client'
import { RaceEventBanner } from '@components/RaceEventBanner'
import { RaceReplayButton } from '@components/layout/RaceReplayButton'
import { TrackerLapTimesButton } from '@components/layout/TrackerLapTimes'
import { FetchTracksButton } from '@components/layout/FetchTracksButton'
import CourseEntry from '@components/layout/CourseEntry'
import PageContainer from '@components/layout/page-container'

function Page() {
    const { raceId } = Route.useParams()
    const session: Session = useLoaderData({ from: `__root__` })

    const race = useQuery(orpcClient.race.find.queryOptions({ input: { raceId: raceId! } })).data as RaceType
    const { data: boats } = useQuery(orpcClient.boat.org.session.queryOptions())

    const getRace = useMutation(orpcClient.race.find.mutationOptions())
    const getTodayRace = useMutation(orpcClient.race.today.mutationOptions())

    const updateRace = useMutation(orpcClient.race.update.mutationOptions())
    const queryClient = useQueryClient()

    const updateResultMutation = useMutation(orpcClient.result.update.mutationOptions())
    const fetchExport = useMutation(orpcClient.fleet.exportResults.mutationOptions())

    const [calculateEnabled, setCalculateEnabled] = React.useState(false)
    const [calculatingResults, setCalculatingResults] = React.useState(false)

    //Capitalise the first letter of each word, and maintain cursor pos.
    const saveRaceSettings = async (e: any) => {
        let newRaceData: RaceType = race
        const sentence = e.target.value.split(' ')
        const cursorPos = e.target.selectionStart
        const capitalizedWords = sentence.map((word: string) => word.charAt(0).toUpperCase() + word.slice(1))
        const calitalisedSentence = capitalizedWords.join(' ')

        newRaceData.Duties[e.target.id] = calitalisedSentence
        await updateRace.mutateAsync({
            id: race.id,
            Duties: newRaceData.Duties,
            Time: race.Time,
            Type: race.Type,
            number: race.number
        })
        queryClient.invalidateQueries({
            queryKey: orpcClient.race.find.key({ type: 'query' })
        })

        let inputElement = document.getElementById(e.target.id) as HTMLInputElement
        inputElement.value = calitalisedSentence
        inputElement.selectionStart = cursorPos
    }

    const copyFromPrevious = async () => {
        let today = await getTodayRace.mutateAsync({ orgId: session.session.activeOrganizationId! })
        if (today == undefined) {
            alert('unable to get previous data')
            return
        }
        //sort by time, oldest first
        today.sort((a, b) => dayjs(a.Time).unix() - dayjs(b.Time).unix())
        console.log(today)
        //get index of current race
        let index = today.findIndex(tod => {
            return tod.id == race.id
        })
        console.log(index)
        // select race before current
        let previousRace = today[index - 1]
        if (previousRace == undefined) {
            alert('No previous race found')
            return
        }
        let previousRaceData = (await getRace.mutateAsync({ raceId: previousRace.id })) as RaceType
        //copy duties
        let newDuties = previousRaceData.Duties
        //update DB
        console.log(newDuties)
        await updateRace.mutateAsync({
            id: race.id,
            Duties: newDuties,
            Time: race.Time,
            Type: race.Type,
            number: race.number
        })
        // mutateRace()
        queryClient.invalidateQueries({
            queryKey: orpcClient.race.find.key({ type: 'query' })
        })
    }

    const downloadResults = async () => {
        race.fleets.forEach(async (fleet: any) => {
            const file = await fetchExport.mutateAsync({ fleetId: fleet.id })

            const url = window.URL.createObjectURL(file)

            const a = document.createElement('a')
            a.href = url
            a.download = file.name
            document.body.appendChild(a)
            a.click()
            a.remove()

            window.URL.revokeObjectURL(url)
        })
    }

    const calculate = async () => {
        setCalculatingResults(true)
        const racedata = await getRace.mutateAsync({ raceId: race.id })
        await calculateResults(racedata, updateResultMutation)
        for (const fleet of race.fleets) {
            await queryClient.invalidateQueries({
                queryKey: orpcClient.fleet.find.key({ type: 'query', input: { fleetId: fleet!.id } })
            })
        }
        setCalculateEnabled(false)
        setCalculatingResults(false)
    }

    useEffect(() => {
        if (race == undefined) return
        //if any of the results have an  incorrect corrected time, then we need to tell user to recalculate
        race.fleets.forEach((fleet: any) => {
            const maxLaps = Math.max.apply(
                null,
                fleet.results.map(function (o: ResultDataType) {
                    return o.laps?.length || 0
                })
            )
            fleet.results.forEach((result: any) => {
                if (result.finishTime != 0) {
                    //calculate what the corrected time should be
                    let seconds = result.finishTime - fleet.startTime
                    let correctedTime = (seconds * 1000 * (maxLaps / result.numberLaps)) / result.boat?.py
                    correctedTime = Math.round(correctedTime * 10) / 10
                    if (result.CorrectedTime != correctedTime) {
                        setCalculateEnabled(true)
                        return
                    }
                }
            })
        })
    }, [race])

    if (session == undefined || race == undefined || boats == undefined) {
        return <PageSkeleton />
    }
    return (
        <PageContainer scrollable={false}>
            <RaceEventBanner race={race} />
            <div className='flex flex-wrap justify-center gap-4 w-full'>
                <div className='flex flex-wrap px-4 divide-y divide-solid w-full justify-center'>
                    <div className='py-4 md:w-3/5 w-full'>
                        <p className='text-2xl'>{race.Type} Race</p>
                        <p className='text-2xl'>{dayjs(race.Time).format('DD/MM/YYYY HH:mm')}</p>
                        {race.abandoned && <p className='text-xl text-destructive'>Abandoned: doesn't count towards the series</p>}
                    </div>
                    <div className='py-4 md:w-3/5 w-full hidden  md:block justify-center'>
                        <p className='text-xl font-medium text-center'>Duty Team</p>
                        <div className='flex flex-wrap justify-stretch md:flex-row flex-col'>
                            {Object.entries(race.Duties).map(([displayName, name], index) => {
                                return (
                                    <div key={'duty' + index} className='flex-col w-1/3 pr-4'>
                                        <div className='flex items-center py-4'>
                                            <label htmlFor={displayName} className='block mb-2 font-medium text-gray-900 dark:text-white w-1/2'>
                                                {displayName}
                                            </label>
                                            <Input
                                                type='text'
                                                id={displayName}
                                                defaultValue={name as unknown as string} //seems to be a bug, so explicitly cast
                                                onBlur={saveRaceSettings}
                                            />
                                        </div>
                                    </div>
                                )
                            })}
                            <div className='w-1/4 mr-4 pb-4 pt-6'>
                                <Button color='warning' onClick={copyFromPrevious}>
                                    Copy From Previous Race
                                </Button>
                            </div>
                        </div>
                    </div>
                    <div className='py-4 w-4/5'>
                        <div className='flex flex-wrap justify-center'>
                            {!race.abandoned && (
                                <Link to={race.Type == 'Handicap' ? `/HRace/${race.id}` : `/PRace/${race.id}`}>
                                    <Button variant={'green'}>Race Mode</Button>
                                </Link>
                            )}
                            <CreateResultModal race={race} boats={boats} />
                            {race.Type == 'Handicap' ? (
                                <Button onClick={calculate} className='mx-1 w-24' variant={calculateEnabled ? 'green' : 'default'} disabled={!calculateEnabled}>
                                    {calculatingResults ? <SmoothSpinner /> : 'Calculate'}
                                </Button>
                            ) : (
                                <></>
                            )}

                            <Link to={`/dashboard/PrintPaperResults/${race.id}`}>
                                <Button>Print Race Sheet</Button>
                            </Link>
                            {userHasPermission(session.user, AVAILABLE_PERMISSIONS.UploadEntires) ? <EntryFileUpload raceId={race.id} /> : <></>}
                            {userHasPermission(session.user, AVAILABLE_PERMISSIONS.DownloadResults) ? <Button onClick={downloadResults}>Download Results</Button> : <></>}
                        </div>
                    </div>
                    <div className='py-4 w-4/5'>
                        <div className='flex flex-wrap justify-center'>
                            <RaceReplayButton race={race} />
                            <TrackerLapTimesButton race={race} />
                            <FetchTracksButton race={race} />
                        </div>
                    </div>
                    <div className='py-4 w-full hidden md:block'>
                        <CourseEntry raceId={race.id} />
                    </div>
                    <div className='py-4 w-full'>
                        {race!.fleets.map((fleet: any, index: number) => {
                            return (
                                <div key={'fleetResults' + index}>
                                    {race.Type == 'Handicap' ? (
                                        <FleetHandicapResultsTable
                                            showTime={true}
                                            editable={userHasPermission(session!.user, AVAILABLE_PERMISSIONS.editResults)}
                                            fleetId={fleet.id}
                                            advancedEdit={userHasPermission(session!.user, AVAILABLE_PERMISSIONS.advancedResultEdit)}
                                        />
                                    ) : (
                                        <FleetPursuitResultsTable
                                            editable={userHasPermission(session!.user, AVAILABLE_PERMISSIONS.editResults)}
                                            advancedEdit={userHasPermission(session!.user, AVAILABLE_PERMISSIONS.advancedResultEdit)}
                                            fleetId={fleet.id}
                                        />
                                    )}
                                </div>
                            )
                        })}
                    </div>
                </div>
            </div>
        </PageContainer>
    )
}

export const Route = createFileRoute('/Dashboard/Race/$raceId')({
    component: Page
})
