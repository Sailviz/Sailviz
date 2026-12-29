import { useEffect } from 'react'
import { CircleMarker, MapContainer, Marker, Tooltip, useMap, useMapEvents } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import L from 'leaflet'
import type * as Types from '@sailviz/types'
import { BaseTiles } from '../BaseTiles'

const buoyIcon = L.divIcon({
    html: `<div style="width:22px;height:22px;border-radius:50%;background:orange;border:3px solid white;box-shadow:0 0 4px rgba(0,0,0,0.6);box-sizing:border-box;cursor:move"></div>`,
    className: '',
    iconSize: [22, 22],
    iconAnchor: [11, 11]
})

/** New buoys are saved at 0,0, and a field being typed in can be empty (NaN). */
const isPlaced = (lat: number, lon: number) => Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0)

/** Six decimals is about 10 cm. */
const round = (degrees: number) => Number(degrees.toFixed(6))

function PlaceOnClick({ enabled, onMove }: { enabled: boolean; onMove: (lat: number, lon: number) => void }) {
    useMapEvents({
        click(e) {
            if (!enabled) return
            const { lat, lng } = e.latlng.wrap()
            onMove(round(lat), round(lng))
        }
    })
    return null
}

/** Follows a position typed into the fields, but leaves the view alone while the buoy is still on the map. */
function KeepInView({ lat, lon }: { lat: number; lon: number }) {
    const map = useMap()
    useEffect(() => {
        if (isPlaced(lat, lon) && !map.getBounds().contains([lat, lon])) map.setView([lat, lon], map.getZoom(), { animate: false })
    }, [lat, lon, map])
    return null
}

/** The buoy being edited, which can be dragged, among the club's other buoys, which can't. */
export default function BuoyPositionMap({
    buoy,
    lat,
    lon,
    others,
    onMove
}: {
    /** As saved: decides where the map opens. */
    buoy: Types.BuoyType
    lat: number
    lon: number
    others: Types.BuoyType[]
    onMove: (lat: number, lon: number) => void
}) {
    const placed = isPlaced(lat, lon)
    const placedOthers = others.filter(b => isPlaced(b.lat, b.lon))

    const view = isPlaced(buoy.lat, buoy.lon)
        ? { center: [buoy.lat, buoy.lon] as [number, number], zoom: 15 }
        : placedOthers.length > 0
          ? { bounds: L.latLngBounds(placedOthers.map(b => [b.lat, b.lon])), boundsOptions: { padding: [50, 50] as [number, number], maxZoom: 16 } }
          : { center: [51.6, -1.9] as [number, number], zoom: 9 }

    return (
        <div className='px-6'>
            <p className='text-muted-foreground mb-2 text-sm'>{placed ? 'Drag the buoy to move it.' : 'Click the map to place the buoy.'}</p>
            {/* isolate keeps Leaflet's high z-indexes inside the map */}
            <div className='isolate h-[45vh] w-full'>
                <MapContainer key={buoy.id} {...view} style={{ height: '100%', width: '100%' }}>
                    <BaseTiles />
                    <PlaceOnClick enabled={!placed} onMove={onMove} />
                    <KeepInView lat={lat} lon={lon} />
                    {placedOthers.map(other => (
                        <CircleMarker
                            key={other.id}
                            center={[other.lat, other.lon]}
                            radius={6}
                            pathOptions={{ color: 'white', weight: 2, opacity: 0.6, fillColor: 'gray', fillOpacity: 0.6 }}
                        >
                            <Tooltip permanent direction='top' opacity={0.6}>
                                {other.name}
                            </Tooltip>
                        </CircleMarker>
                    ))}
                    {placed && (
                        <Marker
                            position={[lat, lon]}
                            icon={buoyIcon}
                            draggable
                            zIndexOffset={500}
                            eventHandlers={{
                                dragend: e => {
                                    const position = (e.target as L.Marker).getLatLng().wrap()
                                    onMove(round(position.lat), round(position.lng))
                                }
                            }}
                        />
                    )}
                </MapContainer>
            </div>
        </div>
    )
}
