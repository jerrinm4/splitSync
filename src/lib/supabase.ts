import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_KEY

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Missing Supabase environment variables')
}

// Preserve OAuth errors for the login screen before the auth client consumes the URL.
if (typeof window !== 'undefined' && window.location.hash.includes('error=')) {
  sessionStorage.setItem('auth_error_hash', window.location.hash)
  window.history.replaceState(null, '', window.location.pathname + window.location.search)
}

/** Supabase's own default name, spelled out so the app can tell an expired login from a real sign-out. */
export const authStorageKey = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`

const SAVE_LIMIT_MS = 30_000
/**
 * Gives up on a save that gets no answer. Changes are sent one at a time, so one lost request would hold up all later ones.
 * Logins and photo uploads are left alone: a lost login reply could sign the person out, and a photo may need longer.
 * `keepalive` lets the save finish when the person closes the app right after it. Browsers refuse it for large requests.
 */
const fetchWithLimit: typeof fetch = (input, init) => {
  const url = input instanceof Request ? input.url : String(input)
  const isSave = url.includes('/rest/v1/') && (init?.method || 'GET') !== 'GET'
  if (!isSave || init?.signal) return fetch(input, init)
  const keepalive = typeof init?.body === 'string' && init.body.length < 10_000
  return fetch(input, { ...init, keepalive, signal: AbortSignal.timeout?.(SAVE_LIMIT_MS) })
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, { auth: { storageKey: authStorageKey }, global: { fetch: fetchWithLimit } })
