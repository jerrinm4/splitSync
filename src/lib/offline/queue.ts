import type { SupabaseClient } from '@supabase/supabase-js'
import { createStore, delMany, setMany, values } from 'idb-keyval'
import type { OutboxEntry } from './operations'
import { SendError, sendOperation } from './send'
import { packFile, unpackFile, type StoredFile } from './stored-file'

/** One name for the saved list, the lock, the messages between tabs and the wake-up call of the service worker. */
export const OUTBOX = 'splitsync-outbox'
const MAX_SERVER_FAILURES = 5

let opened: ReturnType<typeof createStore> | undefined
const store = () => opened ??= createStore(OUTBOX, 'entries')

/** The same change with its photo in another form. */
const withPhoto = (entry: OutboxEntry, file: Blob | StoredFile) =>
  ({ ...entry, operation: { ...entry.operation, receipt: { ...photoOf(entry), file } } }) as OutboxEntry
const photoOf = ({ operation }: OutboxEntry) => 'receipt' in operation ? operation.receipt : undefined

export const readEntries = async () => (await values<OutboxEntry>(store())).map(entry => {
  const photo = photoOf(entry)
  return photo ? withPhoto(entry, unpackFile(photo.file)) : entry
}).sort((a, b) => a.order - b.order)
/** In one step, so either all of them are saved or none. */
export async function writeEntries(entries: OutboxEntry[]) {
  const write = (list: OutboxEntry[]) => setMany(list.map(entry => [entry.id, entry]), store())
  try { await write(entries) } catch (error) {
    if (!entries.some(photoOf)) throw error
    await write(await Promise.all(entries.map(async entry => {
      const photo = photoOf(entry)
      return photo ? withPhoto(entry, await packFile(photo.file)) : entry
    })))
  }
}
export const deleteEntries = (ids: string[]) => delMany(ids, store())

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
