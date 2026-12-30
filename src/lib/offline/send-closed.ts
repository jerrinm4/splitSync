import { isAuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js'
import { activeEntries, isHeld } from './operations'
import { attempt, OUTBOX, readEntries, writeEntries } from './queue'

/**
 * Sends what is waiting while no page is open. An error makes the browser try again later.
 * Sent changes stay in the list, marked as sent, until the app opens and adds them to its saved copy. Otherwise they would be missing there without internet.
 */
export async function sendWhileClosed(client: SupabaseClient) {
  const { data: { session }, error } = await client.auth.getSession()
  if (!session) {
    if (isAuthRetryableFetchError(error)) throw error
    // Signed out. The app asks to sign in and sends the changes after that.
    return
  }
  try {
    for (;;) {
      const entry = activeEntries((await readEntries()).filter(item => item.userId === session.user.id))[0]
      if (!entry) return
      if (isHeld(entry)) { await new Promise(done => setTimeout(done, entry.sendAfter! - Date.now() + 50)); continue }
      const result = await attempt(entry, client)
      await writeEntries([result])
      if (result.status === 'pending') throw new Error('The change did not get through yet')
    }
  } finally { new BroadcastChannel(OUTBOX).postMessage('changed') }
}
