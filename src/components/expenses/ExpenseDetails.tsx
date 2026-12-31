import { buyersOf, isEstimated } from '@/lib/expense-list'
import { formatMoney } from '@/lib/money'
import type { Expense, TripDetails } from '@/types/trip'

type Event = Pick<TripDetails, 'trip_members' | 'currency'>

function Shares({ title, shares, currency }: { title: string; shares: { name: string; amount: number; about?: string }[]; currency: string }) {
  return (
    <div>
      <h3 className="text-xs font-semibold text-muted-foreground">{title}</h3>
      <ul className="mt-1">
        {shares.map(({ name, amount, about }, index) => (
          <li key={index} className="flex justify-between gap-3 py-1 text-sm"><span className="min-w-0">{name}{about && <span className="block text-xs text-muted-foreground">{about}</span>}</span><span className="shrink-0 font-medium tabular-nums">{formatMoney(amount, currency)}</span></li>
        ))}
      </ul>
    </div>
  )
}

/** Who paid an expense, what each person's share is, and its note. */
export function ExpenseDetails({ trip, expense }: { trip: Event; expense: Expense }) {
  const nameOf = (id: string) => trip.trip_members.find(member => member.id === id)?.name || 'Unknown'
  const buyers = buyersOf(expense).map(({ member_id, amount_paise: amount, given, own }) => ({
    name: nameOf(member_id), amount, about: !given ? undefined : own ? `${formatMoney(given, trip.currency)} given money, ${formatMoney(own, trip.currency)} own pocket` : 'With given money',
  }))
  const payers = !buyers.length && expense.payment_source === 'TRIP_WALLET' ? [{ name: 'Shared wallet', amount: expense.amount_paise }] : buyers
  const splits = (expense.expense_splits || []).map(({ member_id, amount_paise: amount }) => ({ name: nameOf(member_id), amount })).sort((a, b) => a.name.localeCompare(b.name))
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
