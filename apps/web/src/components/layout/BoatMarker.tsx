import { useEffect, useMemo, useRef } from 'react'
import { Marker, Polyline, Tooltip, useMap } from 'react-leaflet'
import L from 'leaflet'
import type { Position } from '@sailviz/types'
import { boatAt, trackBetween, type LatLon } from '@lib/raceReplay'

const TAIL = 60_000 // how much of each boat's track is drawn behind it

function boatIcon(color: string, heading: number, highlighted: boolean, faded: boolean) {
    const size = highlighted ? 34 : 24
    return L.divIcon({
        html: `<svg width="${size}" height="${size}" viewBox="-24 -24 48 48" style="transform:rotate(${heading}deg);opacity:${faded ? 0.4 : 1}" xmlns="http://www.w3.org/2000/svg">
            <path d="M0 -23 C6 -13 8.5 0 7 22 L-7 22 C-8.5 0 -6 -13 0 -23 Z" fill="${color}" stroke="${highlighted ? 'black' : 'white'}" stroke-width="3" stroke-linejoin="round"/>
        </svg>`,
        className: '',
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2]
    })
}

export interface MapBoat {
    sailNumber: string
    color: string
    positions: Position[]
}

/** A boat at a moment, with its last minute behind it. Faded if nothing was heard for `maxGap` ms. */
export function BoatMarker({ boat, time, highlighted = false, maxGap }: { boat: MapBoat; time: number; highlighted?: boolean; maxGap?: number }) {
    const state = boatAt(boat.positions, time, maxGap)
    const heading = Math.round((state?.heading ?? 0) / 5) * 5
    const stale = state?.stale ?? false
    const icon = useMemo(() => boatIcon(boat.color, heading, highlighted, stale), [boat.color, heading, highlighted, stale])
    if (!state) return null
    return (
        <>
            <Polyline positions={trackBetween(boat.positions, time - TAIL, time, maxGap)} pathOptions={{ color: boat.color, weight: highlighted ? 5 : 3 }} />
            <Marker position={state.position} icon={icon} zIndexOffset={highlighted ? 1000 : 0}>
                <Tooltip permanent direction='right' offset={[12, 0]} className={highlighted ? 'font-bold' : ''}>
                    {boat.sailNumber}
                </Tooltip>
            </Marker>
        </>
    )
}

/** Zooms to the points once, when there first are any. */
export function FitOnce({ points }: { points: LatLon[] }) {
    const map = useMap()
    const done = useRef(false)
    useEffect(() => {
        if (done.current || points.length === 0) return
        done.current = true
        map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 17 })
    }, [points, map])
    return null
}
