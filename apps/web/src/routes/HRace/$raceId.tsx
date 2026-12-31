import { useEffect, useState } from 'react'
import { useNavigate, createFileRoute, useLoaderData } from '@tanstack/react-router'
import { calculateResults } from '@components/helpers/race'
import RetireModal from '@components/layout/dashboard/RetireModal'
import BoatCard from '@components/layout/race/BoatCard'
import { PageSkeleton } from '@components/layout/PageSkeleton'
import FlagModal from '@components/layout/dashboard/Flag Modal'
import { Button } from '@components/ui/button'
import RaceTimer from '@components/layout/race/raceTimer'
import FleetSelectDialog from '@components/layout/dashboard/FleetSelectModal'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { orpcClient } from '@lib/orpc'
import BackButton from '@components/layout/backButton'
import * as Types from '@sailviz/types'
import type { Session } from '@sailviz/auth/client'
import useWebSocket from '@hooks/use-ws'
import { ws_server } from '@components/URL'
import { useRaceTracking } from '@hooks/use-race-tracking'
import { useAbandonRace } from '@hooks/use-abandon-race'
import { RaceAbandoned } from '@components/layout/race/RaceAbandoned'
import { TrackableWarning } from '@components/TrackableWarning'
import { RaceTrackingBar } from '@components/layout/race/RaceTrackingBar'
import { useTrackers } from '@hooks/use-trackers'
import { useRaceSaves } from '@hooks/use-race-saves'
import RecallDialog, { RecallType } from '@components/layout/dashboard/RecallModal'
import { FlagIcon } from 'lucide-react'

// these options are the same across all fleets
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

