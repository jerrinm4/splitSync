import { useSyncExternalStore } from 'react'
import { registerSW } from 'virtual:pwa-register'

type Status = 'idle' | 'checking' | 'downloading' | 'ready' | 'updating' | 'current' | 'failed'

const CHECK_EVERY_MS = 30 * 60_000
const CHECK_GAP_MS = 60_000
const RELOADED_KEY = 'splitsync-reloaded-at'

let status: Status = 'idle'
let registration: ServiceWorkerRegistration | undefined
let activate: (() => Promise<void>) | undefined
let lastCheck = 0
let touched = false
const listeners = new Set<() => void>()

function setStatus(next: Status) {
  status = next
  listeners.forEach(notify => notify())
}

export const useUpdateStatus = () => useSyncExternalStore(
  notify => { listeners.add(notify); return () => { listeners.delete(notify) } },
  () => status,
)

/** Stops a broken release from reloading the app again and again. */
const reloadedRecently = () => { try { return Date.now() - Number(sessionStorage.getItem(RELOADED_KEY)) < 60_000 } catch { return true } }
const rememberReload = () => { try { sessionStorage.setItem(RELOADED_KEY, String(Date.now())) } catch { /* Storage is blocked. */ } }

/** Switches to the downloaded version. The page reloads by itself; waiting offline changes are kept. */
export async function applyUpdate() {
  rememberReload()
  setStatus('updating')
  // Another open tab may have switched already, so only the reload is left.
  if (!registration?.waiting) { window.location.reload(); return }
  navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true })
  await activate?.()
}

/** An installed app can stay open for days, so it has to ask for new versions itself. */
export async function checkForUpdate(manual = false) {
  if (status === 'ready' || status === 'updating') return
  if (!registration || !navigator.onLine) { if (manual) setStatus('failed'); return }
  if (!manual && Date.now() - lastCheck < CHECK_GAP_MS) return
  lastCheck = Date.now()
  if (manual) setStatus('checking')
  try {
    await registration.update()
    if (registration.installing || registration.waiting) { setStatus('downloading'); watchDownload(registration.installing) }
    // The status may have become "ready" while waiting for the answer.
    else if (currentStatus() === 'checking') setStatus('current')
  } catch {
    if (manual) setStatus('failed')
  }
}
const currentStatus = (): Status => status

/** Right after a release some files may not be there yet. The version in use stays, and the next check tries again. */
function watchDownload(worker: ServiceWorker | null) {
  worker?.addEventListener('statechange', () => { if (worker.state === 'redundant' && status === 'downloading') setStatus('failed') })
}

let quietLoads = 0
/** For parts the page can do without, such as messages. When they cannot be loaded, the page is not reloaded: something may be typed on it. */
export async function loadQuietly<T>(load: () => Promise<T>): Promise<T> {
  quietLoads += 1
  try { return await load() } finally { quietLoads -= 1 }
}

let started = false
export function startUpdates() {
  if (started) return
  started = true
  // Until the person touches the page there is nothing typed that a reload could lose.
  for (const event of ['pointerdown', 'keydown', 'wheel'] as const) window.addEventListener(event, () => { touched = true }, { once: true, capture: true, passive: true })

  activate = registerSW({
    immediate: true,
    onNeedRefresh() {
      if (!touched && !reloadedRecently()) void applyUpdate()
      else setStatus('ready')
    },
    // Another tab switched to the new version. Something may be typed here, so ask first.
    onNeedReload() {
      if (status === 'updating' || !touched) window.location.reload()
      else setStatus('ready')
    },
    onRegisteredSW(_url, result) {
      registration = result
      lastCheck = Date.now()
      setInterval(() => { void checkForUpdate() }, CHECK_EVERY_MS)
      window.addEventListener('online', () => { void checkForUpdate() })
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void checkForUpdate() })
    },
    onRegisterError(error) { console.error('Service worker registration failed', error) },
  })

  // A page file from an older version is gone from the server: reload to get the current one.
  window.addEventListener('vite:preloadError', event => {
    if (quietLoads || !navigator.onLine || reloadedRecently()) return
    event.preventDefault()
    rememberReload()
    window.location.reload()
  })
}
