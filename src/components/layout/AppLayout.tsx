import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Outlet, useLocation, useNavigate, useParams } from '@tanstack/react-router'
import { SideMenu } from '@/components/layout/SideMenu'
import { SyncSheet } from '@/components/layout/SyncSheet'
import { SyncStatus } from '@/components/layout/SyncStatus'
import { AddExpenseButton, TabBar } from '@/components/layout/TabBar'
import { TopBar } from '@/components/layout/TopBar'
import { ConfirmModal } from '@/components/ui/confirm-modal'
import { PullToRefresh } from '@/components/ui/pull-to-refresh'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { PageSkeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { useTrip } from '@/features/trips/hooks/useTrip'
import { useTripAccess } from '@/features/trips/hooks/useTripAccess'
import { useSaveTripsForOffline, useTrips } from '@/features/trips/hooks/useTrips'
import { useOnline } from '@/hooks/use-online'
import { eventPageOf } from '@/lib/event-pages'
import { isInstalled } from '@/lib/install'
import { flushOutbox, useOutbox } from '@/lib/offline/outbox'
import { protectSavedData } from '@/lib/storage'
import { useTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'

/** Pages with their own button at the bottom, or where adding an expense is not what someone came for. */
const hasAddButton = (pathname: string) => !pathname.endsWith('/expenses/new') && !/\/expenses\/[^/]+\/edit$/.test(pathname) && eventPageOf(pathname) !== 'settings'

export default function AppLayout() {
  const { user, loading, signOut } = useAuth()
  const { data: trips } = useTrips()
  useSaveTripsForOffline(trips)
  useTheme()
  const { pathname } = useLocation()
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
  useEffect(() => { mainRef.current?.scrollTo(0, 0) }, [pathname])
  useEffect(() => { if (mustKeep) void protectSavedData() }, [mustKeep])
  useEffect(() => { if (!loading && !user) void navigate({ to: '/login' }) }, [loading, user, navigate])

  if (loading || !user) return <div className="p-4"><PageSkeleton /></div>

  const refresh = async () => {
    await flushOutbox()
    await queryClient.invalidateQueries()
  }
  const openSync = () => { setMenu({ pathname, open: false }); setSyncOpen(true) }
  const sideMenu = (
    <SideMenu trips={trips} tripId={tripId} email={user.email} onSync={openSync} onSignOut={() => { if (unsynced) setConfirmSignOut(true); else void signOut() }} />
  )
  const current = trip ?? trips?.find(item => item.id === tripId)
  // Without people there is nobody to split an expense between. The pages say to add them first.
  const addButton = !!trip?.trip_members.length && access.can('expenses.add') && hasAddButton(pathname)

  return (
    <div className="flex h-dvh w-full bg-background">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[100] focus:rounded-xl focus:bg-card focus:p-3">Skip to main content</a>
      <aside aria-label="Event sidebar" className="hidden w-64 shrink-0 flex-col border-r border-border bg-card md:flex">{sideMenu}</aside>

      <Sheet open={menu.open} onOpenChange={open => setMenu({ pathname, open })}>
        <SheetContent side="left" className="flex w-[min(85vw,320px)] flex-col gap-0 p-0 pt-[env(safe-area-inset-top)]" onCloseAutoFocus={event => { event.preventDefault(); menuRef.current?.focus() }}>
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
        <SyncStatus onReview={openSync} />
        <main id="main-content" tabIndex={-1} className="relative z-0 flex min-h-0 flex-1 flex-col focus-visible:outline-none">
          <PullToRefresh onRefresh={refresh} ref={mainRef}>
            {/* The space at the end keeps the last row of a page clear of the round Add button. */}
            <div className={cn('mx-auto w-full max-w-6xl px-4 pb-6 pt-4 md:px-8 md:py-8', addButton && 'pb-24')}><Outlet /></div>
            {/* Lets the end of a page scroll above an open phone keyboard. */}
            <div aria-hidden="true" style={{ height: 'var(--keyboard-height, 0px)' }} />
          </PullToRefresh>
          {addButton && <AddExpenseButton tripId={trip.id} />}
        </main>
        {tripId && <TabBar tripId={tripId} />}
      </div>
    </div>
  )
}
