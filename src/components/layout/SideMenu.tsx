import { Link, useLocation } from '@tanstack/react-router'
import { LayoutGrid, LogOut, Plus } from 'lucide-react'
import { EventKindIcon } from '@/components/events/EventKindPicker'
import { BrandMark } from '@/components/layout/BrandMark'
import { InstallButton } from '@/components/layout/InstallButton'
import { SyncButton } from '@/components/layout/SyncStatus'
import { ThemeMenu } from '@/components/layout/ThemeMenu'
import { AppVersion } from '@/components/layout/UpdatePrompt'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { EVENT_PAGES, eventPageOf } from '@/lib/event-pages'
import { cn } from '@/lib/utils'
import type { Trip } from '@/types/trip'

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring'
const ROW = `flex min-h-12 items-center gap-3 rounded-2xl px-3 text-sm font-medium transition-colors md:min-h-10 ${FOCUS}`
const row = (active: boolean) => cn(ROW, active ? 'bg-primary/15 font-semibold text-primary' : 'text-muted-foreground hover:bg-foreground/5 hover:text-foreground')
const ICON_BOX = 'grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-foreground/5 md:h-7 md:w-7 [&_svg]:h-4 [&_svg]:w-4'

interface SideMenuProps { trips: Trip[] | undefined; tripId?: string; email?: string; onSync: () => void; onSignOut: () => void }

/** The open event with its pages: large tiles for thumbs on phones, a plain list where a mouse is used. */
function OpenEvent({ trip, page }: { trip: Trip; page: string }) {
  return (
    <section aria-label="Open event" className="rounded-3xl border border-primary/20 bg-primary/5 p-2">
      <Link to="/trips/$tripId" params={{ tripId: trip.id }} activeOptions={{ exact: true }} className={cn(ROW, 'px-2 text-base font-bold md:text-sm')}>
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary md:h-8 md:w-8"><EventKindIcon kind={trip.kind} className="h-4 w-4" /></span><span className="truncate">{trip.name}</span>
      </Link>
      <ul className="mt-1 grid grid-cols-3 gap-1.5 md:grid-cols-1 md:gap-0.5">
        {EVENT_PAGES.map(({ to, page: id, label, icon: Icon }) => (
          <li key={to}>
            <Link to={to} params={{ tripId: trip.id }} activeOptions={{ exact: !id }} className={cn(
              'flex h-[4.25rem] flex-col items-center justify-center gap-1.5 rounded-2xl text-xs font-semibold transition-colors md:h-10 md:flex-row md:justify-start md:gap-3 md:px-3.5 md:text-sm md:font-medium', FOCUS,
              page === id ? 'bg-primary text-primary-foreground shadow-lg shadow-primary/20 md:font-semibold' : 'bg-foreground/5 text-foreground hover:bg-foreground/10 md:bg-transparent md:text-muted-foreground md:hover:text-foreground',
            )}><Icon aria-hidden="true" className="h-5 w-5 shrink-0 md:h-4 md:w-4" />{label}</Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The whole menu, used as the sidebar on large screens and as the floating menu on phones. */
export function SideMenu({ trips, tripId, email, onSync, onSignOut }: SideMenuProps) {
  const { pathname } = useLocation()
  const open = trips?.find(trip => trip.id === tripId)
  const others = trips?.filter(trip => trip.id !== tripId) ?? []
  return (
    <>
      <div className="flex h-16 shrink-0 items-center gap-2.5 px-5"><BrandMark /><span className="text-xl font-black tracking-tight">SplitSync</span></div>
      <nav aria-label="Events and pages" className="menu-rows flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 pb-4">
        {open && <OpenEvent trip={open} page={eventPageOf(pathname)} />}
        {others.length > 0 && (
          <section aria-labelledby="other-events">
            <h2 id="other-events" className="px-3 pb-1 pt-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{open ? 'Other events' : 'Your events'}</h2>
            <ul>
              {others.map(trip => (
                <li key={trip.id}><Link to="/trips/$tripId" params={{ tripId: trip.id }} className={row(false)}><span className={ICON_BOX}><EventKindIcon kind={trip.kind} /></span><span className="truncate">{trip.name}</span></Link></li>
              ))}
            </ul>
          </section>
        )}
        <div>
          <Link to="/trips/new" className={row(pathname === '/trips/new')}><span className={ICON_BOX}><Plus aria-hidden="true" /></span> New event</Link>
          <Link to="/trips" search={{ all: true }} className={row(pathname === '/trips')}><span className={ICON_BOX}><LayoutGrid aria-hidden="true" /></span> All events</Link>
          <SyncButton wide onClick={onSync} className={cn(row(false), 'w-full')} iconClassName={ICON_BOX} />
        </div>
      </nav>
      <div className="menu-foot shrink-0 space-y-1 border-t border-border bg-foreground/[0.03] px-3 pb-2 pt-2">
        <InstallButton />
        <div className="flex items-center gap-2 pl-1">
          {email && <Avatar name={email} className="h-9 w-9" />}
          <span className="min-w-0 flex-1 truncate text-sm font-medium" title={email}>{email}</span>
          <span className="flex"><ThemeMenu /><Button variant="ghost" size="icon" aria-label="Sign out" className="text-negative" onClick={onSignOut}><LogOut /></Button></span>
        </div>
        <AppVersion />
      </div>
    </>
  )
}
