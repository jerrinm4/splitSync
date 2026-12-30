import { useSyncExternalStore } from 'react'
import { loadQuietly } from '@/lib/app-update'

export interface ToastAction { label: string; onClick: () => void; /** The less important of two. */ quiet?: boolean }
export interface ToastOptions {
  title: string
  description?: string
  /** default: it worked. destructive: it did not. info: good to know. loading: it is on its way. */
  variant?: 'default' | 'destructive' | 'info' | 'loading'
  actions?: ToastAction[]
  /** In milliseconds. `null` stays until it is answered, swiped away or hidden. */
  duration?: number | null
  /** The page says it too, so it does not take the place of an Undo button. */
  minor?: boolean
  /** A new message takes the place of the last one with the same id, so without an id there is only one at a time. */
  id?: string
}

// The animated part is loaded after the first page is on the screen, so the app does not open slower.
let loading: Promise<typeof import('@/components/ui/show-toast')> | undefined
/** One load for all of them, so what comes later is also done later. Hiding a message could otherwise overtake showing it. */
export const loadToasts = () => loading ??= loadQuietly(() => import('@/components/ui/show-toast')).catch(error => { loading = undefined; throw error })

let spoken = { text: '', count: 0 }
const listeners = new Set<() => void>()

/** For screen readers. It is always on the page, because a message box that appears together with its text is often not read out. */
export const useSpokenToast = () => useSyncExternalStore(notify => { listeners.add(notify); return () => { listeners.delete(notify) } }, () => spoken)

export function toast(options: ToastOptions) {
  spoken = { text: [options.title, options.description].filter(Boolean).join('. '), count: spoken.count + 1 }
  listeners.forEach(notify => notify())
  loadToasts().then(({ showToast }) => showToast(options)).catch(() => { /* No internet and never loaded before. The text above was still read out. */ })
}

export function hideToast(id: string) {
  loadToasts().then(({ dismissToast }) => dismissToast(id)).catch(() => {})
}

const UNDO_SHOWN_MS = 6000
/** Says what was deleted, with a button to take it back. */
export function toastWithUndo(title: string, description: string | undefined, undo: () => Promise<boolean>) {
  toast({ title, description, duration: UNDO_SHOWN_MS, actions: [{
    label: 'Undo',
    onClick: () => {
      void undo().then(done => toast(done ? { title: 'Brought back', description } : { title: 'Too late to undo', description: 'It was already deleted.', variant: 'info' }))
    },
  }] })
}

export const useToast = () => ({ toast })
