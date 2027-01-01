import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useParams } from '@tanstack/react-router'
import { Download, ListChecks, Plus, Receipt, SearchX } from 'lucide-react'
import { ClosedNote } from '@/components/closing/ClosedNote'
import { ExpenseFilters } from '@/components/expenses/ExpenseFilters'
import { ExpenseRow } from '@/components/expenses/ExpenseRow'
import { ExpenseSelectBar } from '@/components/expenses/ExpenseSelectBar'
import { ExpenseSummary } from '@/components/expenses/ExpenseSummary'
import { ExportMenu } from '@/components/expenses/ExportMenu'
import { LoadError } from '@/components/layout/LoadError'
import { Button } from '@/components/ui/button'
import { ConfirmModal } from '@/components/ui/confirm-modal'
import { EmptyState } from '@/components/ui/empty-state'
import { PageHeader } from '@/components/ui/page-header'
import { PageSkeleton } from '@/components/ui/skeleton'
import { deleteExpenses, useChangeExpenses, type ExpenseChange } from '@/features/expenses/hooks/useExpenses'
import { useTrip } from '@/features/trips/hooks/useTrip'
import { useTripAccess } from '@/features/trips/hooks/useTripAccess'
import { toastWithUndo, useToast } from '@/hooks/use-toast'
import {
  activeExpenses, clearPlace, dayLabel, filterExpenses, groupExpenses, isEstimated, NO_FILTERS, savedFilters, savedPlace, savedSort, saveFilters, saveSort,
  sortExpenses, SORTS, totalOf, validFilters, type ExpenseFilters as Filters, type ExpenseSort,
} from '@/lib/expense-list'
import { formatMoney } from '@/lib/money'
import { cn } from '@/lib/utils'
import type { Expense, TripDetails } from '@/types/trip'

const count = (expenses: unknown[]) => `${expenses.length} ${expenses.length === 1 ? 'expense' : 'expenses'}`
const describe = (expenses: Expense[]) => expenses.length === 1 ? expenses[0]!.title : count(expenses)

