import { useMutation, useQuery } from '@tanstack/react-query'
import { orpcClient } from '@lib/orpc'
import * as Types from '@sailviz/types'
import { Button } from '@components/ui/button'
import { queryClient } from '@lib/queryClient'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import EventMap from './EventMap'
import { Switch } from '@components/ui/switch'
import { useState, useEffect } from 'react'
import dayjs from 'dayjs'
import type { Session } from '@lib/session'
import { MoveableBuoys, positionAge } from './MoveableBuoys'
import { useLoaderData } from '@tanstack/react-router'

/** Null if any of them is unknown. */
function oldest(times: (Date | null | undefined)[]): Date | null {
    return times.reduce<Date | null>((a, b) => (a && b ? (a < b ? a : b) : null), times[0] ?? null)
}

export default function CourseEntry({ raceId }: { raceId: string }) {
    const session: Session = useLoaderData({ from: `__root__` })

    const race = useQuery(orpcClient.race.find.queryOptions({ input: { raceId: raceId! } })).data as Types.RaceType
    const buoys = useQuery(orpcClient.organization.buoys.session.queryOptions({})).data as Types.BuoyType[]
    const [courseBuoys, setCourseBuoys] = useState<Types.CourseBuoyType[]>([])

    const started = race?.fleets.some(fleet => fleet.startTime !== 0) ?? false

    // Laps in sailors' activities are timed at these two (findStartLine in packages/activity)
    const startLineBuoys = new Set(courseBuoys.filter(b => b.buoy.isStartLine).map(b => b.buoy.id)).size
    const hasStartLine = startLineBuoys === 2
    const clubLine = buoys?.filter(b => b.isStartLine)
    // The start line comes with the race, so only the marks are listed and edited here
    const marks = courseBuoys.filter(b => !b.buoy.isStartLine)
    const markBuoys = buoys?.filter(b => !b.isStartLine).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    const moveableLine = courseBuoys.filter(b => b.buoy.isStartLine && b.buoy.isMoveable).map(b => b.buoy.positionAt)
    const nextOrder = Math.max(-1, ...courseBuoys.map(b => b.order)) + 1

    // Initialize local state when race data is fetched
    useEffect(() => {
        if (race?.courseBuoys) {
            setCourseBuoys(race.courseBuoys)
        }
    }, [race])

    const addBuoyMutation = useMutation(orpcClient.race.course.add.mutationOptions())
    const updateBuoyMutation = useMutation(orpcClient.race.course.update.mutationOptions())
    const deleteBuoyMutation = useMutation(orpcClient.race.course.delete.mutationOptions())
    const getTodayRace = useMutation(orpcClient.race.today.mutationOptions())
    const getRace = useMutation(orpcClient.race.find.mutationOptions())

    const addBuoy = () => {
        const buoy = markBuoys?.[0]
        if (!buoy) {
            alert('Your club has no buoys to add')
            return
        }
        const newBuoy = { buoyId: buoy.id, order: nextOrder, side: 'port', raceId }
        addBuoyMutation.mutate(newBuoy, {
            onSuccess: () => {
                setCourseBuoys(prev => [...prev, { ...newBuoy, id: `temp-${Date.now()}`, buoy }])
                queryClient.invalidateQueries(orpcClient.race.find.queryOptions({ input: { raceId } }))
            }
        })
    }

    // For races made before the line came with them, or whose club has since changed its line
    const addStartLine = async () => {
        const old = courseBuoys.filter(b => b.buoy.isStartLine)
        const first = Math.min(0, ...courseBuoys.map(b => b.order))
        try {
            await Promise.all(old.map(b => deleteBuoyMutation.mutateAsync({ courseBuoyId: b.id })))
            await Promise.all(clubLine!.map((b, i) => addBuoyMutation.mutateAsync({ buoyId: b.id, order: first - 2 + i, side: 'port', raceId })))
        } catch (error) {
            alert(`Could not add the start line: ${error instanceof Error ? error.message : error}`)
        }
        queryClient.invalidateQueries({ queryKey: orpcClient.race.find.key({ type: 'query' }) })
    }

    const removeBuoy = () => {
        const lastBuoy = marks.slice(-1)[0]
        if (!lastBuoy) return
        deleteBuoyMutation.mutate(
            { courseBuoyId: lastBuoy.id },
            {
                onSuccess: () => {
                    setCourseBuoys(prev => prev.filter(b => b.id !== lastBuoy.id))
                    queryClient.invalidateQueries(orpcClient.race.find.queryOptions({ input: { raceId } }))
                }
            }
        )
    }

    const updateBuoy = (courseBuoyId: string, buoy: Types.BuoyType, side: string, order: number) => {
        updateBuoyMutation.mutate(
            { id: courseBuoyId, buoy, side, order },
            {
                onSuccess: () => {
                    setCourseBuoys(prev => prev.map(b => (b.id === courseBuoyId ? { ...b, buoy, side, order } : b)))
                    queryClient.invalidateQueries(orpcClient.race.find.queryOptions({ input: { raceId } }))
                }
            }
        )
    }

    const copyFromPreviousRace = async () => {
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

        let previousRaceData = (await getRace.mutateAsync({ raceId: previousRace.id })) as Types.RaceType
        //copy duties
        let newCourseBuoys = previousRaceData.courseBuoys
        //update DB
        if (newCourseBuoys == undefined) {
            alert('No course found in previous race')
            return
        }
        // Replaces this race's course, except that its start line stays if the previous race has none
        const isStartLine = (mark: Types.CourseBuoyType) => mark.buoy.isStartLine
        const current = race.courseBuoys ?? []
        const kept = newCourseBuoys.some(isStartLine) ? [] : current.filter(isStartLine)
        await Promise.all(current.filter(mark => !kept.includes(mark)).map(mark => deleteBuoyMutation.mutateAsync({ courseBuoyId: mark.id })))
        const firstOrder = Math.max(-1, ...kept.map(mark => mark.order)) + 1
        await Promise.all(
            newCourseBuoys.map(buoy => {
                return addBuoyMutation.mutateAsync({ buoyId: buoy.buoy.id, order: firstOrder + buoy.order, side: buoy.side, raceId })
            })
        )
        queryClient.invalidateQueries({
            queryKey: orpcClient.race.find.key({ type: 'query' })
        })
    }

    return (
        <div className='w-full border rounded-md p-4 flex flex-row'>
            <div className='flex items-center justify-between w-full mb-4'>
                <div className='max-w-56'>
                    <h2 className='text-xl font-bold'>Course</h2>
                    {courseBuoys.length > 0 && !hasStartLine && clubLine && (
                        <div role='alert' className='text-sm text-destructive'>
                            <p>This course has no start line, so laps in sailors&apos; activities can&apos;t be timed.</p>
                            {clubLine.length === 2 ? (
                                <Button className='mt-2' disabled={addBuoyMutation.isPending || deleteBuoyMutation.isPending} onClick={addStartLine}>
                                    Add Start Line
                                </Button>
                            ) : (
                                <p>The club needs exactly two buoys marked &quot;Start Line&quot; in the Trackable settings, but it has {clubLine.length || 'none'}.</p>
                            )}
                        </div>
                    )}
                    {hasStartLine && !started && moveableLine.length > 0 && (
                        <p className='text-xs text-muted-foreground'>Start line position: {positionAge(oldest(moveableLine))}</p>
                    )}
                </div>
                {marks.map(buoy => (
                    <div key={buoy.id} className='flex flex-col items-center space-x-2'>
                        <Select defaultValue={buoy.buoy.id} onValueChange={value => updateBuoy(buoy.id, buoys.find(b => b.id === value)!, buoy.side, buoy.order)}>
                            <SelectTrigger className='w-full max-w-48'>
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {markBuoys?.map(b => (
                                    <SelectItem key={b.id} value={b.id}>
                                        {b.name}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        <span className='text-sm font-medium text-gray-700'>{buoy.side}</span>
                        {buoy.buoy.isMoveable && !started && <span className='text-xs text-muted-foreground'>Position: {positionAge(buoy.buoy.positionAt)}</span>}
                        <Switch
                            defaultChecked={buoy.side === 'starboard'}
                            className='data-[state=checked]:bg-green-500 data-[state=unchecked]:bg-red-500'
                            onCheckedChange={checked => updateBuoy(buoy.id, buoy.buoy, checked ? 'starboard' : 'port', buoy.order)}
                        />
                    </div>
                ))}
                <div className='flex flex-col m-2'>
                    <Button variant='green' className='m-2' onClick={() => addBuoy()}>
                        Add Buoy
                    </Button>
                    <Button className='m-2' onClick={() => copyFromPreviousRace()}>
                        Copy From Previous Race
                    </Button>
                    <Button className='m-2' onClick={() => removeBuoy()}>
                        Remove Last Buoy
                    </Button>
                    {race && <MoveableBuoys race={race} />}
                </div>
            </div>
            <div className='w-1/3 justify-self-end'>
                <EventMap raceId={raceId} windowHeight={400} />
            </div>
        </div>
    )
}
