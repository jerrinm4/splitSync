import { format } from 'date-fns'
import { Clock, Receipt } from 'lucide-react'
import { PendingBadge } from '@/components/layout/SyncStatus'
import { Badge } from '@/components/ui/badge'
import { Money } from '@/components/ui/money'
import { fromDateOnly } from '@/lib/dates'
import { buyersOf, isEstimated } from '@/lib/expense-list'
import { peopleOf } from '@/lib/sponsors'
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

/** Keeps words that belong together on one line. */
const together = (text: string) => text.replaceAll(' ', '\u00a0')
const shortDay = (day: string) => {
  const date = fromDateOnly(day)
  return together(format(date, date.getFullYear() === new Date().getFullYear() ? 'd MMM' : 'd MMM yyyy'))
}

/** What an expense looks like in every list. */
export function ExpenseLine({ trip, expense, showDay = false, share }: ExpenseLineProps) {
  const estimated = isEstimated(expense)
  const category = trip.expense_categories.find(item => item.id === expense.category_id)
  const payers = buyersOf(expense)
  const people = peopleOf(trip).length
  const split = expense.expense_splits?.length || 0
  const paidBy = !payers.length && expense.payment_source === 'TRIP_WALLET' ? 'Shared wallet'
    : `Paid by ${trip.trip_members.find(member => member.id === payers[0]?.member_id)?.name || 'Unknown'}${payers.length > 1 ? ` ${together(`+ ${payers.length - 1} more`)}` : ''}`
  const Icon = estimated ? Clock : Receipt
  return (
    <>
      <span className="relative grid h-10 w-10 shrink-0 place-items-center rounded-full">
        <span aria-hidden="true" className={cn('absolute inset-0 rounded-full opacity-20', estimated ? 'bg-warning' : !category && 'bg-muted-foreground')} style={!estimated && category ? { backgroundColor: category.color } : undefined} />
        <Icon aria-hidden="true" className={cn('relative h-4 w-4', estimated ? 'text-warning' : 'text-foreground')} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-start gap-1.5">
          <span className="line-clamp-2 min-w-0 text-sm font-semibold leading-snug">{expense.title}</span>
          {estimated && <Badge variant="warning" className="shrink-0 px-1.5 py-0">Est.</Badge>}
        </span>
        <span className="mt-0.5 block text-xs text-muted-foreground">
          {[showDay && shortDay(expense.expense_date), category?.name, paidBy, share === undefined && split > 0 && split !== people && together(`split by ${split} of ${people}`)].filter(Boolean).join(' · ')}
        </span>
        {expense.pending && <PendingBadge show />}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-0.5 text-right">
        <Money paise={share ?? expense.amount_paise} currency={trip.currency} className="text-sm font-bold" />
        {share !== undefined && <span className="text-xs text-muted-foreground">of <Money paise={expense.amount_paise} currency={trip.currency} /></span>}
      </span>
    </>
  )
}
