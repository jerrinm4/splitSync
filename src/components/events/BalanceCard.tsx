import { Link } from '@tanstack/react-router'
import { ChevronRight, CircleCheck } from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { ListRow } from '@/components/ui/list-row'
import { Money } from '@/components/ui/money'
import { SectionTitle } from '@/components/ui/page-header'
import { isSettled, settleStep, type MoneyBoard, type SettleStep } from '@/lib/expected'
import { listText } from '@/lib/settle-text'
import { peopleOf } from '@/lib/sponsors'
import type { TripDetails } from '@/types/trip'

const SHOWN = 5
const ORDER = { Owes: 0, Gives: 1, 'Gets back': 2, Settled: 3 }
interface BalanceCardProps { trip: TripDetails; board: MoneyBoard; /** What this person may do with the wallet. */ can: { add: boolean; withdraw: boolean }; onStep: (step: SettleStep, memberId: string, amountPaise: number) => void }

/** The question people open the app with: who still has to pay, and who gets money back. */
export function BalanceCard({ trip, board, can, onStep }: BalanceCardProps) {
  const everyone = peopleOf(trip)
  const people = everyone.map(member => ({ member, position: board.positions[member.id]! })).filter(({ position }) => !isSettled(position))
    .map(({ member, position }) => ({ member, ...listText(position), step: settleStep(position, can) }))
    // People who have to pay come first, the largest amount on top.
    .sort((a, b) => ORDER[a.label] - ORDER[b.label] || b.amount - a.amount)
  if (!everyone.length) return null

  return (
    <Card className="px-4 pb-2 pt-2.5 md:px-5 md:pb-3 md:pt-4">
      <section aria-labelledby="who-owes">
        <SectionTitle id="who-owes" action={<Button asChild variant="link" size="sm" className="px-0 md:text-sm"><Link to="/trips/$tripId/members" params={{ tripId: trip.id }}>{people.length > SHOWN ? `See all ${everyone.length}` : 'All members'}</Link></Button>}>Who owes what</SectionTitle>
        {people.length === 0
          ? <p className="flex items-center gap-2 py-3 text-sm text-muted-foreground"><CircleCheck aria-hidden="true" className="h-5 w-5 text-positive" /> Everyone is settled.</p>
          : <ul className="divide-y divide-border">
              {people.slice(0, SHOWN).map(({ member, label, tone, amount, step }) => (
                <li key={member.id} className="flex items-center gap-2">
                  <Link to="/trips/$tripId/members/$memberId" params={{ tripId: trip.id, memberId: member.id }} className="flex min-w-0 flex-1 items-center gap-1 rounded-xl transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <ListRow className="min-w-0 flex-1" leading={<Avatar name={member.name} className="h-9 w-9" />} title={member.name} detail={label} trailing={<Money paise={amount} currency={trip.currency} tone={tone} />} />
                    {!step && <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />}
                  </Link>
                  {step && <Button type="button" variant="secondary" size="sm" className="shrink-0 rounded-full text-primary" aria-label={step === 'GIVE_BACK' ? `Give back to ${member.name}` : `Settle for ${member.name}`} onClick={() => onStep(step, member.id, amount)}>{step === 'GIVE_BACK' ? 'Give back' : 'Settle'}</Button>}
                </li>
              ))}
            </ul>}
      </section>
    </Card>
  )
}
