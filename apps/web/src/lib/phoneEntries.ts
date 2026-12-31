// The tokens of the entries this phone has signed on without an account, newest first.
// Each is the only proof of whose entry it is, until it is linked to an account.
const KEPT = 'phoneEntries'
// The ones being linked. Only for this tab, so it ends if they change their mind, but
// logging in with GitHub, which leaves the site and comes back, keeps it.
const TO_CLAIM = 'entriesToClaim'

const read = (storage: Storage, key: string): string[] => JSON.parse(storage.getItem(key) ?? '[]')

export const phoneEntries = () => read(localStorage, KEPT)

export function keepPhoneEntries(tokens: string[]) {
    localStorage.setItem(KEPT, JSON.stringify([...new Set([...tokens, ...phoneEntries()])].slice(0, 20)))
}

export const entriesToClaim = () => read(sessionStorage, TO_CLAIM)

export function setEntriesToClaim(tokens: string[]) {
    sessionStorage.setItem(TO_CLAIM, JSON.stringify(tokens))
}

/** They are linked now, so the phone has nothing left to ask about them. */
export function forgetClaimedEntries() {
    const claimed = entriesToClaim()
    localStorage.setItem(KEPT, JSON.stringify(phoneEntries().filter(token => !claimed.includes(token))))
    sessionStorage.removeItem(TO_CLAIM)
}
