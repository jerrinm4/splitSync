import { useMemo, useState } from 'react'
import { CheckCircle2, ChevronDown, Clock } from 'lucide-react'
import { ManageCategoriesModal } from '@/components/expenses/ManageCategoriesModal'
import { summarizeExpenses } from '@/lib/expense-list'
import { formatMoney } from '@/lib/money'
import type { Expense, TripDetails } from '@/types/trip'

function BudgetBar({ spent, budget }: { spent: number; budget: number }) {
  return (
    <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-muted">
      <div className={`h-full rounded-full ${spent > budget ? 'bg-destructive' : 'bg-primary'}`} style={{ width: `${Math.min(100, spent / budget * 100)}%` }} />
    </div>
  )
}

/** Totals for all expenses, whatever the filters show. Tapping a category filters the list by it. */
export function ExpenseSummary({ trip, expenses, category, onCategory }: { trip: TripDetails; expenses: Expense[]; category: string; onCategory: (category: string) => void }) {
  const [open, setOpen] = useState(false)
  const summary = useMemo(() => summarizeExpenses(expenses, trip.expense_categories), [expenses, trip])
  const money = (amount: number) => formatMoney(amount, trip.currency)
  const left = summary.budget - summary.budgetSpent

  return (
    <section aria-label="Summary" className="space-y-3 rounded-2xl border border-border/50 bg-card p-4">
      <dl className="flex flex-wrap gap-x-8 gap-y-2">
        <div>
          <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><CheckCircle2 className="h-3.5 w-3.5 text-green-800 dark:text-green-300" /> Spent</dt>
          <dd className="text-xl font-bold tabular-nums">{money(summary.spent)}</dd>
        </div>
        {summary.estimated > 0 && <div>
          <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Clock className="h-3.5 w-3.5 text-amber-800 dark:text-amber-300" /> Estimated</dt>
          <dd className="text-xl font-bold tabular-nums text-amber-800 dark:text-amber-300">{money(summary.estimated)}</dd>
        </div>}
      </dl>

      {summary.budget > 0 && <div className="space-y-1.5">
        <BudgetBar spent={summary.budgetSpent} budget={summary.budget} />
        <p className="text-xs text-muted-foreground">
          {money(summary.budgetSpent)} of {money(summary.budget)} budget
          {' · '}
          <span className={left < 0 ? 'font-semibold text-destructive' : ''}>{left < 0 ? `${money(-left)} over` : `${money(left)} left`}</span>
          {summary.budgetSpent !== summary.spent && ' (only categories with a budget)'}
        </p>
      </div>}

      <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
        {summary.categories.length > 0 && <button type="button" aria-expanded={open} aria-controls="by-category" onClick={() => setOpen(!open)} className="-ml-2 flex h-9 items-center gap-1 rounded-md px-2 text-sm font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          By category <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>}
        <ManageCategoriesModal tripId={trip.id} />
      </div>

      {open && <ul id="by-category" className="-mx-2 space-y-1">
        {summary.categories.map(({ id, name, color, spent, estimated, budget }) => (
          <li key={id}>
            <button type="button" aria-pressed={category === id} onClick={() => onCategory(category === id ? '' : id)}
              className={`w-full space-y-1.5 rounded-lg border px-2 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${category === id ? 'border-primary bg-primary/10' : 'border-transparent hover:bg-muted'}`}>
              <span className="flex items-baseline justify-between gap-3 text-sm">
                <span className="flex min-w-0 items-baseline gap-2 font-medium">
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${color ? '' : 'bg-muted-foreground'}`} style={color ? { backgroundColor: color } : undefined} />
                  <span>{name}</span>
                </span>
                <span className="shrink-0 text-right tabular-nums"><span className="font-semibold">{money(spent)}</span>{budget > 0 && <span className="text-xs text-muted-foreground"> of {money(budget)}</span>}</span>
              </span>
              {budget > 0 && <BudgetBar spent={spent} budget={budget} />}
              {(estimated > 0 || (budget > 0 && spent > budget)) && <span className="flex flex-wrap gap-x-3 text-xs">
                {budget > 0 && spent > budget && <span className="font-semibold text-destructive">{money(spent - budget)} over budget</span>}
                {estimated > 0 && <span className="text-amber-800 dark:text-amber-300">{money(estimated)} estimated</span>}
              </span>}
            </button>
          </li>
        ))}
      </ul>}
    </section>
  )
}
