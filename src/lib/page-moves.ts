import { EVENT_PAGES, eventPageOf } from './event-pages'

/** How one page follows another: beside it like the tabs, on top of it (one person, one event), as a form from below, or without a direction. */
export type PageMove = 'next' | 'previous' | 'open' | 'close' | 'up' | 'down' | 'fade'

const parts = (pathname: string) => pathname.split('/').filter(Boolean)
const isForm = (pathname: string) => /\/(new|edit)$/.test(pathname)
/** The list of events, the pages of one event, and one thing on such a page. */
const depthOf = (pathname: string) => { const { length } = parts(pathname); return length < 2 ? 0 : length < 4 ? 1 : 2 }
const placeOf = (pathname: string) => EVENT_PAGES.findIndex(({ page }) => page === eventPageOf(pathname))

export function pageMove(from: string, to: string): PageMove {
  if (isForm(to)) return isForm(from) ? 'fade' : 'up'
  if (isForm(from)) return 'down'
  const deeper = depthOf(to) - depthOf(from)
  if (deeper) return deeper > 0 ? 'open' : 'close'
  if (parts(from)[1] !== parts(to)[1]) return 'fade'
  const further = placeOf(to) - placeOf(from)
  return further ? further > 0 ? 'next' : 'previous' : 'fade'
}

let movedByPhone = false
// An iPhone already slides the page along with the finger when someone swipes back. Doing it again would look like a jump.
if (typeof window !== 'undefined') window.addEventListener('popstate', event => { movedByPhone = 'hasUAVisualTransition' in event && event.hasUAVisualTransition === true })

/** The animation for a page change, or false for none. */
export function pageTransition({ fromLocation, toLocation, pathChanged }: { fromLocation?: { pathname: string }; toLocation: { pathname: string }; pathChanged: boolean }): PageMove[] | false {
  const already = movedByPhone
  movedByPhone = false
  if (already || !fromLocation || !pathChanged || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false
  // The menu or a pop-up is on top. It closes with a movement of its own.
  if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return false
  return [pageMove(fromLocation.pathname, toLocation.pathname)]
}

/** Browsers without this change pages at once, with the soft start in src/index.css. */
export const hasPageTransitions = typeof document !== 'undefined' && 'startViewTransition' in document && CSS.supports('selector(:active-view-transition-type(a))')
