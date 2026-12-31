/** How to put SailViz on this phone's home screen. Nothing on a computer, or if it is there already. */
export function HomeScreenTip() {
    const isIPhone = /iPhone|iPad/.test(navigator.userAgent)
    const isAndroid = /Android/.test(navigator.userAgent)
    if (!(isIPhone || isAndroid) || window.matchMedia('(display-mode: standalone)').matches) return null

    return (
        <section className='rounded-lg border-2 p-4'>
            <p className='text-lg font-bold'>Saved. Now add SailViz to your home screen</p>
            <p>
                {isIPhone
                    ? 'Tap the Share button (it may be under the ••• menu), then Add to Home Screen.'
                    : 'Open the browser menu (⋮ at the top), then tap Add to Home screen.'}
            </p>
        </section>
    )
}
