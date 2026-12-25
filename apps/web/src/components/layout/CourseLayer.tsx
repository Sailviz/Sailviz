import { Fragment } from 'react'
import { CircleMarker, Marker, Polyline, Tooltip } from 'react-leaflet'
import L from 'leaflet'
import type { CourseBuoyType } from '@sailviz/types'
import type { LatLon } from '@lib/raceReplay'

/** Direction from one point to another, in degrees from north. */
export const bearing = (lat1: number, lon1: number, lat2: number, lon2: number) => {
    const toRad = (d: number) => (d * Math.PI) / 180
    const toDeg = (r: number) => (r * 180) / Math.PI
    const φ1 = toRad(lat1)
    const φ2 = toRad(lat2)
    const Δλ = toRad(lon2 - lon1)
    const y = Math.sin(Δλ) * Math.cos(φ2)
    const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ)
    return (toDeg(Math.atan2(y, x)) + 360) % 360
}

const samePlace = (a: LatLon, b: LatLon) => a[0] === b[0] && a[1] === b[1]

// The marks in course order, joined by arrows. The two start line buoys are one line, which boats sail to the
// middle of, rather than two more marks to go round. Without labels, names show on hover.
export function CourseLayer({ marks, labels = true }: { marks: CourseBuoyType[]; labels?: boolean }) {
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
                    <Tooltip permanent={labels} direction='bottom' position={lineMiddle!}>
                        Start line
                    </Tooltip>
                </Polyline>
            )}
            {others.map(({ id, buoy }) => (
                <CircleMarker key={id} center={[buoy.lat, buoy.lon]} radius={6} pathOptions={{ color: 'white', weight: 2, fillColor: 'orange', fillOpacity: 1 }}>
                    <Tooltip permanent={labels} direction='top'>
                        {buoy.name}
                    </Tooltip>
                </CircleMarker>
            ))}
        </>
    )
}
