import { useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { Button } from '@components/ui/button'
import { contactEmail } from '@lib/contact'

/** Our address as text to copy. Not a mailto link, because those do nothing for people who read their email in a browser. */
export function ContactEmail() {
    const address = useRef<HTMLSpanElement>(null)
    const [copied, setCopied] = useState(false)

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(contactEmail)
            setCopied(true)
            setTimeout(() => setCopied(false), 2000)
        } catch {
            // The browser didn't allow it, so leave the address selected, ready to copy.
            window.getSelection()?.selectAllChildren(address.current!)
        }
    }

    return (
        <div className='flex flex-wrap items-center gap-2'>
            <span ref={address} className='select-all'>
                {contactEmail}
            </span>
            <Button variant='outline' size='sm' className='text-foreground' onClick={copy}>
                {copied ? <Check /> : <Copy />}
                <span aria-live='polite'>{copied ? 'Copied' : 'Copy'}</span>
            </Button>
        </div>
    )
}
