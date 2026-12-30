import type { User } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { authStorageKey } from '@/lib/supabase-settings'

const USER_KEY = 'splitsync-user'

/** The last signed-in person, kept so saved trips open while the login cannot be renewed. */
export function savedUser(): User | null {
  try {
    // Supabase removes its own entry on a real sign-out, but keeps it when only the network failed.
    if (!localStorage.getItem(authStorageKey)) return null
    const user = JSON.parse(localStorage.getItem(USER_KEY) || 'null')
    return user?.id ? user as User : null
  } catch { return null }
}

export function saveUser(user: User | null) {
  try {
    if (user) localStorage.setItem(USER_KEY, JSON.stringify({ id: user.id, email: user.email }))
    else localStorage.removeItem(USER_KEY)
  } catch { /* Private browsing can refuse storage; the app still works online. */ }
}

export const lastUserId = (): string | null => {
  try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null')?.id ?? null } catch { return null }
}

/**
 * Without a valid login the server answers as if there were no trips at all.
 * Stopping here keeps that empty answer from replacing the trips saved on this device.
 */
export async function requireSession() {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('Your login could not be renewed. Check your connection and try again.')
  return session
}
