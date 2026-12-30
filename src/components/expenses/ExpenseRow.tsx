import { memo } from 'react'
import { Link } from '@tanstack/react-router'
import { CheckCircle2, ChevronDown, Clock, CopyPlus, History, Pencil, Trash2 } from 'lucide-react'
import { ExpenseDetails } from '@/components/expenses/ExpenseDetails'
import { ExpenseLine } from '@/components/expenses/ExpenseLine'
import { ReceiptViewer } from '@/components/expenses/ReceiptViewer'
import { Button } from '@/components/ui/button'
import { isEstimated, savePlace } from '@/lib/expense-list'
import type { TripAccess } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import type { Expense, TripDetails } from '@/types/trip'

// Rows outside the screen are not drawn until they are scrolled to. Until then they count as this high, the height of most rows on a phone.
const ROW = '[content-visibility:auto] [contain-intrinsic-size:auto_4.25rem]'

interface ExpenseRowProps {
  trip: TripDetails
  expense: Expense
  access: TripAccess
  /** Shown when the list has no day headings. */
  showDay: boolean
  open: boolean
  onToggle: (expense: Expense) => void
  selecting: boolean
  ticked: boolean
  onTick: (expense: Expense) => void
  /** While a change is being saved. */
  busy: boolean
  onMark: (expense: Expense) => void
  onDelete: (expense: Expense) => void
}

/** Redrawn only when something about this expense changes, so a long list stays quick. */
export const ExpenseRow = memo(function ExpenseRow({ trip, expense, access, showDay, open, onToggle, selecting, ticked, onTick, busy, onMark, onDelete }: ExpenseRowProps) {
  const estimated = isEstimated(expense)
  const infoId = `expense-info-${expense.id}`
  const summary = <span id={infoId} className="flex min-w-0 flex-1 items-center gap-3"><ExpenseLine trip={trip} expense={expense} showDay={showDay} /></span>

  if (selecting) return (
    <li id={`expense-${expense.id}`} className={ROW}>
      <label className={cn('flex cursor-pointer items-center gap-3 px-4 py-3 transition-colors', ticked ? 'bg-primary/10' : 'hover:bg-accent')}>
        <input type="checkbox" aria-label={`Select ${expense.title}`} aria-describedby={infoId} checked={ticked} onChange={() => onTick(expense)} className="h-5 w-5 shrink-0 cursor-pointer accent-[hsl(var(--primary))]" />
        {summary}
      </label>
    </li>
  )

  const place = () => savePlace(trip.id, expense.id)
  const canEdit = access.canEditExpense(expense)
  return (
    <li id={`expense-${expense.id}`} className={open ? 'bg-muted/40' : ROW}>
      <button type="button" aria-expanded={open} aria-label={`Details for ${expense.title}`} aria-describedby={infoId} onClick={() => onToggle(expense)}
        className="flex w-full items-center gap-2 px-4 py-3 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        {summary}
        <ChevronDown aria-hidden="true" className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      {open && <div className="space-y-4 border-t border-border px-4 pb-4 pt-3">
        <ExpenseDetails trip={trip} expense={expense} />
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          {canEdit && <Button variant="outline" size="sm" asChild>
            <Link to="/trips/$tripId/expenses/$expenseId/edit" params={{ tripId: trip.id, expenseId: expense.id }} onClick={place}><Pencil /> Edit</Link>
          </Button>}
          {canEdit && <Button variant="outline" size="sm" disabled={busy} onClick={() => onMark(expense)}>
            {estimated ? <><CheckCircle2 /> Mark as paid</> : <><Clock /> Mark estimated</>}
          </Button>}
          {access.can('expenses.add') && <Button variant="outline" size="sm" asChild>
            <Link to="/trips/$tripId/expenses/new" params={{ tripId: trip.id }} search={{ copy: expense.id }} onClick={place}><CopyPlus /> Add again</Link>
          </Button>}
          <Button variant="outline" size="sm" asChild>
            <Link to="/trips/$tripId/activity" params={{ tripId: trip.id }} search={{ expense: expense.id }} onClick={place}><History /> History</Link>
          </Button>
          {expense.receipt_url && <ReceiptViewer receipt={expense.receipt_url} tripId={trip.id} title={expense.title} />}
          {access.canDeleteExpense(expense) && <Button variant="outline" size="sm" className="text-negative hover:text-negative sm:ml-auto" disabled={busy} onClick={() => onDelete(expense)}>
            <Trash2 /> Delete
          </Button>}
        </div>
      </div>}
    </li>
  )
})