export default function ExpensesPage() {
  const { tripId } = useParams({ strict: false }) as { tripId: string }
  const { data: trip, isLoading, refetch } = useTrip(tripId)
  if (isLoading) return <PageSkeleton />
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
  const all = useMemo(() => activeExpenses(trip.expenses), [trip])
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
    if (!expenses.length) { toast({ title: 'Nothing to change', description: 'The selected expenses are already like that.', variant: 'info' }); return }
    const failed = await changeExpenses({ tripId: trip.id, expenses, change: values })
    setTickedIds(ids => new Set(failed.map(({ expense }) => expense.id).filter(id => ids.has(id))))
    if (!failed.length) { toast({ title: done, description }); return }
    const names = failed.slice(0, 3).map(({ expense }) => expense.title).join(', ') + (failed.length > 3 ? ` and ${failed.length - 3} more` : '')
    toast({
      title: expenses.length === 1 ? `${names} was not changed` : `${expenses.length - failed.length} of ${expenses.length} changed`,
      description: expenses.length === 1 ? failed[0]!.message : `Not changed: ${names}. ${failed[0]!.message}`, variant: 'destructive',
    })
  }, [changeExpenses, toast, trip.id])
  const update = useCallback((expenses: Expense[], values: ExpenseChange) => {
    if (values.is_paid !== undefined) return change(expenses, values, `${describe(expenses)} marked as ${values.is_paid ? 'paid' : 'estimated'}`, values.is_paid ? 'Now counted in the balances.' : 'No longer counted in the balances.')
    const category = trip.expense_categories.find(item => item.id === values.category_id)
    return change(expenses, values, category ? `${describe(expenses)} moved to ${category.name}` : `Category removed from ${describe(expenses)}`)
  }, [change, trip.expense_categories])

  const remove = async (expenses: Expense[]) => {
    const undo = await deleteExpenses(trip.id, expenses)
    setTickedIds(ids => new Set([...ids].filter(id => !expenses.some(expense => expense.id === id))))
    toastWithUndo(expenses.length === 1 ? 'Expense deleted' : `${count(expenses)} deleted`, expenses.length === 1 ? `${expenses[0]!.title}, ${money(expenses[0]!.amount_paise)}` : money(totalOf(expenses)), undo)
  }

  // These stay the same between redraws, so one tick or tap does not redraw every row.
  const toggleRow = useCallback((expense: Expense) => setOpenId(id => id === expense.id ? null : expense.id), [])
  const tickRow = useCallback((expense: Expense) => setTickedIds(ids => {
    const next = new Set(ids)
    if (!next.delete(expense.id)) next.add(expense.id)
    return next
  }), [])
  const markRow = useCallback((expense: Expense) => { void update([expense], { is_paid: isEstimated(expense) }) }, [update])
  const deleteRow = useCallback((expense: Expense) => askDelete([expense]), [])

  const showSummary = all.length > 0 || trip.expense_categories.length > 0 || access.can('categories.add')
  return (
    <div className="space-y-4">
      <PageHeader title="Expenses">
        {!selecting && <ExportMenu trip={trip} expenses={shown}>
          <Button variant="outline" aria-label="Export expenses" disabled={!shown.length}><Download /> Export</Button>
        </ExportMenu>}
        {/* Phones have the round button above the tabs. */}
        {canAdd && <Button asChild className="max-md:hidden"><Link to="/trips/$tripId/expenses/new" params={{ tripId: trip.id }} aria-label="Add expense"><Plus /> Add expense</Link></Button>}
      </PageHeader>
      {access.closed && <ClosedNote trip={trip} />}

      <div className={cn('grid items-start gap-4 lg:gap-6', showSummary && 'lg:grid-cols-[minmax(0,1fr)_21rem]')}>
        {showSummary && <div className="min-w-0 lg:sticky lg:top-0 lg:col-start-2 lg:row-start-1">
          <ExpenseSummary trip={trip} expenses={all} category={filters.category} onCategory={category => changeFilters({ ...filters, category })} />
        </div>}

        <div className="min-w-0 space-y-4 lg:col-start-1 lg:row-start-1">
          {all.length === 0 ? (
            <EmptyState icon={Receipt} title="No expenses yet" action={canAdd && <Button asChild><Link to="/trips/$tripId/expenses/new" params={{ tripId: trip.id }}>Add your first expense</Link></Button>}>
              {canAdd ? 'Add what was paid, and see at once who owes what.' : 'Expenses will appear here.'}
            </EmptyState>
          ) : <>
            <ExpenseFilters trip={trip} filters={filters} sort={sort} count={shown.length} showStatus={filters.status !== 'ALL' || all.some(isEstimated)} onFilters={changeFilters} onSort={changeSort} />

            <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 text-sm md:min-h-8">
              <p aria-live="polite" className="text-muted-foreground">{shown.length} of {count(all)} · <span className="font-semibold text-foreground">{money(totalOf(shown))}</span></p>
              <div className="-mr-3 flex">
                {hasFilters && <Button variant="ghost" size="sm" onClick={() => changeFilters(NO_FILTERS)}>Clear filters</Button>}
                {!selecting && shown.length > 0 && <Button variant="ghost" size="sm" onClick={() => setSelecting(true)}><ListChecks /> Select</Button>}
              </div>
            </div>

            {shown.length === 0 && <EmptyState icon={SearchX} title="No expenses match">Remove a filter or search for something else.</EmptyState>}

            {shown.length > 0 && groups.map(({ day, expenses }) => (
              <section key={day || 'all'} aria-labelledby={`day-${day || 'all'}`}>
                <div className="mb-2 flex items-baseline justify-between gap-3 px-1 text-sm font-semibold text-muted-foreground">
                  <h2 id={`day-${day || 'all'}`}>{day ? dayLabel(day) : SORTS.find(item => item.id === sort)!.label}</h2>
                  {day && expenses.length > 1 && <span className="tabular-nums">{money(totalOf(expenses))}</span>}
                </div>
                <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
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
        </div>
      </div>

      <ConfirmModal
        isOpen={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => remove(deleting)}
        title={deleting.length === 1 ? `Delete ${deleting[0]!.title}?` : `Delete ${count(deleting)}?`}
        confirmLabel="Delete"
        description={`${money(totalOf(deleting))} will be removed from this event and from everyone's balances. The Activity Log keeps the details.`}
        requiredText={deleting.length > 1 ? 'delete' : undefined}
      />
    </div>
  )
}
