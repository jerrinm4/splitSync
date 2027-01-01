import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Outlet, useLocation, useMatches, useNavigate, useParams, useRouter } from '@tanstack/react-router'
import { EVENT_PAGE_FILES } from '@/app/event-page-files'
import { SideMenu } from '@/components/layout/SideMenu'
import { SyncSheet } from '@/components/layout/SyncSheet'
import { AddExpenseButton, TabBar } from '@/components/layout/TabBar'
import { TopBar } from '@/components/layout/TopBar'
import { ConfirmModal } from '@/components/ui/confirm-modal'
import { PullToRefresh, type RefreshResult } from '@/components/ui/pull-to-refresh'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { PageSkeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { useTrip } from '@/features/trips/hooks/useTrip'
import { useTripAccess } from '@/features/trips/hooks/useTripAccess'
import { useSaveTripsForOffline, useTrips } from '@/features/trips/hooks/useTrips'
import { useOnline } from '@/hooks/use-online'
import { useSyncToasts } from '@/hooks/use-sync-toasts'
import { loadQuietly } from '@/lib/app-update'
import { eventPageOf } from '@/lib/event-pages'
import { isInstalled } from '@/lib/install'
import { flushOutbox, useOutbox } from '@/lib/offline/outbox'
import { protectSavedData } from '@/lib/storage'
import { useTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'

/** Pages with their own button at the bottom, or where adding an expense is not what someone came for. */
const hasAddButton = (pathname: string) => !pathname.endsWith('/expenses/new') && !/\/expenses\/[^/]+\/edit$/.test(pathname) && !['settings', 'closing'].includes(eventPageOf(pathname))

const PRELOAD_AFTER_MS = 1500

export default function AppLayout() {
  const { user, loading, signOut } = useAuth()
  const { data: trips } = useTrips()
  useSaveTripsForOffline(trips)
  useTheme()
  const router = useRouter()
  const { pathname } = useLocation()
  // The address changes at once, but the old page stays until the new one is ready. What belongs to a page changes together with it.
  const shownPath = useMatches({ select: matches => matches.at(-1)?.pathname ?? '' })
  const { tripId } = useParams({ strict: false }) as { tripId?: string }
  const { data: trip } = useTrip(tripId ?? '')
  const access = useTripAccess(trip)
  const unsynced = useOutbox().length
  const online = useOnline()
  const mustKeep = isInstalled() || (!online && unsynced > 0)
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [menu, setMenu] = useState({ pathname, open: false })
  // A link in the menu closes it for good, so it does not open again on the way back to this page.
  if (menu.open && menu.pathname !== pathname) setMenu({ pathname, open: false })
  const [syncOpen, setSyncOpen] = useState(false)
  const [confirmSignOut, setConfirmSignOut] = useState(false)
  const mainRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLButtonElement>(null)

  useEffect(() => { if (tripId) localStorage.setItem('lastSelectedTrip', tripId) }, [tripId])
  // A new page starts at its top. Going back returns to where the page was left.
  const places = useRef(new Map<string | undefined, number>())
  const shownKey = useRef<string>(undefined)
  useLayoutEffect(() => {
    shownKey.current = router.latestLocation.state.__TSR_key
    mainRef.current?.scrollTo(0, places.current.get(shownKey.current) ?? 0)
  }, [router, shownPath])
  // The other pages of an event are loaded in a quiet moment, so the first visit to them does not wait.
  const inEvent = !!tripId
  useEffect(() => {
    if (!inEvent || !import.meta.env.PROD) return
    const timer = setTimeout(() => {
      if (navigator.onLine) for (const load of Object.values(EVENT_PAGE_FILES)) loadQuietly<unknown>(load).catch(() => { /* It is loaded again when it is opened. */ })
    }, PRELOAD_AFTER_MS)
    return () => clearTimeout(timer)
  }, [inEvent])
  useEffect(() => { if (mustKeep) void protectSavedData() }, [mustKeep])
  useEffect(() => { if (!loading && !user) void navigate({ to: '/login' }) }, [loading, user, navigate])

  const openSync = () => { setMenu({ pathname, open: false }); setSyncOpen(true) }
  useSyncToasts(openSync)

  if (loading || !user) return <div className="p-4"><PageSkeleton /></div>

  const refresh = async (): Promise<RefreshResult> => {
    if (!navigator.onLine) return 'offline'
    await flushOutbox()
    await queryClient.invalidateQueries()
    return queryClient.getQueryCache().findAll({ type: 'active' }).some(query => query.state.status === 'error') ? 'failed' : 'fresh'
  }
  const sideMenu = (
    <SideMenu trips={trips} tripId={tripId} email={user.email} onSync={openSync} onSignOut={() => { if (unsynced) setConfirmSignOut(true); else void signOut() }} />
  )
  const current = trip ?? trips?.find(item => item.id === tripId)
  // Without people there is nobody to split an expense between. The pages say to add them first.
  const addButton = !!trip?.trip_members.length && access.can('expenses.add') && hasAddButton(shownPath)

  return (
    <div className="flex h-dvh w-full">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[100] focus:rounded-xl focus:bg-card focus:p-3">Skip to main content</a>
      <aside aria-label="Event sidebar" className="my-3 ml-3 hidden w-64 shrink-0 flex-col overflow-hidden rounded-[1.75rem] border border-border bg-card/80 shadow-xl shadow-black/5 md:flex">{sideMenu}</aside>

      <Sheet open={menu.open} onOpenChange={open => setMenu({ pathname, open })}>
        <SheetContent onCloseAutoFocus={event => { event.preventDefault(); menuRef.current?.focus() }}>
          <SheetTitle className="sr-only">Event navigation</SheetTitle>
          <SheetDescription className="sr-only">Choose an event, open a page or manage your account.</SheetDescription>
          {sideMenu}
        </SheetContent>
      </Sheet>
      <SyncSheet open={syncOpen} onOpenChange={setSyncOpen} tripId={tripId} onRefresh={refresh} />
      <ConfirmModal
        isOpen={confirmSignOut}
        onClose={() => setConfirmSignOut(false)}
        onConfirm={signOut}
        title="Sign out and lose unsynced changes?"
        description={`${unsynced === 1 ? '1 change has' : `${unsynced} changes have`} not reached the server. Signing out deletes ${unsynced === 1 ? 'it' : 'them'} from this device.`}
        confirmLabel="Sign out anyway"
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar trips={trips} trip={current} menuRef={menuRef} onMenu={() => setMenu({ pathname, open: true })} onSync={openSync} />
        {/* Clipped at the sides: the letter slider waits beside the screen, and would make the whole page slide sideways. */}
        <main id="main-content" tabIndex={-1} className="relative z-0 flex min-h-0 flex-1 flex-col overflow-x-clip focus-visible:outline-none">
          <PullToRefresh onRefresh={refresh} onScroll={top => { places.current.set(shownKey.current, top) }} ref={mainRef}>
            {/* The space at the end keeps the last row of a page clear of the round Add button. */}
            <div className={cn('page mx-auto w-full max-w-6xl px-4 pb-6 pt-4 md:px-8 md:py-8', addButton && 'pb-24')}><Outlet /></div>
            {/* Lets the end of a page scroll above an open phone keyboard. */}
            <div aria-hidden="true" style={{ height: 'var(--keyboard-height, 0px)' }} />
          </PullToRefresh>
          {addButton && <AddExpenseButton tripId={trip.id} />}
        </main>
        {tripId && <TabBar tripId={tripId} page={eventPageOf(shownPath)} />}
      </div>
    </div>
  )
}
