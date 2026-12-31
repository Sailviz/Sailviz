import { Button } from '@components/ui/button'
import { useHorns } from '@hooks/use-horns'

export default function HornTestButton() {
    const { horns, sound, error } = useHorns()

    // Nothing to test
    if (!horns?.length) return null

    return (
        <>
            <Button
                onClick={() => sound(200)}
                className='w-full cursor-pointer text-white bg-blue-600 hover:bg-pink-500 focus:ring-4 focus:outline-none focus:ring-blue-300 font-medium rounded-lg text-sm px-5 py-2.5 text-center'
            >
                Horn Test
            </Button>
            {error && <p className='pt-2 text-sm text-destructive'>{error.message}</p>}
        </>
    )
}
