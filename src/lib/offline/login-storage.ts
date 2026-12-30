import { authStorageKey } from '@/lib/supabase-settings'
import { loginCopy } from './login-copy'

const WAIT_MS = 1000
/** Only Chrome and Edge can send changes after the app is closed. Elsewhere, and where storage is blocked, the login is kept as Supabase does it. */
export const copiesLogin = (() => {
  try { return typeof window !== 'undefined' && 'SyncManager' in window && typeof indexedDB !== 'undefined' && !!window.localStorage } catch { return false }
})()
let copies = copiesLogin

/** The copy is an extra. Blocked or stuck storage must never keep somebody from signing in. */
async function withCopy<T>(work: () => Promise<T>): Promise<T | undefined> {
  if (!copies) return undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([work(), new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error('Storage does not answer')), WAIT_MS) })])
  } catch (error) {
    copies = false
    console.error('Changes cannot be sent while the app is closed', error)
    return undefined
  } finally { clearTimeout(timer) }
}

/** True when the service worker renewed this same person's login while the app was closed. */
function isNewer(copy: string, own: string) {
  try {
    const [a, b] = [JSON.parse(copy), JSON.parse(own)]
    return a.user.id === b.user.id && a.expires_at > b.expires_at
  } catch { return false }
}

/**
 * Where the app keeps the login: localStorage, as before, plus the copy for the service worker.
 * localStorage alone decides whether somebody is signed in. The copy only matters when it is a newer login of the same person.
 */
export const loginStorage = {
  async getItem(key: string) {
    const own = localStorage.getItem(key)
    if (key !== authStorageKey || !copies) return own
    if (own === null) { void withCopy(() => loginCopy.removeItem(key)); return null }
    const copy = await withCopy(() => loginCopy.getItem(key))
    // Signed out, or signed in again, during that moment.
    const now = localStorage.getItem(key)
    if (now !== own || copy === own || copy === undefined) return now
    if (copy && isNewer(copy, own)) { localStorage.setItem(key, copy); return copy }
    void withCopy(() => loginCopy.setItem(key, own))
    return own
  },
  async setItem(key: string, value: string) {
    localStorage.setItem(key, value)
    if (key === authStorageKey) await withCopy(() => loginCopy.setItem(key, value))
  },
  async removeItem(key: string) {
    localStorage.removeItem(key)
    if (key === authStorageKey) await withCopy(() => loginCopy.removeItem(key))
  },
}
