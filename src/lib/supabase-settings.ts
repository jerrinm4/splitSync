// Used by the app and by its service worker (src/sw.ts), so nothing here may need a page.
const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_KEY

if (!url || !key) throw new Error('Missing Supabase environment variables')

export const supabaseUrl: string = url
export const supabaseKey: string = key

/** Supabase's own default name, spelled out so the app can tell an expired login from a real sign-out. */
export const authStorageKey = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`

const SAVE_LIMIT_MS = 30_000
/**
 * Gives up on a save that gets no answer. Changes are sent one at a time, so one lost request would hold up all later ones.
 * Logins and photo uploads are left alone: a lost login reply could sign the person out, and a photo may need longer.
 * `keepalive` lets the save finish when the person closes the app right after it. Browsers refuse it for large requests.
 */
export const fetchWithLimit: typeof fetch = (input, init) => {
  const address = input instanceof Request ? input.url : String(input)
  const isSave = address.includes('/rest/v1/') && (init?.method || 'GET') !== 'GET'
  if (!isSave || init?.signal) return fetch(input, init)
  const keepalive = typeof init?.body === 'string' && init.body.length < 10_000
  return fetch(input, { ...init, keepalive, signal: AbortSignal.timeout?.(SAVE_LIMIT_MS) })
}
