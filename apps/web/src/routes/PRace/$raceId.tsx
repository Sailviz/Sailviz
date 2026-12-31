import { useEffect, useState } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { PageSkeleton } from '@components/layout/PageSkeleton'
import PursuitTable from '@components/layout/race/PursuitTable'
import RetireModal from '@components/layout/dashboard/RetireModal'
import BoatCard from '@components/layout/race/BoatCard'
import FlagModal from '@components/layout/dashboard/Flag Modal'
import { Button } from '@components/ui/button'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { orpcClient } from '@lib/orpc'
import BackButton from '@components/layout/backButton'
import * as Types from '@sailviz/types'
import RaceTimer from '@components/layout/race/raceTimer'
import useWebSocket from '@hooks/use-ws'
import { ws_server } from '@components/URL'
import { useRaceTracking } from '@hooks/use-race-tracking'
import { useAbandonRace } from '@hooks/use-abandon-race'
import { RaceAbandoned } from '@components/layout/race/RaceAbandoned'
import { TrackableWarning } from '@components/TrackableWarning'
import { RaceTrackingBar } from '@components/layout/race/RaceTrackingBar'
import { useTrackers } from '@hooks/use-trackers'
import { useRaceSaves } from '@hooks/use-race-saves'

enum raceStateType {
    running,
    sequenceHold,
    stopped,
    reset,
    calculate,
    retire
}

// these options are specific to each fleet
enum raceModeType {
    Lap,
    Finish,
    None
}

//pursuit races don't work with fleets, why would you?
//race organisation if based off of the first fleet, all boats from any fleets are used.

