import { useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { BudgetBar, CategoryLine } from '@/components/expenses/CategoryLine'
import { ManageCategoriesModal } from '@/components/expenses/ManageCategoriesModal'
import { Card } from '@/components/ui/card'
import { summarizeExpenses } from '@/lib/expense-list'
import { formatMoney } from '@/lib/money'
import { cn } from '@/lib/utils'
import type { Expense, TripDetails } from '@/types/trip'

/**
 * Totals for all expenses, whatever the filters show. Tapping a category filters the list by it.
 * On phones the categories open on a tap, so the list itself stays near the top.
 */
export function ExpenseSummary({ trip, expenses, category, onCategory }: { trip: TripDetails; expenses: Expense[]; category: string; onCategory: (category: string) => void }) {
  const [open, setOpen] = useState(false)
  const summary = useMemo(() => summarizeExpenses(expenses, trip.expense_categories), [expenses, trip])
  const money = (amount: number) => formatMoney(amount, trip.currency)
  const left = summary.budget - summary.budgetSpent

  return (
    <Card className="p-4 max-lg:pb-2 md:p-5 md:max-lg:pb-3">
      <section aria-label="Summary" className="space-y-3">
        <dl className="flex flex-wrap gap-x-8 gap-y-2">
          <div>
            <dt className="text-xs font-medium text-muted-foreground">Spent</dt>
            <dd className="text-2xl font-bold tabular-nums">{money(summary.spent)}</dd>
          </div>
          {summary.estimated > 0 && <div>
            <dt className="text-xs font-medium text-muted-foreground">Estimated</dt>
            <dd className="text-2xl font-bold tabular-nums text-warning">{money(summary.estimated)}</dd>
          </div>}
        </dl>

        {summary.budget > 0 && <div className="space-y-1.5">
          <BudgetBar spent={summary.budgetSpent} budget={summary.budget} className="h-2" />
          <p className="text-xs text-muted-foreground">
            {money(summary.budgetSpent)} of {money(summary.budget)} budget
            {' · '}
            <span className={cn(left < 0 && 'font-semibold text-negative')}>{left < 0 ? `${money(-left)} over` : `${money(left)} left`}</span>
            {summary.budgetSpent !== summary.spent && ' (only categories with a budget)'}
          </p>
        </div>}

        <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
          {summary.categories.length > 0 && <>
            <button type="button" aria-expanded={open} aria-controls="by-category" onClick={() => setOpen(!open)} className="-ml-2 flex h-11 items-center gap-1 rounded-lg px-2 text-sm font-semibold hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden">
              By category <ChevronDown aria-hidden="true" className={cn('h-4 w-4 text-muted-foreground transition-transform', open && 'rotate-180')} />
            </button>
            <h2 className="text-sm font-semibold max-lg:hidden">By category</h2>
          </>}
          <ManageCategoriesModal tripId={trip.id} />
        </div>

        {summary.categories.length > 0 && <ul id="by-category" className={cn('-mx-2 space-y-1 max-lg:pb-2', !open && 'max-lg:hidden')}>
          {summary.categories.map(item => (
            <li key={item.id}>
              <button type="button" aria-pressed={category === item.id} onClick={() => onCategory(category === item.id ? '' : item.id)}
                className={cn('w-full rounded-xl border px-2 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', category === item.id ? 'border-primary bg-primary/10' : 'border-transparent hover:bg-accent')}>
                <CategoryLine category={item} currency={trip.currency} />
              </button>
            </li>
          ))}
        </ul>}
      </section>
    </Card>
  )
}
