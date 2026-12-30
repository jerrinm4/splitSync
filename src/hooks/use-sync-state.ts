import { useOnline } from '@/hooks/use-online'
import { activeEntries } from '@/lib/offline/operations'
import { useOutbox, useSaveDelayed } from '@/lib/offline/outbox'

/** `sending` is a normal save on its way. `waiting` means there is internet, but the changes do not get through. */
export type SyncState = 'saved' | 'sending' | 'waiting' | 'offline' | 'attention'

export function useSyncState() {
  const online = useOnline()
  const entries = useOutbox()
  const delayed = useSaveDelayed()
  const failed = entries.filter(entry => entry.status === 'failed').length
  // Changes behind a refused one are not on their way; they go when the person has decided.
  const waiting = activeEntries(entries).length
  const state: SyncState = failed ? 'attention' : !online ? 'offline' : !waiting ? 'saved' : delayed ? 'waiting' : 'sending'
  return { state, online, entries, failed, waiting }
}
