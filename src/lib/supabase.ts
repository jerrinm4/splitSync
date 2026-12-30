import { createClient } from '@supabase/supabase-js'
import { copiesLogin, loginStorage } from '@/lib/offline/login-storage'
import { authStorageKey, fetchWithLimit, supabaseKey, supabaseUrl } from '@/lib/supabase-settings'

// Preserve OAuth errors for the login screen before the auth client consumes the URL.
if (typeof window !== 'undefined' && window.location.hash.includes('error=')) {
  sessionStorage.setItem('auth_error_hash', window.location.hash)
  window.history.replaceState(null, '', window.location.pathname + window.location.search)
}

export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { storageKey: authStorageKey, ...(copiesLogin && { storage: loginStorage }) }, global: { fetch: fetchWithLimit },
})
