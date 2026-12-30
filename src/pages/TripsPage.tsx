import { useEffect } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { format } from 'date-fns'
import { CalendarPlus, ChevronRight, Plus } from 'lucide-react'
import { EventKindIcon } from '@/components/events/EventKindPicker'
import { LoadError } from '@/components/layout/LoadError'
import { PendingBadge } from '@/components/layout/SyncStatus'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { PageHeader } from '@/components/ui/page-header'
import { PageSkeleton } from '@/components/ui/skeleton'
import { useSavedTrips, useTrips } from '@/features/trips/hooks/useTrips'
import { calculateWalletBalance } from '@/lib/balances'
import { eventKind } from '@/lib/event-kinds'
import { activeExpenses, isEstimated, totalOf } from '@/lib/expense-list'
import { formatMoney } from '@/lib/money'
import type { Trip, TripDetails } from '@/types/trip'

/** The amounts come from the copy saved on this device. They are left out until there is one. */
function EventCard({ trip, details }: { trip: Trip; details?: TripDetails }) {
  const people = details?.trip_members.length
  const figures = details && [
    { label: 'Spent', amount: totalOf(activeExpenses(details.expenses).filter(expense => !isEstimated(expense))) },
    { label: 'In the wallet', amount: calculateWalletBalance(details.expenses, details.fund_transactions) },
  ]
  return (
    <Link to="/trips/$tripId" params={{ tripId: trip.id }} className="flex h-full flex-col gap-4 rounded-2xl border border-border bg-card p-4 transition-colors hover:border-primary/60 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <span className="flex items-center gap-3">
        <span aria-hidden="true" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary"><EventKindIcon kind={trip.kind} className="h-5 w-5" /></span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 font-bold leading-snug">{trip.name}</span>
          <span className="block text-xs text-muted-foreground">{[eventKind(trip.kind).label, people !== undefined && `${people} ${people === 1 ? 'person' : 'people'}`, format(new Date(trip.created_at), 'd MMM yyyy')].filter(Boolean).join(' · ')}</span>
        </span>
        <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
      </span>
      {trip.pending && <span className="flex"><PendingBadge show>Not sent yet</PendingBadge></span>}
      {figures && <span className="mt-auto flex gap-8 border-t border-border pt-3">
        {figures.map(({ label, amount }) => <span key={label}><span className="block text-xs text-muted-foreground">{label}</span> <span className="block font-bold tabular-nums">{formatMoney(amount, trip.currency)}</span></span>)}
      </span>}
    </Link>
  )
}

export default function TripsPage() {
  const { data: trips, isLoading, error, refetch } = useTrips()
  const saved = useSavedTrips(trips)
  const navigate = useNavigate()

  // Opening the app goes straight to the event used last, or to a new expense in it from the shortcut on the
  // home screen icon. The menu asks for the whole list.
  useEffect(() => {
    const search = new URLSearchParams(window.location.search)
    if (search.get('all')) return
    const lastTrip = localStorage.getItem('lastSelectedTrip')
    if (lastTrip) void navigate({ to: search.get('add') ? '/trips/$tripId/expenses/new' : '/trips/$tripId', params: { tripId: lastTrip }, replace: true })
  }, [navigate])

  if (isLoading) return <PageSkeleton />
  if (error || !trips) return <LoadError retry={refetch} />

  return (
    <div className="space-y-4">
      <PageHeader title="My events"><Button asChild><Link to="/trips/new"><Plus /> New event</Link></Button></PageHeader>
      {!trips.length
        ? <EmptyState icon={CalendarPlus} title="No events yet" action={<Button asChild size="lg"><Link to="/trips/new">Create event</Link></Button>}>Create one for a trip, a party, a wedding, a gift or your home.</EmptyState>
        : <ul className="grid gap-3 sm:grid-cols-2 md:gap-4 xl:grid-cols-3">{trips.map(trip => <li key={trip.id}><EventCard trip={trip} details={saved.get(trip.id)} /></li>)}</ul>}
    </div>
  )
}