function Page() {
    const { raceId } = Route.useParams()

    const navigate = useNavigate()
    const { sendMessage } = useWebSocket(ws_server)

    const session: Session = useLoaderData({ from: `__root__` })

    const queryClient = useQueryClient()

    const club = useQuery(orpcClient.organization.session.queryOptions()).data as Types.Org

    // Capture query options so we can reuse the exact queryKey for optimistic updates
    const raceQueryOptions = orpcClient.race.find.queryOptions({ input: { raceId: raceId }, results: true, boats: true })
    const raceSaves = useRaceSaves(raceQueryOptions.queryKey)
    const race = useQuery({ ...raceQueryOptions, ...raceSaves.refetchOptions }).data as Types.RaceType

    const updateFleetMutation = useMutation(orpcClient.fleet.update.mutationOptions())
    const updateResultMutation = useMutation(orpcClient.result.update.mutationOptions())
    const finishResultMutation = useMutation(orpcClient.result.finish.mutationOptions())
    const updateRaceMutation = useMutation(orpcClient.race.update.mutationOptions())

    const createLapMutation = useMutation(orpcClient.lap.create.mutationOptions())

    const deleteLapMutation = useMutation(orpcClient.lap.delete.mutationOptions())

    const [retireModal, setRetireModal] = useState(false)
    const [fleetSelectModal, setFleetSelectModal] = useState(false)
    const [recallModal, setRecallModal] = useState(false)
    const [selectMode, setSelectMode] = useState<raceModeType>(raceModeType.None)
    const [flagModal, setFlagModal] = useState(false)
    const [flagStatus, setFlagStatus] = useState<FlagStatusType[]>([])
    const [nextFlagStatus, setNextFlagStatus] = useState<FlagStatusType[]>([])
    const [countdownFleet, setCountdownFleet] = useState<Types.FleetType | null>(null)

    const [recallFleetId, setRecallFleetId] = useState<string>('')

    var [lastAction, setLastAction] = useState<{ type: string; resultId: string }>({ type: '', resultId: '' })

    const [startTime, setStartTime] = useState<number>(0)
    const [raceState, setRaceState] = useState<raceStateType>(raceStateType.reset)
    const [lastRaceState, setLastRaceState] = useState<raceStateType>(raceStateType.reset)
    const [raceMode, setRaceMode] = useState<raceModeType[]>([])
    const [activeResult, setActiveResult] = useState<Types.ResultType>({
        id: '',
        Helm: '',
        Crew: '',
        boat: {
            id: '',
            name: '',
            crew: 0,
            py: 0,
            clubId: '',
            pursuitStartTime: 0
        },
        SailNumber: '',
        finishTime: 0,
        CorrectedTime: 0,
        numberLaps: 0,
        laps: [
            {
                time: 0,
                id: '',
                resultId: ''
            }
        ],
        PursuitPosition: 0,
        HandicapPosition: 0,
        resultCode: '',
        fleetId: '',
        trackableParticipantId: null,
        activityId: null
    })

    const [fleetTime, setFleetTime] = useState<number>(0)

    const tracking = useRaceTracking(race, club)
    const abandonRace = useAbandonRace(raceId)
    const trackers = useTrackers(race)

    const startSequence = async () => {
        //start the timer
        // fetch('https://' + club.metadata!.clockIP + '/set?startTime=' + (lastStartTime - club.metadata!.clockOffset).toString(), {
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

        //0 time hoot to check horn is connected
        sendMessage(JSON.stringify({ type: 'hootRequest', orgId: club.id, duration: 0 }))

        let sound = document.getElementById('Beep') as HTMLAudioElement
        sound!.currentTime = 0
        sound!.play()
        queryClient.invalidateQueries({ queryKey: raceQueryOptions.queryKey })
    }

    const handleFlagChange = (current: FlagStatusType[], next: FlagStatusType[]) => {
        setFlagStatus(current)
        setNextFlagStatus(next)
    }

    const handleHoot = (time: number) => {
        //sound horn
        console.log(`Hoot for ${time} milliseconds`)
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

    const handleSequenceEnd = () => {
        setFlagModal(false)
        setRaceState(raceStateType.running)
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
        //set fleet running
        setRaceMode([...raceMode.slice(0, index), raceModeType.Lap, ...raceMode.slice(index + 1)])

        setRecallModal(true)
        setRecallFleetId(fleetId)
    }

    const handleRecall = async (recall: RecallType) => {
        console.log('Recall type: ' + recall)
        if (recall == RecallType.None) {
            //do nothing
            setRecallModal(false)
        } else if (recall == RecallType.Individual) {
            // just a single hoot:
            sendMessage(JSON.stringify({ type: 'hootRequest', orgId: club.id, duration: 500 }))
            setRecallModal(false)
        } else if (recall == RecallType.General) {
            sendMessage(JSON.stringify({ type: 'hootRequest', orgId: club.id, duration: 500 }))
            setTimeout(() => {
                sendMessage(JSON.stringify({ type: 'hootRequest', orgId: club.id, duration: 500 }))
            }, 1000)
            console.log(race)
            if (race.series?.settings.maintainSequence) {
                console.log('maintaining sequence, rerunning fleet')
                // the fleet keeps its place in the start sequence
                let index = race.fleets.findIndex(fleet => fleet.id == recallFleetId)
                if (index == -1) {
                    console.error('Fleet not found with id: ' + recallFleetId)
                    return
                }
                race.fleets[index].recalls += 1
                race.fleets[index].startTime = 0

                await updateFleetMutation.mutateAsync(race.fleets[index])

                // filter the fleets that haven't started yet
                let fleetsToUpdate = race.fleets.filter(fleet => fleet.startTime > new Date().getTime() / 1000)
                // update the start time for fleets not yet started
                fleetsToUpdate = fleetsToUpdate.map(fleet => {
                    fleet.startTime = 0
                    return fleet
                })
                console.log(race.fleets)
                await Promise.all(fleetsToUpdate.map(fleet => updateFleetMutation.mutateAsync(fleet)))
                await queryClient.invalidateQueries({ queryKey: raceQueryOptions.queryKey })
                setRaceState(raceStateType.sequenceHold)
                setFlagModal(false)
            } else {
                // the fleet is pushed to the back of the start sequence
                // update the start sequence to reflect this change.
                // this is not persisted in the database
                console.log('Not maintaining sequence, pushing fleet to back')
                let index = race.fleets.findIndex(fleet => fleet.id == recallFleetId)
                if (index == -1) {
                    console.error('Fleet not found with id: ' + recallFleetId)
                    return
                }

                race.fleets[index].recalls += 1
                const maxStartTime = race.fleets.reduce((max, fleet) => (fleet.startTime > max ? fleet.startTime : max), 0)
                console.log('Max start time: ' + maxStartTime)

                if (race.fleets[index].startTime == maxStartTime) {
                    // if the fleet recalled is the last fleet we need to go into sequence hold

                    race.fleets[index].startTime = 0
                    await updateFleetMutation.mutateAsync(race.fleets[index])

                    await queryClient.invalidateQueries({ queryKey: raceQueryOptions.queryKey })

                    setRaceState(raceStateType.sequenceHold)
                    setFlagModal(false)
                } else {
                    race.fleets[index].startTime = maxStartTime + (race.series!.startSequence == '541go' ? 5 * 60 : 3 * 60)
                    console.log('Setting start time for fleet ' + race.fleets[index].id + ' to ' + race.fleets[index].startTime)
                    console.log(race.fleets)
                    await updateFleetMutation.mutateAsync(race.fleets[index])
                    await queryClient.invalidateQueries({ queryKey: raceQueryOptions.queryKey })
                }
            }
            setRecallModal(false)
        }
    }

    const handleSequenceResume = async () => {
        console.log('Resuming sequence')
        console.log(race)
        // filter the fleets that haven't started yet
        let fleetsToStart = race.fleets.filter(fleet => fleet.startTime == 0)
        let fleetsStarted = race.fleets.filter(fleet => fleet.startTime > 0)

        // update the start time for fleets not yet started

        const newSequenceStartTime = new Date().getTime() / 1000 + 15 // add buffer to ensure timer starts correctly

        await Promise.all(
            fleetsToStart.map(async fleet => {
                let startDelay = (fleet.fleetSettings.start - fleetsStarted.length) * (race.series!.startSequence === '541go' ? 5 * 60 : 3 * 60)
                fleet.startTime = newSequenceStartTime + startDelay
                console.log('Setting start time for fleet ' + fleet.id + ' to ' + fleet.startTime)
                await updateFleetMutation.mutateAsync(fleet)
            })
        )
        await queryClient.invalidateQueries({ queryKey: raceQueryOptions.queryKey })

        console.log(race)

        setFlagModal(true)
        //set flag status to false
        setFlagStatus([])
        setNextFlagStatus([])

        //0 time hoot to check horn is connected
        sendMessage(JSON.stringify({ type: 'hootRequest', orgId: club.id, duration: 0 }))

        let sound = document.getElementById('Beep') as HTMLAudioElement
        sound!.currentTime = 0
        sound!.play()

        //modify racestate to running for all fleets
        setRaceState(raceStateType.running)
    }

    const dynamicSort = async (results: Types.ResultType[]) => {
        console.log(results)
        results.sort((a, b) => {
            //if done a lap, predicted is sum of lap times + last lap.
            //if no lap done, predicted is py.
            let start = race.fleets.find(fleet => fleet.id == a.fleetId)?.startTime || 0
            let aPredicted =
                a.laps.length > 0
                    ? a.laps[a.laps.length - 1]!.time + a.laps[a.laps.length - 1]!.time - (a.laps[a.laps.length - 2]?.time || start)
                    : a.boat.py + parseInt(a.SailNumber) / 100000
            let bPredicted =
                b.laps.length > 0
                    ? b.laps[b.laps.length - 1]!.time + b.laps[b.laps.length - 1]!.time - (b.laps[b.laps.length - 2]?.time || start)
                    : b.boat.py + parseInt(b.SailNumber) / 100000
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

    const sortByLastLap = (results: Types.ResultType[]) => {
        results.sort((a, b) => {
            //get last lap time, not including last lap.
            let aIndex = a.finishTime != 0 ? 2 : 1
            let bIndex = b.finishTime != 0 ? 2 : 1
            let aLast = a.laps[a.laps.length - aIndex]?.time || 0
            let bLast = b.laps[b.laps.length - bIndex]?.time || 0
            //force resultcodes to the end
            if (a.resultCode != '') {
                aLast = Number.MAX_SAFE_INTEGER
            }
            if (b.resultCode != '') {
                bLast = Number.MAX_SAFE_INTEGER
            }
            return aLast - bLast
        })

        results.forEach((res, index) => {
            const element = document.getElementById(res.id)
            if (element) {
                element.style.order = index.toString()
            }
        })
        return results
    }

    const stopRace = async () => {
        setRaceState(raceStateType.stopped)
        // stop the clock
    }

    const resetRace = async () => {
        //add are you sure here
        //stop the clock

        setRaceState(raceStateType.reset)

        //Update database
        race.fleets.forEach(async fleet => {
            fleet.startTime = 0
            await updateFleetMutation.mutateAsync(fleet)
        })
    }

    const showRetireModal = (resultId: String) => {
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

    const retireBoat = async (resultCode: string) => {
        let tempdata = activeResult
        tempdata.resultCode = resultCode
        let optimisticData: Types.RaceType = window.structuredClone(race)
        //update optimistic data with new lap
        optimisticData.fleets.forEach((fleet: Types.FleetType) => {
            fleet.results!.forEach(res => {
                if (res.id == activeResult.id) {
                    res.resultCode = resultCode
                }
            })
        })
        // optimistic update via TanStack Query
        // const previousRace = queryClient.getQueryData<Types.RaceType>(raceQueryOptions.queryKey)
        queryClient.setQueryData(raceQueryOptions.queryKey, optimisticData)
        try {
            await updateResultMutation.mutateAsync(tempdata)
        } finally {
            // refresh race query
            raceSaves.reload()
        }
        //change back to lap mode
        setRetireModal(false)
        if (checkAllFinished(optimisticData.fleets.flatMap(fleet => fleet.results!))) {
            setRaceState(raceStateType.calculate)
        } else {
            setRaceState(lastRaceState)
        }
    }

    const lapBoat = async (resultId: string) => {
        let result: Types.ResultType | undefined
        race.fleets.some(fleet => {
            result = fleet.results!.find(result => result.id === resultId)
            return result !== undefined
        })
        if (result == undefined) {
            console.error('Could not find result with id: ' + resultId)
            return
        }
        //we have the data to do the lap, so beep user
        let sound = document.getElementById('Beep') as HTMLAudioElement
        sound!.currentTime = 0
        sound!.play()
        //save state for undo
        setLastAction({ type: 'lap', resultId: resultId })

        //load back race data
        let optimisticData: Types.RaceType = window.structuredClone(race)
        //update optimistic data with new lap
        optimisticData.fleets.forEach((fleet: Types.FleetType) => {
            fleet.results!.forEach(res => {
                if (res.id == resultId) {
                    res.laps.push({ resultId: resultId, time: Math.floor(new Date().getTime() / 1000), id: '' })
                }
            })
        })
        await raceSaves.begin()
        // optimistic update via TanStack Query
        const previousRace = queryClient.getQueryData<Types.RaceType>(raceQueryOptions.queryKey)
        queryClient.setQueryData(raceQueryOptions.queryKey, optimisticData)
        dynamicSort(optimisticData.fleets.flatMap(fleet => fleet.results!))

        try {
            await createLapMutation.mutateAsync({ resultId: resultId, time: Math.floor(new Date().getTime() / 1000) })
        } catch (err) {
            // rollback on error
            if (previousRace) queryClient.setQueryData(raceQueryOptions.queryKey, previousRace)
            throw err
        } finally {
            // ensure server state sync
            raceSaves.end()
        }
    }

    const calculate = async () => {
        await calculateResults(race, updateResultMutation)
        queryClient.invalidateQueries({
            queryKey: orpcClient.fleet.find.key({ type: 'query' })
        })

        await tracking.stop()
        navigate({ to: '/dashboard/Race/' + race.id })
    }

    const finishBoat = async (resultId: string) => {
        const time = Math.floor(new Date().getTime() / 1000)
        //sound horn (short)

        //sound beep
        let sound = document.getElementById('Beep') as HTMLAudioElement
        sound!.currentTime = 0
        sound!.play()

        let result = race.fleets.flatMap(fleet => fleet.results!).find(result => result.id === resultId)

        if (result == undefined) {
            console.error('Could not find result with id: ' + resultId)
            return
        }
        //save state for undo
        setLastAction({ type: 'finish', resultId: resultId })

        let optimisticData: Types.RaceType = window.structuredClone(race)
        //update optimistic data with new lap
        optimisticData.fleets.forEach((fleet: Types.FleetType) => {
            fleet.results!.forEach(res => {
                if (res.id == resultId) {
                    res.finishTime = time
                    res.laps.push({ resultId: resultId, time: time, id: '' })
                    res.numberLaps = res.laps.length
                }
            })
        })
        await raceSaves.begin()
        // optimistic update via TanStack Query
        const previousRace = queryClient.getQueryData<Types.RaceType>(raceQueryOptions.queryKey)
        queryClient.setQueryData(raceQueryOptions.queryKey, optimisticData)
        if (raceMode.length > 1) {
            dynamicSort(optimisticData.fleets.flatMap(fleet => fleet.results!))
        } else {
            sortByLastLap(optimisticData.fleets.flatMap(fleet => fleet.results!))
        }

        try {
            await finishResultMutation.mutateAsync({ id: resultId, time: time })
        } catch (err) {
            // rollback on error
            if (previousRace) queryClient.setQueryData(raceQueryOptions.queryKey, previousRace)
            throw err
        } finally {
            // ensure server state sync
            raceSaves.end()
        }
    }

    const checkAllFinished = (results: Types.ResultType[]) => {
        //check if all boats in fleet have finished
        // a race without entries hasn't finished: they may still be signing on
        let allFinished = results.length > 0
        results.forEach(data => {
            if (data.finishTime == 0 && data.resultCode == '') {
                allFinished = false
            }
        })
        return allFinished
    }

    const checkAnyFinished = (results: Types.ResultType[]) => {
        //check if any boats in fleet have finished
        let anyFinished = false
        results.forEach(data => {
            if (data.finishTime != 0) {
                anyFinished = true
            }
        })
        return anyFinished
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
        } else if (lastAction.type == 'finish') {
            let lapId = actionResult.laps.slice(-1)[0]?.id
            if (lapId == undefined) {
                console.error('no finish lap to delete')
                return
            }
            await deleteLapMutation.mutateAsync({ lapId: lapId })
            await updateResultMutation.mutateAsync({ ...actionResult, finishTime: 0 })
        }

        // refresh race data after undo action
        queryClient.invalidateQueries({ queryKey: raceQueryOptions.queryKey })
    }

    const finishModeClick = () => {
        if (raceState == raceStateType.running) {
            if (race.fleets.length == 1) {
                setRaceMode([...raceMode.slice(0, 0), raceModeType.Finish, ...raceMode.slice(1)])
            } else {
                setSelectMode(raceModeType.Finish)
                setFleetSelectModal(true)
            }
        }
    }

    const lapModeClick = () => {
        //check if race is running
        if (raceState == raceStateType.running) {
            if (race.fleets.length == 1) {
                setRaceMode([...raceMode.slice(0, 0), raceModeType.Lap, ...raceMode.slice(1)])
            } else {
                setSelectMode(raceModeType.Lap)
                setFleetSelectModal(true)
            }
        }
    }

    const setFleetMode = (fleetId: string[], mode: raceModeType) => {
        console.log(fleetId)
        var tempRaceMode = [...raceMode]
        fleetId.forEach(id => {
            let index = race.fleets.findIndex(fleet => fleet.id == id)
            if (index == -1) {
                console.error('Fleet not found: ' + id)
                return
            }
            setFleetSelectModal(false)
            tempRaceMode = [...tempRaceMode.slice(0, index), mode, ...tempRaceMode.slice(index + 1)]
        })
        setRaceMode(tempRaceMode)
    }

    const openFlagModal = () => {
        setFlagModal(true)
    }

    //on page
    useEffect(() => {
        if (race == undefined) return
        console.log(race)
        setStartTime(race.sequenceStartTime + (race.series?.startSequence == '541go' ? 5 * 60 : 3 * 60))
        if (raceMode.length > 1) {
            dynamicSort(race.fleets.flatMap(fleet => fleet.results!))
        } else if (raceMode[0] == raceModeType.Finish) {
            sortByLastLap(race.fleets.flatMap(fleet => fleet.results!))
        } else {
            dynamicSort(race.fleets.flatMap(fleet => fleet.results!))
        }

        //check for all fleets finished?
        if (checkAllFinished(race.fleets.flatMap(fleet => fleet.results!))) {
            setRaceState(raceStateType.calculate)
        } else if (race.fleets.every(fleet => fleet.startTime != 0)) {
            //all fleets have a start time so we should be running
            setRaceState(raceStateType.running)
        } else if (race.fleets.some(fleet => fleet.startTime != 0)) {
            //only some of the fleets have a start time so we must be in sequence hold
            setRaceState(raceStateType.sequenceHold)
        }

        // check individual fleet states
        race.fleets.forEach(fleet => {
            let index = race.fleets.findIndex(f => f.id == fleet.id)
            if (checkAnyFinished(fleet.results!)) {
                // if any boat in the fleet has finished, the fleet must be in finish mode
                setRaceMode([...raceMode.slice(0, index), raceModeType.Finish, ...raceMode.slice(index + 1)])
            } else {
                if (fleet.startTime < new Date().getTime() / 1000 && fleet.startTime != 0) {
                    // if the fleet has started, but no boat has finished it must be in lap mode
                    setRaceMode([...raceMode.slice(0, index), raceModeType.Lap, ...raceMode.slice(index + 1)])
                } else {
                    // if the fleet has not started, it must be in none (blank) mode
                    setRaceMode([...raceMode.slice(0, index), raceModeType.None, ...raceMode.slice(index + 1)])
                }
            }
        })
    }, [race])

    if (race == undefined || club == undefined || session == undefined || race.series == undefined) {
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
                <FleetSelectDialog mode={selectMode} isOpen={fleetSelectModal} onSubmit={setFleetMode} onClose={() => setFleetSelectModal(false)} fleets={race.fleets} />
                <FlagModal
                    isOpen={flagModal}
                    currentFlagStatus={flagStatus}
                    nextFlagStatus={nextFlagStatus}
                    countdownFleet={countdownFleet}
                    onClose={() => setFlagModal(false)}
                    fleetTime={fleetTime}
                />
                <RecallDialog isOpen={recallModal} onClose={handleRecall} />
                <audio id='Beep' src='/Beep-6.mp3'></audio>
                <audio id='Countdown' src='/Countdown.mp3'></audio>
                <div className='w-full flex flex-col items-center justify-start panel-height'>
                    <div className='flex w-full flex-col justify-around'>
                        <div className='flex md:flex-row flex-col'>
                            <div className='md:w-1/4 p-2 m-2 border-4 rounded-lg  text-lg font-medium'>
                                Event: {race?.series?.name} - {race?.number}
                            </div>
                            <div className='md:w-1/4 p-2 m-2 border-4 rounded-lg text-lg font-medium'>
                                Race Time:
                                <RaceTimer
                                    race={race}
                                    startTime={startTime}
                                    onFlagChange={handleFlagChange}
                                    onHoot={handleHoot}
                                    raceState={raceState}
                                    onSequenceEnd={handleSequenceEnd}
                                    onWarning={handleWarning}
                                    onFleetStart={handleFleetStart}
                                    onFleetCountdownStart={handleFleetCountdownStart}
                                    onTimeUpdate={(time: number) => setFleetTime(time)}
                                />
                            </div>
                            <div className='md:w-1/4 p-2' id='RaceStateButton'>
                                {(() => {
                                    switch (raceState) {
                                        case raceStateType.reset:
                                            return (
                                                <Button onClick={() => tracking.start(startSequence)} disabled={tracking.waiting} size='big' variant={'green'}>
                                                    {tracking.waiting ? 'Waiting for Trackable' : 'Start'}
                                                </Button>
                                            )
                                        case raceStateType.running:
                                            return (
                                                <Button
                                                    onClick={_ => {
                                                        confirm('are you sure you want to stop the race?') ? stopRace() : null
                                                    }}
                                                    size='big'
                                                    variant={'red'}
                                                >
                                                    Stop
                                                </Button>
                                            )
                                        case raceStateType.sequenceHold:
                                            return (
                                                <Button onClick={() => handleSequenceResume()} size='big' variant={'green'}>
                                                    Resume
                                                </Button>
                                            )
                                        case raceStateType.stopped:
                                            return (
                                                <div className='grid grid-cols-2 gap-2'>
                                                    <Button onClick={() => resetRace()} size='big' variant={'blue'}>
                                                        Reset
                                                    </Button>
                                                    <Button onClick={abandonRace} size='big' variant={'red'}>
                                                        Abandon
                                                    </Button>
                                                </div>
                                            )
                                        case raceStateType.calculate:
                                            return (
                                                <Button id='CalcResultsButton' onClick={() => calculate()} size='big' variant={'green'}>
                                                    Calculate Results
                                                </Button>
                                            )
                                        case raceStateType.retire:
                                            return (
                                                <Button size='big' variant={'secondary'}>
                                                    Retire Mode
                                                </Button>
                                            )
                                        default:
                                            return <p> unknown race state</p>
                                    }
                                })()}
                            </div>
                            <Button
                                className='m-4 p-2'
                                onClick={openFlagModal}
                                hidden={raceState != raceStateType.running || !raceMode.some(mode => mode == raceModeType.None)}
                            >
                                <FlagIcon />
                            </Button>
                        </div>
                    </div>
                    <div className='flex w-full shrink md:flex-row flex-col  justify-around'>
                        <div className='md:w-1/5 p-2'>
                            <Button onClick={() => undo()} size='big' variant={'warning'}>
                                Undo Last Action
                            </Button>
                        </div>
                        <div className='md:w-1/5 p-2' id='RetireModeButton'>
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
                        <div className='md:w-1/5 p-2' id='LapModeButton'>
                            <Button onClick={lapModeClick} size='big' variant={'blue'}>
                                Lap Mode
                            </Button>
                        </div>
                        <div className='md:w-1/5 p-2' id='FinishModeButton'>
                            <Button onClick={finishModeClick} size='big' variant={'blue'}>
                                Finish Mode
                            </Button>
                        </div>
                    </div>
                    <div className='overflow-auto'>
                        <div className='flex flex-row justify-around flex-wrap' id='EntrantCards'>
                            {race.fleets
                                .flatMap(fleets => fleets.results!)
                                .map((result: Types.ResultType) => {
                                    let fleetIndex = race.fleets.findIndex(fleet => fleet.id == result.fleetId)
                                    return (
                                        <BoatCard
                                            key={result.id}
                                            result={result}
                                            fleet={race.fleets.find(fleet => fleet.id == result.fleetId)!}
                                            pursuit={false}
                                            mode={raceMode[fleetIndex]!}
                                            raceState={raceState}
                                            lapBoat={lapBoat}
                                            finishBoat={finishBoat}
                                            showRetireModal={showRetireModal}
                                            tracker={trackers.trackers.get(result.id)}
                                        />
                                    )
                                })}
                        </div>
                    </div>
                </div>
            </main>
            {/* last, so it opens on top of the flag window */}
            {tracking.dialog}
        </div>
    )
}

export const Route = createFileRoute('/HRace/$raceId')({
    component: Page
})
