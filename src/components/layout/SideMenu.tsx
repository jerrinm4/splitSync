import { Link, useLocation } from '@tanstack/react-router'
import { LayoutGrid, LogOut, Plus } from 'lucide-react'
import { EventKindIcon } from '@/components/events/EventKindPicker'
import { BrandMark } from '@/components/layout/BrandMark'
import { InstallButton } from '@/components/layout/InstallButton'
import { SyncButton } from '@/components/layout/SyncStatus'
import { ThemeMenu } from '@/components/layout/ThemeMenu'
import { AppVersion } from '@/components/layout/UpdatePrompt'
import { Button } from '@/components/ui/button'
import { EVENT_PAGES, eventPageOf } from '@/lib/event-pages'
import { cn } from '@/lib/utils'
import type { Trip } from '@/types/trip'

const ROW = 'flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-9'
const row = (active: boolean) => cn(ROW, active ? 'bg-primary/15 font-semibold text-primary' : 'text-muted-foreground hover:bg-accent hover:text-foreground')

interface SideMenuProps { trips: Trip[] | undefined; tripId?: string; email?: string; onSync: () => void; onSignOut: () => void }

/** The whole menu, used as the sidebar on large screens and as the pop-out menu on phones. */
export function SideMenu({ trips, tripId, email, onSync, onSignOut }: SideMenuProps) {
  const { pathname } = useLocation()
  const page = eventPageOf(pathname)
  return (
    <>
      <div className="flex h-16 shrink-0 items-center gap-2.5 px-4"><BrandMark /><span className="text-xl font-extrabold tracking-tight">SplitSync</span></div>
      <div className="px-3 pb-2"><SyncButton wide onClick={onSync} /></div>
      <nav aria-label="Events and pages" className="flex-1 space-y-4 overflow-y-auto px-3 pb-4">
        <div>
          <Link to="/trips" search={{ all: true }} className={row(pathname === '/trips')}><LayoutGrid aria-hidden="true" className="h-4 w-4 shrink-0" /> All events</Link>
          <Link to="/trips/new" className={row(pathname === '/trips/new')}><Plus aria-hidden="true" className="h-4 w-4 shrink-0" /> New event</Link>
        </div>
        {!!trips?.length && (
          <div>
            <h2 className="px-3 pb-1 text-xs font-semibold text-muted-foreground">Your events</h2>
            <ul className="space-y-0.5">
              {trips.map(trip => (
                <li key={trip.id}>
                  <Link to="/trips/$tripId" params={{ tripId: trip.id }} activeOptions={{ exact: true }} className={cn(ROW, trip.id === tripId ? 'font-bold text-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground')}>
                    <EventKindIcon kind={trip.kind} className="h-4 w-4 shrink-0" /><span className="truncate">{trip.name}</span>
                  </Link>
                  {trip.id === tripId && (
                    <ul className="mb-1 ml-5 space-y-0.5 border-l border-border pl-2">
                      {EVENT_PAGES.map(({ to, page: id, label, icon: Icon }) => (
                        <li key={to}><Link to={to} params={{ tripId: trip.id }} activeOptions={{ exact: !id }} className={row(page === id)}><Icon aria-hidden="true" className="h-4 w-4 shrink-0" />{label}</Link></li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </nav>
      <div className="shrink-0 space-y-1 border-t border-border px-3 pb-[calc(0.375rem+env(safe-area-inset-bottom))] pt-1.5">
        <InstallButton />
        <div className="flex items-center">
          <span className="min-w-0 flex-1 truncate px-1 text-sm" title={email}>{email}</span>
          <ThemeMenu />
          <Button variant="ghost" size="icon" aria-label="Sign out" className="text-negative" onClick={onSignOut}><LogOut /></Button>
        </div>
        <AppVersion />
      </div>
    </>
  )
}
