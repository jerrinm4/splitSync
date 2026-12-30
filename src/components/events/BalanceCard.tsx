import { useMemo } from 'react'
import { Link } from '@tanstack/react-router'
import { ChevronRight, CircleCheck } from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { ListRow } from '@/components/ui/list-row'
import { Money } from '@/components/ui/money'
import { SectionTitle } from '@/components/ui/page-header'
import { describeBalance } from '@/lib/balance-text'
import { calculateMemberBalances } from '@/lib/balances'
import type { TripDetails } from '@/types/trip'

const SHOWN = 5

/** The question people open the app with: who still has to pay, and who gets money back. */
export function BalanceCard({ trip, onSettle }: { trip: TripDetails; /** Left out for people who may not add money. */ onSettle?: (memberId: string, amountPaise: number) => void }) {
  const people = useMemo(() => {
    const balances = calculateMemberBalances(trip.trip_members, trip.expenses, trip.fund_transactions)
    return trip.trip_members.map(member => ({ member, balance: balances[member.id]!.finalBalance })).filter(({ balance }) => balance !== 0)
      // People who have to pay come first, the largest amount on top.
      .sort((a, b) => Number(a.balance > 0) - Number(b.balance > 0) || Math.abs(b.balance) - Math.abs(a.balance))
  }, [trip])
  if (!trip.trip_members.length) return null

  return (
    <Card className="px-4 pb-2 pt-2.5 md:px-5 md:pb-3 md:pt-4">
      <section aria-labelledby="who-owes">
        <SectionTitle id="who-owes" action={<Button asChild variant="link" size="sm" className="px-0 md:text-sm"><Link to="/trips/$tripId/members" params={{ tripId: trip.id }}>{people.length > SHOWN ? `See all ${trip.trip_members.length}` : 'All members'}</Link></Button>}>Who owes what</SectionTitle>
        {people.length === 0
          ? <p className="flex items-center gap-2 py-3 text-sm text-muted-foreground"><CircleCheck aria-hidden="true" className="h-5 w-5 text-positive" /> Everyone is settled.</p>
          : <ul className="divide-y divide-border">
              {people.slice(0, SHOWN).map(({ member, balance }) => {
                const { label, tone, amount } = describeBalance(balance, trip.rounding_mode)
                return (
                  <li key={member.id} className="flex items-center gap-2">
                    <Link to="/trips/$tripId/members/$memberId" params={{ tripId: trip.id, memberId: member.id }} className="flex min-w-0 flex-1 items-center gap-1 rounded-xl transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <ListRow className="min-w-0 flex-1" leading={<Avatar name={member.name} className="h-9 w-9" />} title={member.name} detail={label} trailing={<Money paise={amount} currency={trip.currency} tone={tone} />} />
                      {!(onSettle && balance < 0) && <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />}
                    </Link>
                    {onSettle && balance < 0 && <Button type="button" variant="secondary" size="sm" className="shrink-0 rounded-full text-primary" aria-label={`Settle for ${member.name}`} onClick={() => onSettle(member.id, amount)}>Settle</Button>}
                  </li>
                )
              })}
            </ul>}
      </section>
    </Card>
  )
}
