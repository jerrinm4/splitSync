import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister'
import { onlineManager, QueryClient } from '@tanstack/react-query'
import type { PersistQueryClientOptions } from '@tanstack/react-query-persist-client'
import { createStore, del, get, set } from 'idb-keyval'
import { forgetDrafts } from '@/lib/draft-storage'
import { supabase } from '@/lib/supabase'
import { startOutbox } from './outbox'
import { lastUserId, saveUser } from './session'

// Receipt links expire and shared-link keys hold the PIN, so neither is ever saved.
export const SAVED_QUERIES = new Set(['trips', 'trip-admins', 'trip-owner', 'trip-upi', 'audit_logs'])

export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, gcTime: Infinity } },
})

let openedStore: ReturnType<typeof createStore> | undefined
const store = () => openedStore ??= createStore('splitsync-cache', 'queries')
const persister = createAsyncStoragePersister({
  key: 'queries',
  // Some private windows block storage. The app then works online only, so these never throw.
  storage: {
    getItem: async key => { try { return await get<string>(key, store()) } catch { return undefined } },
    setItem: async (key, value: string) => { try { await set(key, value, store()) } catch (error) { console.error('Trips could not be saved on this device', error) } },
    removeItem: async key => { try { await del(key, store()) } catch { /* Nothing was saved. */ } },
  },
})

export const persistOptions: Omit<PersistQueryClientOptions, 'queryClient'> = {
  persister,
  maxAge: Infinity,
  buster: 'v1',
  dehydrateOptions: {
    // A failed refresh keeps the last good data, so save that too.
    shouldDehydrateQuery: query => query.state.data !== undefined && SAVED_QUERIES.has(String(query.queryKey[0])),
    shouldDehydrateMutation: () => false,
  },
}

/** Removes every saved trip and unfinished expense from this device. */
export async function clearSavedTrips() {
  queryClient.clear()
  await forgetDrafts()
  await persister.removeClient()
}

let finishRestoring = () => {}
const restored = new Promise<void>(resolve => { finishRestoring = resolve })
/** The saved trips are loaded, or could not be. */
export const savedTripsRestored = () => finishRestoring()

let started = false
export function startOffline() {
  if (started) return
  started = true
  onlineManager.setOnline(navigator.onLine)
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT') {
      saveUser(null)
      void clearSavedTrips()
    } else if (session) {
      const previous = lastUserId()
      if (previous && previous !== session.user.id) void clearSavedTrips()
      saveUser(session.user)
    }
  })
  void startOutbox(queryClient, restored)
}
