import { format } from 'date-fns'
import { Clock, Receipt } from 'lucide-react'
import { PendingBadge } from '@/components/layout/SyncStatus'
import { Badge } from '@/components/ui/badge'
import { Money } from '@/components/ui/money'
import { walletLabel } from '@/lib/cash'
import { fromDateOnly } from '@/lib/dates'
import { isEstimated, payersOf } from '@/lib/expense-list'
import { cn } from '@/lib/utils'
import type { Expense, TripDetails } from '@/types/trip'

interface ExpenseLineProps {
  trip: Pick<TripDetails, 'trip_members' | 'expense_categories' | 'currency'>
  expense: Expense
  /** Left out where a heading already shows the day. */
  showDay?: boolean
  /** One person's share, shown large with the total below it. */
  share?: number
}

/** What an expense looks like in every list. */
export function ExpenseLine({ trip, expense, showDay = false, share }: ExpenseLineProps) {
  const estimated = isEstimated(expense)
  const category = trip.expense_categories.find(item => item.id === expense.category_id)
  const payers = payersOf(expense)
  const people = trip.trip_members.length
  const split = expense.expense_splits?.length || 0
  const paidBy = expense.payment_source === 'TRIP_WALLET' ? walletLabel(expense, trip.trip_members)
    : `Paid by ${trip.trip_members.find(member => member.id === payers[0]?.member_id)?.name || 'Unknown'}${payers.length > 1 ? ` + ${payers.length - 1} more` : ''}`
  const Icon = estimated ? Clock : Receipt
  return (
    <>
      <span className="relative grid h-10 w-10 shrink-0 place-items-center rounded-full">
        <span aria-hidden="true" className={cn('absolute inset-0 rounded-full opacity-20', estimated ? 'bg-warning' : !category && 'bg-muted-foreground')} style={!estimated && category ? { backgroundColor: category.color } : undefined} />
        <Icon aria-hidden="true" className={cn('relative h-4 w-4', estimated ? 'text-warning' : 'text-foreground')} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-sm font-semibold leading-snug">{expense.title}</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">
          {[showDay && format(fromDateOnly(expense.expense_date), 'd MMM yyyy'), category?.name, paidBy, share === undefined && `split by ${split === people ? people : `${split} of ${people}`}`].filter(Boolean).join(' · ')}
        </span>
        {expense.pending && <PendingBadge show />}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-0.5 text-right">
        <Money paise={share ?? expense.amount_paise} currency={trip.currency} className="text-sm font-bold" />
        {share !== undefined && <span className="text-xs text-muted-foreground">of <Money paise={expense.amount_paise} currency={trip.currency} /></span>}
        {estimated && <Badge variant="warning" className="px-1.5 py-0">Est.</Badge>}
      </span>
    </>
  )
}
