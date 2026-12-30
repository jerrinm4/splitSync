import type { Ref } from 'react'
import { Link } from '@tanstack/react-router'
import { Check, ChevronDown, LayoutGrid, Menu, Plus } from 'lucide-react'
import { EventKindIcon } from '@/components/events/EventKindPicker'
import { BrandMark } from '@/components/layout/BrandMark'
import { SyncButton } from '@/components/layout/SyncStatus'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { Trip } from '@/types/trip'

interface TopBarProps { trips: Trip[] | undefined; trip?: Trip; menuRef: Ref<HTMLButtonElement>; onMenu: () => void; onSync: () => void }

/** Phones only. The name of the event is also the way to another one. */
export function TopBar({ trips, trip, menuRef, onMenu, onSync }: TopBarProps) {
  return (
    <header className="z-30 shrink-0 border-b border-border bg-card md:hidden">
      <div aria-hidden="true" className="status-bar-space" />
      <div className="flex h-14 items-center gap-1 pl-1 pr-2">
        <Button ref={menuRef} variant="ghost" size="icon" aria-label="Open navigation" onClick={onMenu}><Menu className="!size-5" /></Button>
        <div className="flex min-w-0 flex-1">
          {trip ? (
            <DropdownMenu>
              <DropdownMenuTrigger aria-label={`Switch event, now ${trip.name}`} className="flex h-11 min-w-0 items-center gap-1.5 rounded-xl px-2 text-base font-bold tracking-tight transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <span className="truncate">{trip.name}</span><ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" collisionPadding={8} className="w-[min(20rem,calc(100vw-1rem))]">
                {trips?.map(({ id, name, kind }) => (
                  <DropdownMenuItem key={id} asChild>
                    <Link to="/trips/$tripId" params={{ tripId: id }}><EventKindIcon kind={kind} /><span className="min-w-0 flex-1 truncate">{name}</span>{id === trip.id && <Check aria-hidden="true" className="text-primary" />}</Link>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild><Link to="/trips" search={{ all: true }}><LayoutGrid aria-hidden="true" /> All events</Link></DropdownMenuItem>
                <DropdownMenuItem asChild><Link to="/trips/new"><Plus aria-hidden="true" /> New event</Link></DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : <span className="flex items-center gap-2 px-1 text-lg font-extrabold tracking-tight"><BrandMark className="h-7 w-7" /> SplitSync</span>}
        </div>
        <SyncButton onClick={onSync} />
      </div>
    </header>
  )
}
