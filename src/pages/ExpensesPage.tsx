import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useParams } from '@tanstack/react-router'
import { Download, ListChecks, Plus, Receipt } from 'lucide-react'
import { ExpenseFilters } from '@/components/expenses/ExpenseFilters'
import { ExpenseRow } from '@/components/expenses/ExpenseRow'
import { ExpenseSelectBar } from '@/components/expenses/ExpenseSelectBar'
import { ExpenseSummary } from '@/components/expenses/ExpenseSummary'
import { ExportMenu } from '@/components/expenses/ExportMenu'
import { LoadError } from '@/components/layout/LoadError'
import { Button } from '@/components/ui/button'
import { ConfirmModal } from '@/components/ui/confirm-modal'
import { useChangeExpenses, type ExpenseChange } from '@/features/expenses/hooks/useExpenses'
import { useTrip } from '@/features/trips/hooks/useTrip'
import { useTripAccess } from '@/features/trips/hooks/useTripAccess'
import { useToast } from '@/hooks/use-toast'
import {
  clearPlace, dayLabel, filterExpenses, groupExpenses, isEstimated, NO_FILTERS, savedFilters, savedPlace, savedSort, saveFilters, saveSort,
  sortExpenses, SORTS, totalOf, validFilters, type ExpenseFilters as Filters, type ExpenseSort,
} from '@/lib/expense-list'
import { formatMoney } from '@/lib/money'
import type { Expense, TripDetails } from '@/types/trip'

const count = (expenses: unknown[]) => `${expenses.length} ${expenses.length === 1 ? 'expense' : 'expenses'}`
const describe = (expenses: Expense[]) => expenses.length === 1 ? expenses[0]!.title : count(expenses)

export default function ExpensesPage() {
  const { tripId } = useParams({ strict: false }) as { tripId: string }
  const { data: trip, isLoading, refetch } = useTrip(tripId)
  if (isLoading) return <div className="flex justify-center items-center h-40"><div className="animate-pulse text-primary">Loading expenses...</div></div>
  if (!trip) return <LoadError retry={refetch} />
  return <ExpenseList key={trip.id} trip={trip} />
}

