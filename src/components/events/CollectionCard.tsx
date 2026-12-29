import { useMemo } from 'react'
import { Link } from '@tanstack/react-router'
import { HandCoins } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { calculateMemberBalances } from '@/lib/balances'
import { collectionTotals } from '@/lib/expected'
import { formatMoney } from '@/lib/money'
import type { TripDetails } from '@/types/trip'

/** How much of the expected money has come in. Hidden for events that have no amount per person. */
export function CollectionCard({ trip }: { trip: TripDetails }) {
  const { expected, collected, left, lines } = useMemo(() => collectionTotals(trip, calculateMemberBalances(trip.trip_members, trip.expenses, trip.fund_transactions)), [trip])
  if (!lines.length) return null
  const money = (paise: number) => formatMoney(paise, trip.currency)
  const percent = expected > 0 ? Math.min(Math.max(Math.round(collected / expected * 100), 0), 100) : 0

  return (
    <section aria-labelledby="to-collect" className="space-y-4 rounded-2xl border border-border bg-card p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 id="to-collect" className="flex items-center gap-2 text-lg font-bold tracking-tight"><HandCoins className="h-5 w-5 text-primary" /> To collect</h2>
        <Button asChild variant="link" size="sm" className="px-0"><Link to="/trips/$tripId/members" params={{ tripId: trip.id }}>See who has paid</Link></Button>
      </div>
      {expected > 0
        ? <div className="space-y-2">
            <p className="text-sm text-foreground"><strong className="text-xl">{money(collected)}</strong> of {money(expected)} · {left > 0 ? `${money(left)} left` : 'all paid'}</p>
            <div aria-hidden className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} /></div>
          </div>
        : <p className="text-sm text-foreground">Add people in Members and choose their group. The totals show here.</p>}
      <ul className="divide-y divide-border">
        {lines.map(line => (
          <li key={line.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
            <span className="min-w-0"><span className="block truncate font-semibold text-foreground">{line.name}</span>
              <span className="text-muted-foreground">{money(line.amount)} × {line.people} {line.people === 1 ? 'person' : 'people'}</span></span>
            <span className="shrink-0 text-right"><span className="block font-semibold text-foreground">{money(line.expected)}</span>
              <span className="text-muted-foreground">{line.people === 0 ? 'Nobody yet' : line.left > 0 ? `${money(line.left)} left` : 'All paid'}</span></span>
          </li>
        ))}
      </ul>
    </section>
  )
}
