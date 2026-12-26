// Reads the CSV of entries that a race officer uploads to a race.
const COLUMNS = ['Helm', 'Crew', 'Boat', 'SailNumber', 'Fleet', 'Tracker'] as const
const REQUIRED = ['Helm', 'Crew', 'Boat', 'SailNumber'] as const
type Column = (typeof COLUMNS)[number]
export type EntryLine = Partial<Record<Column, string>>

type Named = { id: string; name: string }

export type FileEntry<Boat> = {
    // Which line of the file it is on, for messages.
    line: number
    helm: string
    crew: string
    boat: Boat
    sailNumber: string
    fleetId: string
    trackerId: string | null
}

// Finds the column a heading stands for, whatever its capitals and spaces.
export function columnName(heading: string): string {
    const plain = heading.replace(/\s/g, '').toLowerCase()
    return COLUMNS.find(column => column.toLowerCase() === plain) ?? heading
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

function findTrackers<Tracker extends Named>(trackers: Tracker[], name: string): Tracker[] {
    const exact = trackers.filter(tracker => sameName(tracker.name, name))
    if (exact.length > 0 || !/^\d+$/.test(name)) return exact
    // Excel saves 005 as 5.
    return trackers.filter(tracker => /^\d+$/.test(tracker.name.trim()) && Number(tracker.name) === Number(name))
}

// True if any line asks for a tracker.
export const wantsTrackers = (lines: EntryLine[]) => lines.some(line => line.Tracker?.trim())

// Checks every line before anything is entered, so a mistake never leaves half a
// file entered. The first line of the file has the headings.
export function readEntries<Boat extends Named>(
    headings: string[],
    lines: EntryLine[],
    { boats, fleets, trackers }: { boats: Boat[]; fleets: Named[]; trackers: Named[] }
): { entries: FileEntry<Boat>[]; problems: string[] } {
    const missing = REQUIRED.filter(column => !headings.includes(column))
    if (missing.length > 0) return { entries: [], problems: [`The file has no column called ${missing.join(', ')}`] }

    const entries: FileEntry<Boat>[] = []
    const problems: string[] = []
    const trackerLines = new Map<string, number>()
    lines.forEach((fields, index) => {
        const value = (column: Column) => fields[column]?.trim() ?? ''
        if (COLUMNS.every(column => value(column) === '')) return
        const line = index + 2
        const wrong: string[] = []

        if (value('Helm') === '') wrong.push('no helm')
        if (value('SailNumber') === '') wrong.push('no sail number')

        const boat = boats.find(boat => sameName(boat.name, value('Boat')))
        if (value('Boat') === '') wrong.push('no boat')
        else if (!boat) wrong.push(`unknown boat "${value('Boat')}"`)

        let fleet: Named | undefined
        if (value('Fleet') !== '') {
            fleet = fleets.find(fleet => sameName(fleet.name, value('Fleet')))
            if (!fleet) wrong.push(`unknown fleet "${value('Fleet')}"`)
        } else if (fleets.length === 1) {
            fleet = fleets[0]
        } else {
            wrong.push('no fleet, and the race has more than one')
        }

        let trackerId: string | null = null
        if (value('Tracker') !== '') {
            const found = findTrackers(trackers, value('Tracker'))
            if (found.length === 0) wrong.push(`no tracker called "${value('Tracker')}" is available`)
            else if (found.length > 1) wrong.push(`more than one tracker is called "${value('Tracker')}"`)
            else {
                trackerId = found[0]!.id
                const usedOn = trackerLines.get(trackerId)
                if (usedOn !== undefined) wrong.push(`tracker ${found[0]!.name} is already used on line ${usedOn}`)
                else trackerLines.set(trackerId, line)
            }
        }

        if (wrong.length > 0 || !boat || !fleet) problems.push(`Line ${line}: ${wrong.join(', ')}`)
        else entries.push({ line, helm: value('Helm'), crew: value('Crew'), boat, sailNumber: value('SailNumber'), fleetId: fleet.id, trackerId })
    })
    if (entries.length === 0 && problems.length === 0) problems.push('The file has no entries')
    return { entries, problems }
}
