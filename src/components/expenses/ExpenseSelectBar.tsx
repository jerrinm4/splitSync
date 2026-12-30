import { CheckCircle2, Clock, Download, Tag, Trash2 } from 'lucide-react'
import { ExportMenu } from '@/components/expenses/ExportMenu'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { ExpenseChange } from '@/features/expenses/hooks/useExpenses'
import { isEstimated, totalOf } from '@/lib/expense-list'
import { formatMoney } from '@/lib/money'
import type { TripAccess } from '@/lib/permissions'
import type { Expense, TripDetails } from '@/types/trip'

const ACTION = 'h-auto min-h-14 flex-col gap-1 whitespace-normal px-0.5 max-[359px]:px-0 py-1.5 text-xs leading-tight md:h-auto'

interface ExpenseSelectBarProps {
  trip: TripDetails
  access: TripAccess
  ticked: Expense[]
  /** How many expenses the list shows now. */
  shown: number
  busy: boolean
  onAll: () => void
  onDone: () => void
  onChange: (expenses: Expense[], change: Exclude<ExpenseChange, 'DELETE'>) => void
  onDelete: (expenses: Expense[]) => void
}

/** What can be done with the ticked expenses. Each button leaves out the ones this person may not change. */
export function ExpenseSelectBar({ trip, access, ticked, shown, busy, onAll, onDone, onChange, onDelete }: ExpenseSelectBarProps) {
  const editable = ticked.filter(access.canEditExpense)
  const deletable = ticked.filter(access.canDeleteExpense)
  const estimates = editable.filter(isEstimated)
  const allTicked = shown > 0 && ticked.length === shown
  // With a mix, "paid" comes first: turning estimates into real expenses is the usual reason to select.
  const toPaid = estimates.length > 0 || !editable.length
  const limited = ticked.length > 0 && Math.min(editable.length, deletable.length) < ticked.length

  return (
    <section aria-label="Selected expenses" data-covers-fab className="sticky bottom-2 z-20 space-y-2 rounded-2xl border border-border bg-raised p-2 shadow-xl sm:p-3">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <p role="status" className="px-1 text-sm"><span className="font-semibold">{ticked.length} selected</span>{ticked.length > 0 && ` · ${formatMoney(totalOf(ticked), trip.currency)}`}</p>
        <div className="flex">
          <Button variant="ghost" size="sm" className="px-2" disabled={!shown} onClick={onAll}>{allTicked ? 'Select none' : 'Select all'}</Button>
          <Button variant="ghost" size="sm" className="px-2" onClick={onDone}>Done</Button>
        </div>
      </div>
      {limited && <p className="px-1 text-xs text-muted-foreground">You can change {editable.length} and delete {deletable.length} of these {ticked.length}.</p>}
      <div className="grid grid-cols-4 gap-1 min-[360px]:gap-1.5 sm:gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" disabled={busy || !editable.length} className={ACTION}><Tag /> Category</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" collisionPadding={8} className="w-56">
            <DropdownMenuLabel>Move {editable.length} to</DropdownMenuLabel>
            {trip.expense_categories.map(({ id, name, color }) => (
              <DropdownMenuItem key={id} onSelect={() => onChange(editable.filter(expense => expense.category_id !== id), { category_id: id })}>
                <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} /> {name}
              </DropdownMenuItem>
            ))}
            <DropdownMenuItem onSelect={() => onChange(editable.filter(expense => expense.category_id), { category_id: null })}>
              <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full bg-muted-foreground" /> No category
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button variant="outline" disabled={busy || !editable.length} className={ACTION} aria-label={toPaid ? 'Mark paid' : 'Mark estimated'} onClick={() => onChange(toPaid ? estimates : editable, { is_paid: toPaid })}>
          {toPaid ? <CheckCircle2 /> : <Clock />}
          <span className="sm:hidden">{toPaid ? 'Paid' : 'Estimated'}</span>
          <span className="max-sm:hidden">{toPaid ? 'Mark paid' : 'Mark estimated'}</span>
        </Button>
        <ExportMenu trip={trip} expenses={ticked}>
          <Button variant="outline" disabled={!ticked.length} className={ACTION}><Download /> Export</Button>
        </ExportMenu>
        <Button variant="outline" disabled={busy || !deletable.length} className={`${ACTION} text-negative hover:text-negative`} onClick={() => onDelete(deletable)}>
          <Trash2 /> Delete
        </Button>
      </div>
    </section>
  )
}