function ExpenseList({ trip }: { trip: TripDetails }) {
  const access = useTripAccess(trip)
  const { mutateAsync: changeExpenses, isPending: busy } = useChangeExpenses()
  const { toast } = useToast()
  const [chosenFilters, setChosenFilters] = useState(() => savedFilters(trip.id))
  const [sort, setSort] = useState(savedSort)
  const [openId, setOpenId] = useState(() => savedPlace(trip.id))
  const [selecting, setSelecting] = useState(false)
  const [tickedIds, setTickedIds] = useState<ReadonlySet<string>>(new Set())
  const [deleting, setDeleting] = useState<Expense[]>([])
  // Separate from the list, so the text stays the same while the pop-up fades out.
  const [confirmDelete, setConfirmDelete] = useState(false)

  const money = (amount: number) => formatMoney(amount, trip.currency)
  const filters = useMemo(() => validFilters(chosenFilters, trip), [chosenFilters, trip])
  const all = useMemo(() => trip.expenses.filter(expense => expense.status !== 'VOIDED'), [trip])
  // Typing in the search box stays quick on a long list: the list follows a moment later.
  const listFilters = useDeferredValue(filters)
  const shown = useMemo(() => sortExpenses(filterExpenses(all, listFilters, trip), sort), [all, listFilters, trip, sort])
  const groups = useMemo(() => groupExpenses(shown, sort), [shown, sort])
  // Only what is on the list, so nothing hidden by a filter is changed or deleted by surprise.
  const ticked = useMemo(() => shown.filter(expense => tickedIds.has(expense.id)), [shown, tickedIds])
  const hasFilters = JSON.stringify(filters) !== JSON.stringify(NO_FILTERS)
  const canAdd = access.can('expenses.add')

  // Back from editing or the history: show the same expense again, after the layout has moved the page to its top.
  // This list may never have left the screen, when the person goes back before the other page has loaded.
  const onThisPage = useLocation({ select: location => /\/expenses\/?$/.test(location.pathname) })
  useEffect(() => {
    const place = onThisPage && savedPlace(trip.id)
    if (!place) return
    clearPlace(trip.id)
    requestAnimationFrame(() => document.getElementById(`expense-${place}`)?.scrollIntoView({ block: 'center' }))
  }, [trip.id, onThisPage])

  const changeFilters = (values: Filters) => { setChosenFilters(values); saveFilters(trip.id, values) }
  const changeSort = (value: ExpenseSort) => { setSort(value); saveSort(value) }
  const askDelete = (expenses: Expense[]) => { setDeleting(expenses); setConfirmDelete(true) }
  const stopSelecting = () => { setSelecting(false); setTickedIds(new Set()) }

  /** Saves the change and says what happened. Expenses that could not be changed stay ticked. */
  const change = useCallback(async (expenses: Expense[], values: ExpenseChange, done: string, description?: string) => {
    if (!expenses.length) { toast({ title: 'Nothing to change', description: 'The selected expenses are already like that.' }); return }
    const failed = await changeExpenses({ tripId: trip.id, expenses, change: values })
    setTickedIds(ids => new Set(failed.map(({ expense }) => expense.id).filter(id => ids.has(id))))
    if (!failed.length) { toast({ title: done, description }); return }
    const names = failed.slice(0, 3).map(({ expense }) => expense.title).join(', ') + (failed.length > 3 ? ` and ${failed.length - 3} more` : '')
    toast({
      title: expenses.length === 1 ? `${names} was not changed` : `${expenses.length - failed.length} of ${expenses.length} changed`,
      description: expenses.length === 1 ? failed[0]!.message : `Not changed: ${names}. ${failed[0]!.message}`, variant: 'destructive',
    })
  }, [changeExpenses, toast, trip.id])
  const update = useCallback((expenses: Expense[], values: Exclude<ExpenseChange, 'DELETE'>) => {
    if (values.is_paid !== undefined) return change(expenses, values, `${describe(expenses)} marked as ${values.is_paid ? 'paid' : 'estimated'}`, values.is_paid ? 'Now counted in the balances.' : 'No longer counted in the balances.')
    const category = trip.expense_categories.find(item => item.id === values.category_id)
    return change(expenses, values, category ? `${describe(expenses)} moved to ${category.name}` : `Category removed from ${describe(expenses)}`)
  }, [change, trip.expense_categories])

  // These stay the same between redraws, so one tick or tap does not redraw every row.
  const toggleRow = useCallback((expense: Expense) => setOpenId(id => id === expense.id ? null : expense.id), [])
  const tickRow = useCallback((expense: Expense) => setTickedIds(ids => {
    const next = new Set(ids)
    if (!next.delete(expense.id)) next.add(expense.id)
    return next
  }), [])
  const markRow = useCallback((expense: Expense) => { void update([expense], { is_paid: isEstimated(expense) }) }, [update])
  const deleteRow = useCallback((expense: Expense) => askDelete([expense]), [])

  return (
    <div className="max-w-3xl mx-auto space-y-4 animate-in-up">
      <div className="flex flex-wrap gap-3 items-center justify-between">
        <h1 className="text-2xl min-[360px]:text-3xl font-bold tracking-tight">Expenses</h1>
        <div className="flex gap-2">
          {!selecting && <ExportMenu trip={trip} expenses={shown}>
            <Button variant="outline" aria-label="Export expenses" disabled={!shown.length} className="rounded-full px-3 shadow-sm sm:px-4"><Download className="w-4 h-4" /> Export</Button>
          </ExportMenu>}
          {canAdd && <Button asChild aria-label="Add expense" className="rounded-full px-3 shadow-lg shadow-primary/20 sm:px-4">
            <Link to="/trips/$tripId/expenses/new" params={{ tripId: trip.id }}><Plus className="w-4 h-4" /> Add</Link>
          </Button>}
        </div>
      </div>

      {(all.length > 0 || trip.expense_categories.length > 0 || access.can('categories.add')) &&
        <ExpenseSummary trip={trip} expenses={all} category={filters.category} onCategory={category => changeFilters({ ...filters, category })} />}

      {all.length === 0 ? (
        <div className="py-16 px-4 text-center text-muted-foreground rounded-2xl border border-dashed border-border flex flex-col items-center">
          <Receipt className="w-12 h-12 mb-4 opacity-50" />
          <h2 className="text-lg font-medium text-foreground mb-1">No expenses yet</h2>
          <p className="text-sm">{canAdd ? 'Add your first expense to start tracking.' : 'Expenses will appear here.'}</p>
          {canAdd && <Button asChild className="mt-4 rounded-full" variant="outline">
            <Link to="/trips/$tripId/expenses/new" params={{ tripId: trip.id }}>Add your first expense</Link>
          </Button>}
        </div>
      ) : <>
        <ExpenseFilters trip={trip} filters={filters} sort={sort} count={shown.length} onFilters={changeFilters} onSort={changeSort} />

        <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
          <p aria-live="polite" className="text-muted-foreground">{shown.length} of {count(all)} · <span className="font-semibold text-foreground">{money(totalOf(shown))}</span></p>
          <div className="flex gap-1">
            {hasFilters && <Button variant="ghost" size="sm" onClick={() => changeFilters(NO_FILTERS)}>Clear filters</Button>}
            {!selecting && shown.length > 0 && <Button variant="ghost" size="sm" onClick={() => setSelecting(true)}><ListChecks className="h-4 w-4" /> Select</Button>}
          </div>
        </div>

        {shown.length === 0 && <div className="py-12 px-4 text-center rounded-2xl border border-dashed border-border">
          <h2 className="font-medium">No expenses match</h2>
          <p className="mt-1 text-sm text-muted-foreground">Remove a filter or search for something else.</p>
        </div>}

        {shown.length > 0 && groups.map(({ day, expenses }) => (
          <section key={day || 'all'} aria-labelledby={`day-${day || 'all'}`}>
            <div className="mb-1.5 flex items-baseline justify-between gap-3 px-1 text-xs font-semibold text-muted-foreground">
              <h2 id={`day-${day || 'all'}`}>{day ? dayLabel(day) : SORTS.find(item => item.id === sort)!.label}</h2>
              {day && expenses.length > 1 && <span className="tabular-nums">{money(totalOf(expenses))}</span>}
            </div>
            <ul className="divide-y divide-border/50 overflow-hidden rounded-2xl border border-border/50 bg-card">
              {expenses.map(expense => (
                <ExpenseRow key={expense.id} trip={trip} expense={expense} access={access} showDay={!day}
                  open={openId === expense.id} onToggle={toggleRow}
                  selecting={selecting} ticked={tickedIds.has(expense.id)} onTick={tickRow}
                  busy={busy} onMark={markRow} onDelete={deleteRow} />
              ))}
            </ul>
          </section>
        ))}

        {selecting && <ExpenseSelectBar trip={trip} access={access} ticked={ticked} shown={shown.length} busy={busy}
          onAll={() => setTickedIds(new Set(ticked.length === shown.length ? [] : shown.map(expense => expense.id)))} onDone={stopSelecting}
          onChange={(expenses, values) => { void update(expenses, values) }} onDelete={askDelete} />}
      </>}

      <ConfirmModal
        isOpen={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => change(deleting, 'DELETE', deleting.length === 1 ? `${deleting[0]!.title} deleted` : `${count(deleting)} deleted`)}
        title={deleting.length === 1 ? `Delete ${deleting[0]!.title}?` : `Delete ${count(deleting)}?`}
        confirmLabel="Delete"
        description={`${money(totalOf(deleting))} will be removed from this event and from everyone's balances. This cannot be undone. The Activity Log keeps the details.`}
        requiredText={deleting.length > 1 ? 'delete' : undefined}
      />
    </div>
  )
}
