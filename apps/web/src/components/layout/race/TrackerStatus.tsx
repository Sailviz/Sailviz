import { useEffect, useState } from 'react'
import { BatteryLow, Radio } from 'lucide-react'
import type { BoatTracker } from '@hooks/use-trackers'
import { agoText, isBatteryLow, type TrackerHealth } from '@lib/trackerStatus'

const COLOR: Record<TrackerHealth, string> = {
    good: 'text-green-800',
    late: 'text-amber-700',
    lost: 'text-red-700 font-bold',
    unknown: 'text-gray-600'
}

/** A boat's tracker on its card: when it was last heard, and its battery. */
export function TrackerStatus({ tracker }: { tracker: BoatTracker }) {
    const [now, setNow] = useState(Date.now)
    useEffect(() => {
        const interval = setInterval(() => setNow(Date.now()), 5000)
        return () => clearInterval(interval)
    }, [])

    const { health, heardAgo, battery, at } = tracker
    const heard = heardAgo === null ? 'Not heard' : `Heard ${agoText(heardAgo + Math.max(0, now - at))}`
    return (
        <p aria-label='Tracker' className={`flex items-center gap-1 whitespace-nowrap text-sm ${COLOR[health]}`}>
            <Radio className='size-4 shrink-0' /> {heard}
            {battery !== null && (
                <span className={`flex items-center gap-1 ${isBatteryLow(battery) ? 'font-bold text-red-700' : ''}`}>
                    · {isBatteryLow(battery) && <BatteryLow className='size-4 shrink-0' aria-label='Low battery' />}
                    {Math.round(battery)}%
                </span>
            )}
        </p>
    )
}
