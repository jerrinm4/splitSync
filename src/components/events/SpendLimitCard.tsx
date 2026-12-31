import { useMemo } from 'react'
import { BudgetBar } from '@/components/expenses/CategoryLine'
import { Card } from '@/components/ui/card'
import { SectionTitle } from '@/components/ui/page-header'
import { SumLine } from '@/components/ui/sum-line'
import { formatMoney } from '@/lib/money'
import { spendLimit } from '@/lib/spend-limit'
import { cn } from '@/lib/utils'
import type { TripDetails } from '@/types/trip'

const countOf = (people: number) => people === 1 ? '1 person' : `${people} people`

/** How much the event may still spend, and how much of that money is really there. Hidden for events that have no amount per person. */
export function SpendLimitCard({ trip }: { trip: TripDetails }) {
  const result = useMemo(() => spendLimit(trip), [trip])
  if (!result) return null
  const { perHead, without, sponsors, limit, spent, left, moneyNow, extra, canSpend, toCollect } = result
  const { currency } = trip
  const money = (paise: number) => formatMoney(paise, currency)
  const notes = [
    toCollect.amount > 0 && `${money(toCollect.amount)} is still to collect from ${countOf(toCollect.people)}.`,
    without > 0 && `${countOf(without)} without an amount per head ${without === 1 ? 'is' : 'are'} not in the limit.`,
  ].filter(Boolean)

  return (
    <Card className="px-4 pb-3 pt-2.5 md:px-5 md:pb-4 md:pt-4">
      <section aria-labelledby="spend-limit" className="space-y-3">
        <SectionTitle id="spend-limit" action={<strong className="shrink-0 text-xl tabular-nums">{money(limit)}</strong>}>Spend limit</SectionTitle>
        <div className="space-y-2">
          <BudgetBar spent={spent} budget={limit} className="h-2" />
          <p className={cn('text-sm', left < 0 ? 'font-semibold text-negative' : 'text-muted-foreground')}>{left < 0 ? `${money(-left)} over the limit` : `${money(spent)} spent, ${money(left)} left`}</p>
        </div>
        <dl className="text-sm">
          <SumLine label={`Per head total, ${countOf(perHead.people)}`} paise={perHead.amount} currency={currency} />
          {sponsors !== 0 && <SumLine label="Sponsors" paise={sponsors} currency={currency} signed />}
          <SumLine label="Spent now" paise={-spent} currency={currency} />
          <SumLine label={left < 0 ? 'Over the limit' : 'Left to spend'} paise={left} currency={currency} strong />
        </dl>
        <dl className="text-sm">
          <SumLine label="Actual money now, wallet and people" paise={moneyNow} currency={currency} />
          {extra.amount > 0 && <SumLine label={`Paid extra by ${countOf(extra.people)}`} paise={-extra.amount} currency={currency} />}
          <SumLine label={canSpend < 0 ? 'Short now' : 'Can be spent now'} paise={canSpend} currency={currency} strong />
        </dl>
        {notes.length > 0 && <p className="text-xs text-muted-foreground">{notes.join(' ')}</p>}
      </section>
    </Card>
  )
}
