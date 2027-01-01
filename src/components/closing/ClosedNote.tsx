import { Link } from '@tanstack/react-router'
import { ChevronRight, Lock } from 'lucide-react'
import { closedText } from '@/lib/closing'
import type { TripDetails } from '@/types/trip'

/** On the pages where something cannot be changed any more. Opens the closing sheet, where the event can be opened again. */
export function ClosedNote({ trip }: { trip: Pick<TripDetails, 'id' | 'closed_at'> }) {
  if (!trip.closed_at) return null
  return (
    <Link to="/trips/$tripId/closing" params={{ tripId: trip.id }} className="flex min-h-11 items-center gap-3 rounded-2xl border border-border bg-card px-4 py-2.5 text-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <Lock aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
      <span className="min-w-0 flex-1"><strong>{closedText(trip.closed_at)}.</strong> <span className="text-muted-foreground">Expenses cannot change. See the closing sheet.</span></span>
      <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
    </Link>
  )
}
