import { useMemo } from 'react'
import { Link } from '@tanstack/react-router'
import { BudgetBar } from '@/components/expenses/CategoryLine'
import { Button } from '@/components/ui/button'
import { SectionTitle } from '@/components/ui/page-header'
import { calculateMemberBalances } from '@/lib/balances'
import { collectionTotals } from '@/lib/expected'
import { formatMoney } from '@/lib/money'
import type { TripDetails } from '@/types/trip'

/** How much of the expected money has come in. Hidden for events that have no amount per person. */
export function CollectionCard({ trip }: { trip: TripDetails }) {
  const { expected, collected, left, lines } = useMemo(() => collectionTotals(trip, calculateMemberBalances(trip.trip_members, trip.expenses, trip.fund_transactions)), [trip])
  if (!lines.length) return null
  const money = (paise: number) => formatMoney(paise, trip.currency)

  return (
    <section aria-labelledby="to-collect" className="space-y-2 rounded-2xl border border-border bg-card px-4 pb-2 pt-2.5 md:px-5 md:pb-3 md:pt-4">
      <SectionTitle id="to-collect" action={<Button asChild variant="link" size="sm" className="px-0 md:text-sm"><Link to="/trips/$tripId/members" params={{ tripId: trip.id }}>See who has paid</Link></Button>}>To collect</SectionTitle>
      {expected > 0
        ? <div className="space-y-2">
            <p className="text-sm"><strong className="text-xl tabular-nums">{money(collected)}</strong> of {money(expected)} · {left > 0 ? `${money(left)} left` : 'all paid'}</p>
            <BudgetBar spent={Math.min(Math.max(collected, 0), expected)} budget={expected} className="h-2" />
          </div>
        : <p className="text-sm">Add people in Members and choose their group. The totals show here.</p>}
      <ul className="divide-y divide-border">
        {lines.map(line => (
          <li key={line.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
            <span className="min-w-0"><span className="block truncate font-semibold">{line.name}</span>
              <span className="text-muted-foreground">{money(line.amount)} × {line.people} {line.people === 1 ? 'person' : 'people'}</span></span>
            <span className="shrink-0 text-right"><span className="block font-semibold tabular-nums">{money(line.expected)}</span>
              <span className="text-muted-foreground">{line.people === 0 ? 'Nobody yet' : line.left > 0 ? `${money(line.left)} left` : 'All paid'}</span></span>
          </li>
        ))}
      </ul>
    </section>
  )
}
