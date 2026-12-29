import { memo } from 'react'
import { Link } from '@tanstack/react-router'
import { format } from 'date-fns'
import { CheckCircle2, ChevronDown, Clock, Edit, History, Receipt, Trash2 } from 'lucide-react'
import { ReceiptViewer } from '@/components/expenses/ReceiptViewer'
import { PendingBadge } from '@/components/layout/SyncStatus'
import { Button } from '@/components/ui/button'
import { walletLabel } from '@/lib/cash'
import { fromDateOnly } from '@/lib/dates'
import { isEstimated, payersOf, savePlace } from '@/lib/expense-list'
import { formatMoney } from '@/lib/money'
import type { TripAccess } from '@/lib/permissions'
import type { Expense, ExpenseShare, TripDetails } from '@/types/trip'

// Rows outside the screen are not drawn until they are scrolled to.
const ROW = '[content-visibility:auto] [contain-intrinsic-size:auto_4rem]'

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

function Shares({ title, shares, trip }: { title: string; shares: { name: string; amount: number }[]; trip: TripDetails }) {
  return (
    <div>
      <h3 className="text-xs font-semibold text-muted-foreground">{title}</h3>
      <ul className="mt-1">
        {shares.map(({ name, amount }, index) => (
          <li key={index} className="flex justify-between gap-3 py-0.5 text-sm"><span>{name}</span><span className="shrink-0 font-medium tabular-nums">{formatMoney(amount, trip.currency)}</span></li>
        ))}
      </ul>
    </div>
  )
}

/** Redrawn only when something about this expense changes, so a long list stays quick. */
export const ExpenseRow = memo(function ExpenseRow({ trip, expense, access, showDay, open, onToggle, selecting, ticked, onTick, busy, onMark, onDelete }: ExpenseRowProps) {
  const estimated = isEstimated(expense)
  const category = trip.expense_categories.find(item => item.id === expense.category_id)
  const named = (shares: ExpenseShare[]) => shares.map(share => ({ name: trip.trip_members.find(member => member.id === share.member_id)?.name || 'Unknown', amount: share.amount_paise }))
  const byWallet = expense.payment_source === 'TRIP_WALLET'
  const wallet = walletLabel(expense, trip.trip_members)
  const payers = byWallet ? [{ name: wallet, amount: expense.amount_paise }] : named(payersOf(expense))
  const splits = named(expense.expense_splits || []).sort((a, b) => a.name.localeCompare(b.name))
  const people = trip.trip_members.length
  const paidBy = byWallet ? wallet : `Paid by ${payers[0]?.name || 'Unknown'}${payers.length > 1 ? ` + ${payers.length - 1} more` : ''}`
  const infoId = `expense-info-${expense.id}`

  const Icon = estimated ? Clock : Receipt
  const summary = (
    <>
      <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full">
        <span aria-hidden="true" className={`absolute inset-0 rounded-full opacity-20 ${estimated ? 'bg-amber-500' : category ? '' : 'bg-muted-foreground'}`} style={!estimated && category ? { backgroundColor: category.color } : undefined} />
        <Icon className={`relative h-4 w-4 ${estimated ? 'text-amber-800 dark:text-amber-300' : 'text-foreground'}`} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 font-semibold leading-tight">{expense.title}</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">
          {[showDay && format(fromDateOnly(expense.expense_date), 'd MMM yyyy'), category?.name, paidBy, `split by ${splits.length === people ? people : `${splits.length} of ${people}`}`].filter(Boolean).join(' · ')}
        </span>
        {expense.pending && <PendingBadge show />}
      </span>
      <span className="shrink-0 text-right">
        <span className="block font-bold tabular-nums">{formatMoney(expense.amount_paise, trip.currency)}</span>
        {estimated && <span className="mt-0.5 inline-block rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-800 dark:text-amber-300">Est.</span>}
      </span>
    </>
  )

  if (selecting) return (
    <li id={`expense-${expense.id}`} className={ROW}>
      <label className={`flex cursor-pointer items-center gap-3 px-3 py-2.5 transition-colors sm:px-4 ${ticked ? 'bg-primary/10' : 'hover:bg-muted/40'}`}>
        <input type="checkbox" aria-label={`Select ${expense.title}`} aria-describedby={infoId} checked={ticked} onChange={() => onTick(expense)} className="h-5 w-5 shrink-0 cursor-pointer accent-[hsl(var(--primary))]" />
        <span id={infoId} className="flex min-w-0 flex-1 items-center gap-3">{summary}</span>
      </label>
    </li>
  )

  const place = () => savePlace(trip.id, expense.id)
  const canEdit = access.canEditExpense(expense)
  return (
    <li id={`expense-${expense.id}`} className={open ? 'bg-muted/20' : ROW}>
      <button type="button" aria-expanded={open} aria-label={`Details for ${expense.title}`} aria-describedby={infoId} onClick={() => onToggle(expense)}
        className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-4">
        <span id={infoId} className="flex min-w-0 flex-1 items-center gap-3">{summary}</span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <div className="space-y-4 border-t border-border/40 px-3 pb-4 pt-3 sm:px-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Shares title={estimated ? 'Will be paid by' : 'Paid by'} shares={payers} trip={trip} />
          <Shares title="Each person's share" shares={splits} trip={trip} />
        </div>
        {expense.note && <div>
          <h3 className="text-xs font-semibold text-muted-foreground">Note</h3>
          <p className="mt-1 whitespace-pre-wrap text-sm">{expense.note}</p>
        </div>}
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          {canEdit && <Button variant="outline" size="sm" className="h-9" asChild>
            <Link to="/trips/$tripId/expenses/$expenseId/edit" params={{ tripId: trip.id, expenseId: expense.id }} onClick={place}><Edit className="h-4 w-4" /> Edit</Link>
          </Button>}
          {canEdit && <Button variant="outline" size="sm" className="h-9" disabled={busy} onClick={() => onMark(expense)}>
            {estimated ? <><CheckCircle2 className="h-4 w-4" /> Mark as paid</> : <><Clock className="h-4 w-4" /> Mark estimated</>}
          </Button>}
          <Button variant="outline" size="sm" className="h-9" asChild>
            <Link to="/trips/$tripId/activity" params={{ tripId: trip.id }} search={{ expense: expense.id }} onClick={place}><History className="h-4 w-4" /> History</Link>
          </Button>
          {expense.receipt_url && <ReceiptViewer receipt={expense.receipt_url} tripId={trip.id} title={expense.title} />}
          {access.canDeleteExpense(expense) && <Button variant="outline" size="sm" className="h-9 text-destructive hover:text-destructive sm:ml-auto" disabled={busy} onClick={() => onDelete(expense)}>
            <Trash2 className="h-4 w-4" /> Delete
          </Button>}
        </div>
      </div>}
    </li>
  )
})
