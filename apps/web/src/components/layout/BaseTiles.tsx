import { TileLayer } from 'react-leaflet'

// The background of every map, as in Trackable. OpenStreetMap has no tiles past zoom 19, which left the map blank when
// fully zoomed in, so zoom 20 stretches the zoom 19 ones.
export function BaseTiles() {
    return (
        <TileLayer
            maxZoom={20}
            maxNativeZoom={19}
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url='https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
        />
    )
}
