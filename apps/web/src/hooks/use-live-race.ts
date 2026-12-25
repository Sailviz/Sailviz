import { useEffect, useState } from 'react'
import type { Position } from '@sailviz/types'
import { orpcClient } from '@lib/orpc'

const RETRY = 5000
const KEEP = 60_000 // how much of each boat's track is kept, ms

export interface LiveRace {
    /** Null for a race that isn't tracked. */
    status: 'DRAFT' | 'RUNNING' | 'FINISHED' | null
    connected: boolean
    /** Seconds between reports. */
    positionRate: number
    /** How far the server's clock is ahead of this one, ms. */
    clockOffset: number
    /** By result id. */
    tracks: Map<string, Position[]>
}

/** Where a race's boats are now. Undefined until the first answer. */
export function useLiveRace(raceId: string): LiveRace | undefined {
    const [live, setLive] = useState<LiveRace>()

    useEffect(() => {
        const controller = new AbortController()
        const { signal } = controller

        const follow = async () => {
            while (!signal.aborted) {
                try {
                    for await (const message of await orpcClient.trackable.event.live.call({ raceId }, { signal })) {
                        if (signal.aborted) return
                        if (message.type === 'snapshot') {
                            const { status, connected, positionRate, now, boats } = message
                            setLive({
                                status,
                                connected,
                                positionRate,
                                clockOffset: now - Date.now(),
                                tracks: new Map(boats.map(boat => [boat.resultId, boat.positions]))
                            })
                            if (status === null || status === 'FINISHED') return
                        } else {
                            const { resultId, position } = message
                            setLive(live => {
                                const track = live?.tracks.get(resultId) ?? []
                                // Sent before the snapshot that already has it
                                if (!live || (track.at(-1)?.timestamp ?? 0) >= position.timestamp) return live
                                const recent = track.filter(p => p.timestamp > position.timestamp - KEEP)
                                return { ...live, tracks: new Map(live.tracks).set(resultId, [...recent, position]) }
                            })
                        }
                    }
                } catch {
                    // Reconnects below
                }
                if (signal.aborted) return
                setLive(live => (live ? { ...live, connected: false } : { status: 'DRAFT', connected: false, positionRate: 5, clockOffset: 0, tracks: new Map() }))
                await new Promise(resolve => setTimeout(resolve, RETRY))
            }
        }
        follow()
        return () => {
            controller.abort()
            setLive(undefined)
        }
    }, [raceId])

    return live
}
