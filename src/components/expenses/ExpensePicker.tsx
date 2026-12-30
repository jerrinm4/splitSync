import type { ReactNode } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { isEstimated } from '@/lib/expense-list'
import { formatMoney } from '@/lib/money'
import type { Expense } from '@/types/trip'

/** Ticks expenses that should be split again when the people in them change. */
export function ExpensePicker({ title, help, expenses, chosen, onChosen, currency, people }: {
  title: string
  help?: ReactNode
  expenses: Expense[]
  chosen: string[]
  onChosen: (ids: string[]) => void
  currency: string
  /** How many people share an expense afterwards, for showing what each of them pays then. */
  people: (now: number) => number
}) {
  if (!expenses.length) return null
  const all = chosen.length === expenses.length
  return (
    <fieldset className="min-w-0 space-y-2 border-t border-border pt-4">
      <legend className="float-left w-full text-sm font-semibold">{title}</legend>
      {help && <p className="clear-both text-xs text-muted-foreground">{help}</p>}
      <ul className="clear-both max-h-56 divide-y divide-border overflow-y-auto rounded-xl border border-border">
        {expenses.length > 1 && <li>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm font-semibold hover:bg-accent"><Checkbox checked={all} onCheckedChange={() => onChosen(all ? [] : expenses.map(({ id }) => id))} /> All {expenses.length}</label>
        </li>}
        {expenses.map(expense => {
          const now = expense.expense_splits.length
          const later = people(now)
          const each = (count: number) => formatMoney(Math.round(expense.amount_paise / count), currency)
          return (
            <li key={expense.id}>
              <label className="flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-accent">
                <Checkbox aria-label={`Include ${expense.title}`} checked={chosen.includes(expense.id)} onCheckedChange={ticked => onChosen(ticked ? [...chosen, expense.id] : chosen.filter(id => id !== expense.id))} />
                <span className="min-w-0 flex-1 text-sm">
                  <span className="block font-medium">{expense.title}{isEstimated(expense) && <span className="font-normal text-warning"> (estimated)</span>}</span>
                  {now > 0 && later > 0 && <span className="block text-xs text-muted-foreground">Each pays {each(later)} instead of {each(now)}</span>}
                </span>
                <span className="shrink-0 text-sm font-semibold tabular-nums">{formatMoney(expense.amount_paise, currency)}</span>
              </label>
            </li>
          )
        })}
      </ul>
    </fieldset>
  )
}
