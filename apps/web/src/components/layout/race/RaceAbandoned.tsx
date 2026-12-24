import BackButton from '@components/layout/backButton'

// In place of the race screens: an abandoned race can't be run again.
export function RaceAbandoned({ raceId }: { raceId: string }) {
    return (
        <div className='p-6 space-y-4'>
            <BackButton route={'/dashboard/Race/' + raceId} />
            <p className='text-xl'>This race was abandoned. Add a new race to sail it again.</p>
        </div>
    )
}
