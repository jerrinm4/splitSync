import { createClient } from '@supabase/supabase-js'
import { clientsClaim } from 'workbox-core'
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { loginCopy } from './lib/offline/login-copy'
import { activeEntries } from './lib/offline/operations'
import { OUTBOX, readEntries } from './lib/offline/queue'
import { sendWhileClosed } from './lib/offline/send-closed'
import { authStorageKey, fetchWithLimit, supabaseKey, supabaseUrl } from './lib/supabase-settings'

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: Parameters<typeof precacheAndRoute>[0] }

// The new version waits until the person agrees, or until nothing on the page can be lost. See src/lib/app-update.ts.
self.addEventListener('message', event => { if (event.data?.type === 'SKIP_WAITING') void self.skipWaiting() })
// Pages opened before the first install also need the saved files when the connection drops.
clientsClaim()
precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html')))

const LOCK_WAIT_MS = 20_000
const WATCH_MS = 20_000
const LOOK_AGAIN_MS = 1000

async function sendWaiting() {
  const end = Date.now() + WATCH_MS
  for (;;) {
    if (!activeEntries(await readEntries()).length) return
    const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    // One in the background may be paused by the phone.
    if (!pages.some(page => page.visibilityState === 'visible')) break
    // A page on the screen sends its own changes. It can be closed before it is done, so this watches it for a while. When it fails, the page asks again.
    if (Date.now() > end) return
    await new Promise(done => setTimeout(done, LOOK_AGAIN_MS))
  }
  await navigator.locks.request(OUTBOX, { signal: AbortSignal.timeout(LOCK_WAIT_MS) }, () => sendWhileClosed(
    createClient(supabaseUrl, supabaseKey, { auth: { storage: loginCopy, storageKey: authStorageKey, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: fetchWithLimit } }),
  ))
}

/** Chrome and Edge call this when there is internet again, also after the app is closed. TypeScript does not know it. */
interface SyncEvent extends ExtendableEvent { tag: string }
self.addEventListener('sync' as 'activate', event => {
  if ((event as SyncEvent).tag === OUTBOX) event.waitUntil(sendWaiting())
})