function Page() {
    const { raceId } = Route.useParams()

    const navigate = useNavigate()

    const { sendMessage } = useWebSocket(ws_server)
    const [flagStatus, setFlagStatus] = useState<FlagStatusType[]>([])
    const [nextFlagStatus, setNextFlagStatus] = useState<FlagStatusType[]>([])
    const [retireModal, setRetireModal] = useState(false)
    const [flagModal, setFlagModal] = useState(false)

    const [countdownFleet, setCountdownFleet] = useState<Types.FleetType | null>(null)

    var [seriesName, setSeriesName] = useState('')

    const queryClient = useQueryClient()

    const club = useQuery(orpcClient.organization.session.queryOptions()).data as Types.Org

    // Capture race query options for consistent queryKey usage in optimistic updates
    const raceQueryOptions = orpcClient.race.find.queryOptions({ input: { raceId: raceId }, results: true, boats: true })
    const raceSaves = useRaceSaves(raceQueryOptions.queryKey)
    const race = useQuery({ ...raceQueryOptions, ...raceSaves.refetchOptions }).data as Types.RaceType
    const series = useQuery(orpcClient.series.find.queryOptions({ input: { seriesId: race?.seriesId }, enabled: race != undefined })).data as Types.SeriesType

    const updateFleetMutation = useMutation(orpcClient.fleet.update.mutationOptions())
    const updateResultMutation = useMutation(orpcClient.result.update.mutationOptions())
    const updateRaceMutation = useMutation(orpcClient.race.update.mutationOptions())

    const findSeriesMutation = useMutation(orpcClient.series.find.mutationOptions())

    const createLapMutation = useMutation(orpcClient.lap.create.mutationOptions())

    const deleteLapMutation = useMutation(orpcClient.lap.delete.mutationOptions())

    const [startTime, setStartTime] = useState<number>(0)

    var [raceState, setRaceState] = useState<raceStateType>(raceStateType.reset)
    const [lastRaceState, setLastRaceState] = useState<raceStateType>(raceStateType.reset)

    var [lastAction, setLastAction] = useState<{ type: string; resultId: string }>({ type: '', resultId: '' })

    const [activeResult, setActiveResult] = useState<Types.ResultType>({} as Types.ResultType)

    const [tableView, setTableView] = useState(false)

    const [firstLoad, setFirstLoad] = useState(true)

    const [raceTime, setRaceTime] = useState<number>(0)

    const tracking = useRaceTracking(race, club)
    const abandonRace = useAbandonRace(raceId)
    const trackers = useTrackers(race)

    const startSequence = async () => {
        //start the clock
        // fetch('https://' + club.metadata!.clockIP + '/set?startTime=' + (localTime - club.metadata!.clockOffset).toString(), {
        //     signal: controller.signal,
        //     mode: 'no-cors'
        // }).catch(err => {
        //     console.log('clock not connected')
        //     console.log(err)
        // })

        const sequenceStartTime = new Date().getTime() / 1000 + 15 // add buffer to ensure timer starts correctly

        setStartTime(new Date().getTime() / 1000 + (race.series?.startSequence == '541go' ? 5 * 60 : 3 * 60) + 15) // add buffer to ensure timer starts correctly

        await updateRaceMutation.mutateAsync({ ...race, sequenceStartTime: sequenceStartTime })

        await Promise.all(
            race.fleets.map(async fleet => {
                let startDelay = fleet.fleetSettings.start * (race.series!.startSequence === '541go' ? 5 * 60 : 3 * 60)
                fleet.startTime = sequenceStartTime + startDelay
                console.log('Setting start time for fleet ' + fleet.id + ' to ' + fleet.startTime)
                await updateFleetMutation.mutateAsync(fleet)
            })
        )

        setFlagModal(true)
        //set flag status to false
        setFlagStatus([])
        setNextFlagStatus([])

        //modify racestate to running for all fleets
        setRaceState(raceStateType.running)

        let sound = document.getElementById('Beep') as HTMLAudioElement
        sound!.currentTime = 0
        sound!.play()
        // a reload for new entries may have brought back the race from before the start
        queryClient.invalidateQueries({ queryKey: raceQueryOptions.queryKey })
    }

    const handleFlagChange = (current: FlagStatusType[], next: FlagStatusType[]) => {
        setFlagStatus(current)
        setNextFlagStatus(next)
    }

    const handleSequenceEnd = () => {
        setRaceState(raceStateType.running)
        setFlagModal(false)
    }

    const handleHoot = (time: number) => {
        //sound horn
        sendMessage(JSON.stringify({ type: 'hootRequest', orgId: club.id, duration: time }))

        let sound = document.getElementById('Beep') as HTMLAudioElement
        sound!.currentTime = 0
        sound!.play()
    }

    const handleWarning = () => {
        console.log('Warning')

        let sound = document.getElementById('Countdown') as HTMLAudioElement
        sound!.currentTime = 0
        sound!.play()
    }

    const handleFleetCountdownStart = (fleetId: string) => {
        let index = race.fleets.findIndex(fleet => fleet.id == fleetId)
        if (index == -1) {
            console.error('Fleet not found with id: ' + fleetId)
            return
        }
        setCountdownFleet(race.fleets[index])
    }

    const handleFleetStart = async (fleetId: string) => {
        const time = new Date().getTime() / 1000
        let index = race.fleets.findIndex(fleet => fleet.id == fleetId)
        if (index == -1) {
            console.error('Fleet not found with id: ' + fleetId)
            return
        }
        race.fleets[index].startTime = time
        console.log('Setting start time for fleet ' + race.fleets[index].id + ' to ' + race.fleets[index].startTime)
        await updateFleetMutation.mutateAsync(race.fleets[index])
    }

    const stopRace = async () => {
        setRaceState(raceStateType.stopped)
    }

    const resetRace = async () => {
        // reset clock
        //Update database
        race.fleets.forEach(fleet => {
            fleet.startTime = 0
            updateFleetMutation.mutateAsync(fleet)
        })

        setRaceState(raceStateType.reset)
    }

    const retireBoat = async (resultCode: string) => {
        // a copy: changing the loaded race itself would hide the change from React Query
        let tempdata = { ...activeResult }
        tempdata.resultCode = resultCode
        tempdata.PursuitPosition = race.fleets[0]!.results!.length //move to end of pursuit order

        setLastAction({ type: 'retire', resultId: tempdata.id })

        setRetireModal(false)
        let optimisticData: Types.RaceType = window.structuredClone(race)
        //update optimistic data with new lap
        optimisticData.fleets.forEach((fleet: Types.FleetType) => {
            fleet.results!.forEach(res => {
                if (res.id == tempdata.id) {
                    res.resultCode = resultCode
                    res.PursuitPosition = race.fleets[0]!.results!.length //move to end of pursuit order
                }
            })
        })
        await raceSaves.begin()
        // Optimistic update via TanStack Query
        const previousRace = queryClient.getQueryData<Types.RaceType>(raceQueryOptions.queryKey)
        queryClient.setQueryData(raceQueryOptions.queryKey, optimisticData)
        try {
            await updateResultMutation.mutateAsync(tempdata)
        } catch (err) {
            if (previousRace) queryClient.setQueryData(raceQueryOptions.queryKey, previousRace)
            throw err
        } finally {
            raceSaves.end()
        }

        let sound = document.getElementById('Beep') as HTMLAudioElement
        sound!.currentTime = 0
        sound!.play()
        if (lastRaceState == raceStateType.calculate) {
            //if we were in calculate mode before retiring, we need to re adjust the pursuit positions
            // shift everyone up to close the gap
            optimisticData.fleets[0]!.results!.filter(res => res.resultCode == '')
                .sort((a, b) => a.PursuitPosition - b.PursuitPosition)
                .forEach(async (res, index) => {
                    res.PursuitPosition = index + 1
                    await updateResultMutation.mutateAsync(res)
                })

            // force mutate to reload data
            // Refresh race data after positional updates
            queryClient.invalidateQueries({ queryKey: raceQueryOptions.queryKey })
        }
        setRaceState(lastRaceState)
    }

    const moveUp = async (id: string) => {
        //move selected boat up and boat above it down
        let toMoveUp = race.fleets.flatMap(fleet => fleet.results!).find(result => result.id === id)
        let toMoveDown = race.fleets.flatMap(fleet => fleet.results!).find(result => result.PursuitPosition == toMoveUp!.PursuitPosition - 1)
        if (toMoveDown == undefined) {
            console.error('no boat to move down')
            return
        }
        if (toMoveUp == undefined) {
            console.error('no boat to move up')
            return
        }

        toMoveUp.PursuitPosition = toMoveUp.PursuitPosition - 1
        toMoveDown.PursuitPosition = toMoveDown.PursuitPosition + 1

        //wait for both to be updated
        await Promise.all([updateResultMutation.mutateAsync(toMoveUp), updateResultMutation.mutateAsync(toMoveDown)])

        queryClient.invalidateQueries({
            queryKey: orpcClient.fleet.find.key({ type: 'query' })
        })
    }

    const moveDown = async (id: string) => {
        //move selected boat up and boat above it down
        let toMoveDown = race.fleets.flatMap(fleet => fleet.results!).find(result => result.id === id)
        let toMoveUp: Types.ResultType | undefined = race.fleets.flatMap(fleet => fleet.results!).find(result => result.PursuitPosition == toMoveDown!.PursuitPosition + 1)
        if (toMoveDown == undefined) {
            console.error('no boat to move down')
            return
        }
        if (toMoveUp == undefined) {
            console.error('no boat to move up')
            return
        }

        toMoveUp.PursuitPosition = toMoveUp.PursuitPosition - 1
        toMoveDown.PursuitPosition = toMoveDown.PursuitPosition + 1

        //wait for both to be updated
        await Promise.all([updateResultMutation.mutateAsync(toMoveUp), updateResultMutation.mutateAsync(toMoveDown)])

        queryClient.invalidateQueries({
            queryKey: orpcClient.fleet.find.key({ type: 'query' })
        })
    }

    const dynamicSort = async (data: Types.RaceType) => {
        // there is just one fleet so grab the first one
        let start = race.fleets[0]!.startTime
        const results = [...data.fleets[0]!.results!]
        results.sort((a: Types.ResultType, b: Types.ResultType) => {
            //if done one lap, predicted time of last lap plus the difference between the time of the last lap minus the race start time and the boat's start time.
            //if done more than one lap, predicted time of last lap plus the difference between the time of the last lap and the second to last lap.
            //if no lap done, predicted is the boat's start time.
            let aPredicted = 0
            let bPredicted = 0
            if (a.laps.length > 0) {
                aPredicted = a.laps[a.laps.length - 1]!.time + a.laps[a.laps.length - 1]!.time - (a.laps[a.laps.length - 2]?.time || start + a.boat.pursuitStartTime)
            } else {
                aPredicted = a.boat.pursuitStartTime
            }
            if (b.laps.length > 0) {
                bPredicted = b.laps[b.laps.length - 1]!.time + b.laps[b.laps.length - 1]!.time - (b.laps[b.laps.length - 2]?.time || start + b.boat.pursuitStartTime)
            } else {
                bPredicted = b.boat.pursuitStartTime
            }

            //force resultcodes to the end
            if (a.resultCode != '') {
                aPredicted = Number.MAX_SAFE_INTEGER
            }
            if (b.resultCode != '') {
                bPredicted = Number.MAX_SAFE_INTEGER
            }
            //force finished one off end
            if (a.finishTime != 0) {
                aPredicted = Number.MAX_SAFE_INTEGER - 1
            }
            if (b.finishTime != 0) {
                bPredicted = Number.MAX_SAFE_INTEGER - 1
            }
            return aPredicted - bPredicted
        })

        results.forEach((res, index) => {
            const element = document.getElementById(res.id)
            //loop until we find an element that exists

            if (element) {
                element.style.order = index.toString()
            }
        })
    }

    const lapBoat = async (resultId: string) => {
        let time = Math.floor(new Date().getTime() / 1000)
        //load back race data
        let optimisticData: Types.RaceType = window.structuredClone(race)
        //update optimistic data with new lap
        optimisticData.fleets.forEach((fleet: Types.FleetType) => {
            fleet.results!.forEach(res => {
                if (res.id == resultId) {
                    res.laps.push({ resultId: resultId, time: time, id: '' })
                }
            })
        })

        await raceSaves.begin()
        // Optimistic update via TanStack Query
        const previousRace = queryClient.getQueryData<Types.RaceType>(raceQueryOptions.queryKey)
        queryClient.setQueryData(raceQueryOptions.queryKey, optimisticData)
        try {
            await createLapMutation.mutateAsync({ resultId: resultId, time: time })
        } catch (err) {
            if (previousRace) queryClient.setQueryData(raceQueryOptions.queryKey, previousRace)
            throw err
        } finally {
            raceSaves.end()
        }

        let sound = document.getElementById('Beep') as HTMLAudioElement
        sound!.currentTime = 0
        sound!.play()

        setLastAction({ type: 'lap', resultId: resultId })
    }

    const endRace = async () => {
        setRaceState(raceStateType.calculate)
        console.log('ending race')
        //sound horn

        let sound = document.getElementById('Beep') as HTMLAudioElement
        sound!.currentTime = 0
        sound!.play()

        //set provisional positions

        race.fleets[0]!.results!.sort((a: Types.ResultType, b: Types.ResultType) => {
            // push retired to the bottom
            if (a.resultCode != '') {
                return 1
            }
            if (b.resultCode != '') {
                return -1
            }
            //sort by nubmer of laps then last lap time
            if (a.laps.length != b.laps.length) {
                return b.laps.length - a.laps.length
            } else {
                const aLastLapTime = a.laps.length > 0 ? a.laps.slice(-1)[0]!.time : Infinity
                const bLastLapTime = b.laps.length > 0 ? b.laps.slice(-1)[0]!.time : Infinity

                return aLastLapTime - bLastLapTime
            }
        })

        console.log(race.fleets[0]!.results)

        race.fleets[0]!.results!.forEach(async (res, index) => {
            if (res.resultCode != '') {
                console.log(res)
                res.PursuitPosition = race.fleets[0]!.results!.length
            } else {
                res.PursuitPosition = index + 1
            }
            console.log(res.SailNumber + ' ' + res.PursuitPosition)
            await updateResultMutation.mutateAsync(res)
        })

        await queryClient.invalidateQueries({ queryKey: orpcClient.fleet.find.key({ type: 'query' }) })

        setTableView(true)
    }

    const submitResults = async () => {
        await tracking.stop()
        navigate({ to: '/dashboard/Race/' + race.id })
    }

    const showRetireModal = (resultId: string) => {
        setRetireModal(true)
        let result: Types.ResultType | undefined
        race.fleets.some(fleet => {
            result = fleet.results!.find(result => result.id === resultId)
            return result !== undefined
        })
        if (result == undefined) {
            console.error('Could not find result with id: ' + resultId)
            return
        }
        setActiveResult(result)
    }

    const undo = async () => {
        if (lastAction.type == '') {
            //no action has been done yet
            return
        }
        if (!confirm('are you sure you want to undo your last ' + lastAction.type + '?')) {
            return
        }

        let actionResult = race.fleets.flatMap(fleet => fleet.results!).find(result => result.id === lastAction.resultId)
        if (actionResult == undefined) {
            console.error('Could not find result with id: ' + lastAction.resultId)
            return
        }
        //revert to last result
        if (lastAction.type == 'lap') {
            let lapId = actionResult.laps.slice(-1)[0]?.id
            if (lapId == undefined) {
                console.error('no lap to delete')
                return
            }
            await deleteLapMutation.mutateAsync({ lapId: lapId })
        } else if (lastAction.type == 'retire') {
            actionResult.resultCode = ''
            await updateResultMutation.mutateAsync(actionResult)
        }

        queryClient.invalidateQueries({ queryKey: raceQueryOptions.queryKey })
    }

    const [hasWarned, setHasWarned] = useState(false)
    useEffect(() => {
        if (raceTime > series?.settings.pursuitLength * 60 - 5 && raceState == raceStateType.running && !hasWarned) {
            handleWarning()
            setHasWarned(true)
        }
        if (raceTime > series?.settings.pursuitLength * 60 && raceState == raceStateType.running) {
            endRace()
        }
    }, [raceTime])

    useEffect(() => {
        const loadRace = async () => {
            //check state of race and set ui accordingly
            console.log(race)
            if (race.fleets[0]!.startTime == 0) {
                setRaceState(raceStateType.reset)
            } else if (race.fleets[0]!.startTime + series.settings.pursuitLength * 60 < Math.floor(new Date().getTime() / 1000)) {
                setRaceState(raceStateType.calculate)
                setTableView(true)
            } else {
                // Start sets the clock, so a page opened during the race has to set it again.
                // At 0 the race would look over, and be ended.
                setStartTime(race.fleets[0]!.startTime)
                setRaceState(raceStateType.running)
            }

            if (seriesName == '') {
                setSeriesName(
                    await findSeriesMutation.mutateAsync({ seriesId: race.seriesId }).then(res => {
                        return res.name
                    })
                )
            }
        }
        if (race != undefined && firstLoad && series != undefined) {
            loadRace()
            setFirstLoad(false)
        }
        // also after each lap, so that a card moves at once, and back if the lap isn't saved
        if (race != undefined && series != undefined) dynamicSort(race)
    }, [race, series])

    const [time, setTime] = useState('')

    useEffect(() => {
        const interval = setInterval(() => setTime(new Date().toTimeString().split(' ')[0]!), 1000)
        return () => {
            clearInterval(interval)
        }
    }, [])

    if (race == undefined || club == undefined || race.series == undefined) {
        return <PageSkeleton />
    }

    if (race.abandoned) return <RaceAbandoned raceId={raceId} />

    return (
        <div className='flex flex-col h-full overflow-hidden'>
            <nav className='py-2.5 border-b-2 flex h-16'>
                <div className='container flex flex-wrap justify-start items-start'>
                    <div className='px-3'>
                        <BackButton route={'/dashboard/Race/' + raceId} />
                    </div>
                    <div className=' text-4xl font-bold px-1 cursor-pointer'>SailViz </div>
                </div>
                <RaceTrackingBar raceId={raceId} tracking={trackers} />
            </nav>
            <TrackableWarning />
            <main className='flex items-stretch w-full h-full'>
                <RetireModal isOpen={retireModal} onSubmit={retireBoat} result={activeResult} onClose={() => setRetireModal(false)} />

                <FlagModal
                    isOpen={flagModal}
                    countdownFleet={countdownFleet}
                    currentFlagStatus={flagStatus}
                    nextFlagStatus={nextFlagStatus}
                    onClose={() => setFlagModal(false)}
                    fleetTime={raceTime}
                />

                <audio id='Beep' src='/Beep-6.mp3'></audio>
                <audio id='Countdown' src='/Countdown.mp3'></audio>
                <div className='w-full flex flex-col items-center justify-start panel-height overflow-auto'>
                    <div className='flex w-full flex-row justify-around'>
                        <div className='w-1/4 p-2 m-2 border-4 rounded-lg  text-lg font-medium'>
                            Event: {seriesName} - {race.number}
                        </div>
                        {race.fleets.length < 1 ? (
                            <p>Waiting for boats to be added to fleets</p>
                        ) : (
                            <div className='w-1/4 p-2 m-2 border-4 rounded-lg text-lg font-medium'>
                                Race Time:{' '}
                                <RaceTimer
                                    startTime={startTime}
                                    onFlagChange={handleFlagChange}
                                    onHoot={handleHoot}
                                    race={race}
                                    onSequenceEnd={handleSequenceEnd}
                                    onWarning={handleWarning}
                                    onFleetStart={handleFleetStart}
                                    raceState={raceState}
                                    onTimeUpdate={(time: number) => setRaceTime(time)}
                                    onFleetCountdownStart={handleFleetCountdownStart}
                                />
                            </div>
                        )}
                        <div className='w-1/4 p-2 m-2 border-4 rounded-lg text-lg font-medium'>Actual Time: {time}</div>
                        <div className='p-2 w-1/4'>
                            {(() => {
                                switch (raceState) {
                                    case raceStateType.reset:
                                        return (
                                            <p
                                                onClick={() => tracking.start(startSequence)}
                                                className='cursor-pointer text-white bg-green-600 font-medium rounded-lg text-xl px-5 py-2.5 text-center'
                                            >
                                                {tracking.waiting ? 'Waiting for Trackable' : 'Start'}
                                            </p>
                                        )
                                    case raceStateType.stopped:
                                        return (
                                            <div className='flex gap-2'>
                                                <p
                                                    onClick={resetRace}
                                                    className='cursor-pointer text-white bg-blue-600 font-medium rounded-lg text-xl px-5 py-2.5 text-center'
                                                >
                                                    Reset
                                                </p>
                                                <p
                                                    onClick={abandonRace}
                                                    className='cursor-pointer text-white bg-red-600 font-medium rounded-lg text-xl px-5 py-2.5 text-center'
                                                >
                                                    Abandon
                                                </p>
                                            </div>
                                        )
                                    case raceStateType.calculate:
                                        return (
                                            <p
                                                onClick={submitResults}
                                                className='cursor-pointer text-white bg-blue-600 font-medium rounded-lg text-xl px-5 py-2.5 text-center'
                                            >
                                                Submit Results
                                            </p>
                                        )
                                    case raceStateType.retire:
                                        return (
                                            <p className='text-white bg-yellow-400 font-medium rounded-lg text-xl px-5 py-2.5 text-center'>
                                                Retiring Boat - Select Boat to Retire
                                            </p>
                                        )
                                    default: //countdown and starting and allStarted
                                        return (
                                            <p
                                                onClick={_ => {
                                                    confirm('are you sure you want to stop the race?') ? stopRace() : null
                                                }}
                                                className='cursor-pointer text-white bg-red-600 font-medium rounded-lg text-xl px-5 py-2.5 text-center'
                                            >
                                                Stop
                                            </p>
                                        )
                                }
                            })()}
                        </div>
                    </div>
                    <div className='flex w-full shrink flex-row justify-left'>
                        <div className='w-1/5 p-2'>
                            <Button onClick={() => undo()} size='big' variant={'warning'}>
                                Undo Last Action
                            </Button>
                        </div>
                        <div className='w-1/5 p-2' id='RetireModeButton'>
                            {raceState == raceStateType.retire ? (
                                <Button onClick={() => setRaceState(lastRaceState)} size='big' variant={'blue'}>
                                    Cancel Retirement
                                </Button>
                            ) : (
                                <Button
                                    onClick={() => {
                                        setLastRaceState(raceState)
                                        setRaceState(raceStateType.retire)
                                    }}
                                    size='big'
                                    variant={'blue'}
                                >
                                    Retire a Boat
                                </Button>
                            )}
                        </div>
                    </div>
                    {tableView ? (
                        <PursuitTable fleetId={race.fleets[0]!.id} raceState={raceState} moveUp={moveUp} moveDown={moveDown} showRetireModal={showRetireModal} />
                    ) : (
                        <div className='overflow-auto'>
                            <div className='flex flex-row justify-around flex-wrap' id='EntrantCards'>
                                {race.fleets
                                    .flatMap(fleets => fleets.results!)
                                    .map((result: Types.ResultType) => {
                                        return (
                                            <BoatCard
                                                key={result.id}
                                                result={result}
                                                fleet={race.fleets.find(fleet => fleet.id == result.fleetId)!}
                                                pursuit={true}
                                                mode={raceModeType.Lap} // always lap mode for pursuit
                                                raceState={raceState}
                                                lapBoat={lapBoat}
                                                finishBoat={() => null}
                                                showRetireModal={showRetireModal}
                                                tracker={trackers.trackers.get(result.id)}
                                            />
                                        )
                                    })}
                            </div>
                        </div>
                    )}
                </div>
            </main>
            {/* last, so it opens on top of the flag window */}
            {tracking.dialog}
        </div>
    )
}

export const Route = createFileRoute('/PRace/$raceId')({
    component: Page
})
