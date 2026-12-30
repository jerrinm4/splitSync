import { walletLabel } from '@/lib/cash'
import { isEstimated, payersOf } from '@/lib/expense-list'
import { formatMoney } from '@/lib/money'
import type { Expense, ExpenseShare, TripDetails } from '@/types/trip'

type Event = Pick<TripDetails, 'trip_members' | 'currency'>

function Shares({ title, shares, currency }: { title: string; shares: { name: string; amount: number }[]; currency: string }) {
  return (
    <div>
      <h3 className="text-xs font-semibold text-muted-foreground">{title}</h3>
      <ul className="mt-1">
        {shares.map(({ name, amount }, index) => (
          <li key={index} className="flex justify-between gap-3 py-1 text-sm"><span>{name}</span><span className="shrink-0 font-medium tabular-nums">{formatMoney(amount, currency)}</span></li>
        ))}
      </ul>
    </div>
  )
}

/** Who paid an expense, what each person's share is, and its note. */
export function ExpenseDetails({ trip, expense }: { trip: Event; expense: Expense }) {
  const named = (shares: ExpenseShare[]) => shares.map(share => ({ name: trip.trip_members.find(member => member.id === share.member_id)?.name || 'Unknown', amount: share.amount_paise }))
  const payers = expense.payment_source === 'TRIP_WALLET' ? [{ name: walletLabel(expense, trip.trip_members), amount: expense.amount_paise }] : named(payersOf(expense))
  const splits = named(expense.expense_splits || []).sort((a, b) => a.name.localeCompare(b.name))
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Shares title={isEstimated(expense) ? 'Will be paid by' : 'Paid by'} shares={payers} currency={trip.currency} />
        <Shares title="Each person's share" shares={splits} currency={trip.currency} />
      </div>
      {expense.note && <div>
        <h3 className="text-xs font-semibold text-muted-foreground">Note</h3>
        <p className="mt-1 whitespace-pre-wrap text-sm">{expense.note}</p>
      </div>}
    </>
  )
}
