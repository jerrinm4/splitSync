import type { SupabaseClient } from '@supabase/supabase-js'
import { createStore, del, set, values } from 'idb-keyval'
import type { OutboxEntry } from './operations'
import { SendError, sendOperation } from './send'

/** One name for the saved list, the lock, the messages between tabs and the wake-up call of the service worker. */
export const OUTBOX = 'splitsync-outbox'
const MAX_SERVER_FAILURES = 5

let opened: ReturnType<typeof createStore> | undefined
const store = () => opened ??= createStore(OUTBOX, 'entries')

export const readEntries = async () => (await values<OutboxEntry>(store())).sort((a, b) => a.order - b.order)
export const writeEntry = (entry: OutboxEntry) => set(entry.id, entry, store())
export const deleteEntry = (id: string) => del(id, store())

/** Sends one change and says what became of it: sent, refused, or still waiting because it did not get through. */
export async function attempt(entry: OutboxEntry, client: SupabaseClient): Promise<OutboxEntry> {
  try {
    await sendOperation(entry, client)
    return { ...entry, status: 'sent' }
  } catch (error) {
    const failure = error instanceof SendError ? error : new SendError(error instanceof Error ? error.message : 'The change could not be saved.', 'later', false, true)
    const attempts = entry.attempts + (failure.offline ? 0 : 1)
    if (failure.outcome === 'later' && attempts < MAX_SERVER_FAILURES) return { ...entry, attempts }
    return { ...entry, attempts, status: 'failed', error: failure.message, conflict: failure.conflict }
  }
}
