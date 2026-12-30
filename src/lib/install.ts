import { useSyncExternalStore } from 'react'

/** Chrome, Edge and Samsung Internet offer this. Safari and Firefox do not. */
interface InstallEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

let offered: InstallEvent | undefined
const listeners = new Set<() => void>()
const change = (next: InstallEvent | undefined) => { offered = next; listeners.forEach(notify => notify()) }

export function watchInstall() {
  window.addEventListener('beforeinstallprompt', event => {
    // The browser's own banner would cover the tabs. The menu has a button for it instead.
    event.preventDefault()
    change(event as InstallEvent)
  })
  window.addEventListener('appinstalled', () => change(undefined))
}

export const isInstalled = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
/** iPads say they are Macs, but a Mac has no touch screen. */
const isApple = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

const current = (): 'button' | 'steps' | null => isInstalled() ? null : offered ? 'button' : isApple() ? 'steps' : null

/** How this browser can put the app on the home screen: with a button, with steps to follow (iPhone), or not at all. */
export const useInstall = () => useSyncExternalStore(notify => { listeners.add(notify); return () => { listeners.delete(notify) } }, current)

export async function install() {
  const event = offered
  if (!event) return
  await event.prompt()
  // It works only once; the browser offers a new one later if the person said no.
  change(undefined)
}
