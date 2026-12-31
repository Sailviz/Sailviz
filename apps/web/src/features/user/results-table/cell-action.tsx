import { Button } from '@components/ui/button'
import { useRouter } from '@tanstack/react-router'

interface CellActionProps {
    raceId: string
}

export const CellAction: React.FC<CellActionProps> = ({ raceId }) => {
    const router = useRouter()

    const redirectPath = '/Dashboard/me/race/' + raceId

    return (
        <>
            <Button className='cursor-pointer' onClick={() => router.navigate({ to: redirectPath })}>
                Open
            </Button>
        </>
    )
}
