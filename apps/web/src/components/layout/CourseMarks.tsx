import { Marker, Popup, Tooltip, useMapEvents } from 'react-leaflet'
import L from 'leaflet'
import type * as Types from '@sailviz/types'

type MarksSource = NonNullable<Types.LapAnalysis['marksSource']>

const SOURCE_LABEL: Record<MarksSource, string> = {
    race: 'race mark',
    user: 'your mark',
    inferred: 'inferred from the track',
    none: ''
}

/** Numbered mark icon; the lap mark (first in course order) gets a heavier ring. */
function markIcon(n: number, isLapMark: boolean, editing: boolean) {
    const border = editing ? '#ea580c' : '#111827'
    return L.divIcon({
        html: `<div style="width:22px;height:22px;border-radius:50%;background:#facc15;border:${isLapMark ? 3 : 2}px solid ${border};
            display:flex;align-items:center;justify-content:center;font:600 11px/1 sans-serif;color:#111827;box-sizing:border-box;
            cursor:${editing ? 'move' : 'default'}">${n}</div>`,
        className: '',
        iconSize: [22, 22],
        iconAnchor: [11, 11]
    })
}

/** Course marks on the map. While editing they can be dragged, deleted or made the lap mark, and clicking the map adds one. */
export function CourseMarksLayer({
    marks,
    source,
    editing,
    onChange
}: {
    marks: Types.ActivityMark[]
    source: MarksSource
    /** Marks being edited, or null when not editing. */
    editing: Types.ActivityMark[] | null
    onChange: (marks: Types.ActivityMark[]) => void
}) {
    useMapEvents({
        click(e) {
            if (!editing) return
            onChange([...editing, { name: `Mark ${editing.length + 1}`, lat: e.latlng.lat, lon: e.latlng.lng }])
        }
    })

    const shown = editing ?? marks
    return (
        <>
            {shown.map((mark, i) => (
                <Marker
                    key={editing ? `edit-${i}` : `mark-${i}-${mark.lat}-${mark.lon}`}
                    position={[mark.lat, mark.lon]}
                    icon={markIcon(i + 1, i === 0, !!editing)}
                    draggable={!!editing}
                    zIndexOffset={500}
                    eventHandlers={{
                        dragend: e => {
                            if (!editing) return
                            const { lat, lng } = (e.target as L.Marker).getLatLng()
                            onChange(editing.map((m, j) => (j === i ? { ...m, lat, lon: lng } : m)))
                        }
                    }}
                >
                    {editing ? (
                        <Popup>
                            <div className='space-y-1 text-sm'>
                                <div className='font-medium'>
                                    {mark.name}
                                    {i === 0 && ' (lap mark)'}
                                </div>
                                {i !== 0 && (
                                    <button
                                        type='button'
                                        className='block underline'
                                        onClick={() => onChange([editing[i], ...editing.filter((_, j) => j !== i)])}
                                    >
                                        Make lap mark
                                    </button>
                                )}
                                <button type='button' className='block text-red-600 underline' onClick={() => onChange(editing.filter((_, j) => j !== i))}>
                                    Delete
                                </button>
                            </div>
                        </Popup>
                    ) : (
                        <Tooltip direction='top' offset={[0, -10]}>
                            {mark.name}
                            {i === 0 && ' · laps timed here'}
                            {SOURCE_LABEL[source] && ` · ${SOURCE_LABEL[source]}`}
                        </Tooltip>
                    )}
                </Marker>
            ))}
        </>
    )
}

/** Buttons for editing the course marks, shown over the map. */
export function CourseMarksToolbar({
    editing,
    source,
    saving,
    error,
    onEdit,
    onCancel,
    onSave,
    onReset
}: {
    editing: boolean
    source: MarksSource
    saving: boolean
    error: string | null
    onEdit: () => void
    onCancel: () => void
    onSave: () => void
    onReset: () => void
}) {
    const button: React.CSSProperties = {
        background: 'white',
        border: '1px solid #ddd',
        padding: '4px 8px',
        borderRadius: 4,
        cursor: 'pointer',
        fontSize: 13
    }
    return (
        <div style={{ position: 'absolute', left: 54, top: 10, zIndex: 1001, display: 'flex', flexDirection: 'column', gap: 4, maxWidth: 320 }}>
            <div style={{ display: 'flex', gap: 4 }}>
                {!editing ? (
                    <button type='button' style={button} onClick={onEdit} disabled={saving}>
                        {saving ? 'Recalculating…' : 'Edit marks'}
                    </button>
                ) : (
                    <>
                        <button type='button' style={{ ...button, fontWeight: 600 }} onClick={onSave}>
                            Save marks
                        </button>
                        <button type='button' style={button} onClick={onCancel}>
                            Cancel
                        </button>
                        {source === 'user' && (
                            <button type='button' style={button} onClick={onReset} title='Forget your marks and infer them from the track again'>
                                Reset to inferred
                            </button>
                        )}
                    </>
                )}
            </div>
            {editing && (
                <div style={{ ...button, cursor: 'default', background: 'rgba(255,255,255,0.92)' }}>
                    Drag marks to move them, click the map to add one, click a mark to delete it or make it the lap mark. Mark 1 is where laps are
                    timed; the rest follow in course order.
                </div>
            )}
            {error && <div style={{ ...button, cursor: 'default', color: '#b91c1c' }}>{error}</div>}
        </div>
    )
}
