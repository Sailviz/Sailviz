import { Fragment, useEffect, useRef } from 'react'
import { orpcClient } from '@lib/orpc'
import { CircleMarker, MapContainer, Marker, Polyline, TileLayer, Tooltip, useMap } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import { useQuery } from '@tanstack/react-query'
import L from 'leaflet'
import * as Types from '@sailviz/types'

const bearing = (lat1: number, lon1: number, lat2: number, lon2: number) => {
    const toRad = (d: number) => (d * Math.PI) / 180
    const toDeg = (r: number) => (r * 180) / Math.PI
    const φ1 = toRad(lat1)
    const φ2 = toRad(lat2)
    const Δλ = toRad(lon2 - lon1)
    const y = Math.sin(Δλ) * Math.cos(φ2)
    const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ)
    return (toDeg(Math.atan2(y, x)) + 360) % 360
}

type LatLon = [number, number]

const samePlace = (a: LatLon, b: LatLon) => a[0] === b[0] && a[1] === b[1]

// The marks in course order, joined by arrows. The two start line buoys are one line, which boats sail to the
// middle of, rather than two more marks to go round.
function Course({ marks }: { marks: Types.CourseBuoyType[] }) {
    const course = [...marks].sort((a, b) => a.order - b.order)
    const lineEnds = [...new Map(course.filter(mark => mark.buoy.isStartLine).map(mark => [mark.buoy.id, mark.buoy])).values()]
    const line = lineEnds.length === 2 ? lineEnds.map((end): LatLon => [end.lat, end.lon]) : null
    const lineMiddle: LatLon | null = line && [(line[0][0] + line[1][0]) / 2, (line[0][1] + line[1][1]) / 2]

    // Half a line isn't shown either; the course section says it's missing
    const others = course.filter(mark => !mark.buoy.isStartLine)

    const stops = (line ? course : others)
        .map((mark): LatLon => (lineMiddle && mark.buoy.isStartLine ? lineMiddle : [mark.buoy.lat, mark.buoy.lon]))
        .filter((stop, i, all) => i === 0 || !samePlace(stop, all[i - 1]))
    // Back to the first mark for the next lap
    const legs = stops.map((from, i) => ({ from, to: stops[(i + 1) % stops.length] })).filter(({ from, to }) => !samePlace(from, to))

    return (
        <>
            {legs.map(({ from, to }, i) => {
                const mid: LatLon = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]
                const arrowIcon = L.divIcon({
                    html: `<div style="display:inline-block; transform: rotate(${bearing(from[0], from[1], to[0], to[1]) - 90}deg); font-size:18px; line-height:1;">➤</div>`,
                    className: '',
                    iconSize: [20, 20],
                    iconAnchor: [10, 10]
                })
                return (
                    <Fragment key={`leg-${i}`}>
                        <Polyline positions={[from, to]} color='blue' weight={2} />
                        <Marker position={mid} icon={arrowIcon} interactive={false} />
                    </Fragment>
                )
            })}
            {line && (
                <Polyline key={`line-${line}`} positions={line} pathOptions={{ color: 'red', weight: 4 }}>
                    <Tooltip permanent direction='bottom' position={lineMiddle!}>
                        Start line
                    </Tooltip>
                </Polyline>
            )}
            {others.map(({ id, buoy }) => (
                <CircleMarker key={id} center={[buoy.lat, buoy.lon]} radius={6} pathOptions={{ color: 'white', weight: 2, fillColor: 'orange', fillOpacity: 1 }}>
                    <Tooltip permanent direction='top'>
                        {buoy.name}
                    </Tooltip>
                </CircleMarker>
            ))}
        </>
    )
}

export default function EventMap({ raceId, windowHeight }: { raceId: string; windowHeight: number }) {
    const ZOOM_LEVEL = 9

    const race = useQuery(orpcClient.race.find.queryOptions({ input: { raceId } })).data

    // ref to the outer wrapper so fullscreen can be toggled on that element
    const wrapperRef = useRef<HTMLDivElement | null>(null)

    // Fullscreen button that always displays in the wrapper and toggles the wrapper's fullscreen
    function FullscreenButton({ wrapper }: { wrapper: React.RefObject<HTMLDivElement | null> }) {
        const toggle = async () => {
            try {
                const el = wrapper.current
                if (!el) return
                if (!document.fullscreenElement) {
                    await el.requestFullscreen?.()
                } else {
                    await document.exitFullscreen?.()
                }
            } catch (err) {
                console.warn('Fullscreen toggle failed', err)
            }
        }
        return (
            <button
                onClick={toggle}
                style={{
                    position: 'absolute',
                    top: 10,
                    right: 10,
                    zIndex: 1001,
                    background: 'white',
                    border: '1px solid #ddd',
                    padding: '6px 8px',
                    borderRadius: 4,
                    cursor: 'pointer'
                }}
                aria-label='Toggle fullscreen'
                type='button'
            >
                ⛶
            </button>
        )
    }

    function FitBounds({ buoys }: { buoys?: Types.BuoyType[] }) {
        const map = useMap()

        useEffect(() => {
            if (!buoys || buoys.length === 0) return

            // Create an array of LatLng objects from the buoy data
            const buoyPoints = buoys.map(b => L.latLng(b.lat, b.lon))

            // Create a LatLngBounds object from all marker positions
            const bounds = L.latLngBounds(buoyPoints)
            map.fitBounds(bounds, { padding: [50, 50], maxZoom: 18 }) // padding in pixels
        }, [buoys, map])

        return null
    }

    return (
        // wrapper ensures positioned button sits above the map and can be full-screened
        <div ref={wrapperRef} style={{ position: 'relative', height: windowHeight, width: '100%', zIndex: 2 }}>
            <FullscreenButton wrapper={wrapperRef} />
            <MapContainer center={[51.6, -1.9]} zoom={ZOOM_LEVEL} style={{ height: '100%', width: '100%' }}>
                <TileLayer
                    maxZoom={20}
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                    url='https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
                />
                <Course marks={race?.courseBuoys ?? []} />
                <FitBounds buoys={race?.courseBuoys?.map(m => m.buoy)} />
            </MapContainer>
        </div>
    )
}
