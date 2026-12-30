import { memo, useCallback, type ReactNode } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { isEstimated } from '@/lib/expense-list'
import { formatMoney } from '@/lib/money'
import type { Expense } from '@/types/trip'

interface RowProps { expense: Expense; later: number; ticked: boolean; onTick: (id: string, ticked: boolean) => void; currency: string }
/** Only the row that was ticked is drawn again: there can be hundreds. */
const Row = memo(function Row({ expense, later, ticked, onTick, currency }: RowProps) {
  const now = expense.expense_splits.length
  const each = (count: number) => formatMoney(Math.round(expense.amount_paise / count), currency)
  return (
    <li className="[contain-intrinsic-size:auto_3.75rem] [content-visibility:auto]">
      <label className="flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-accent">
        <Checkbox aria-label={`Include ${expense.title}`} checked={ticked} onCheckedChange={value => onTick(expense.id, value === true)} />
        <span className="min-w-0 flex-1 text-sm">
          <span className="block font-medium">{expense.title}{isEstimated(expense) && <span className="font-normal text-warning"> (estimated)</span>}</span>
          {now > 0 && later > 0 && <span className="block text-xs text-muted-foreground">Each pays {each(later)} instead of {each(now)}</span>}
        </span>
        <span className="shrink-0 text-sm font-semibold tabular-nums">{formatMoney(expense.amount_paise, currency)}</span>
      </label>
    </li>
  )
})

/** Ticks expenses that should be split again when the people in them change. */
export function ExpensePicker({ title, help, expenses, chosen, onChosen, currency, people }: {
  title: string
  help?: ReactNode
  expenses: Expense[]
  chosen: string[]
  onChosen: React.Dispatch<React.SetStateAction<string[]>>
  currency: string
  /** How many people share an expense afterwards, for showing what each of them pays then. */
  people: (now: number) => number
}) {
  const tick = useCallback((id: string, ticked: boolean) => onChosen(ids => ticked ? [...ids, id] : ids.filter(item => item !== id)), [onChosen])
  if (!expenses.length) return null
  const ticked = new Set(chosen)
  const all = chosen.length === expenses.length
  return (
    <fieldset className="min-w-0 space-y-2 border-t border-border pt-4">
      <legend className="float-left w-full text-sm font-semibold">{title}</legend>
      {help && <p className="clear-both text-xs text-muted-foreground">{help}</p>}
      <ul className="clear-both max-h-56 divide-y divide-border overflow-y-auto rounded-xl border border-border">
        {expenses.length > 1 && <li>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm font-semibold hover:bg-accent"><Checkbox checked={all} onCheckedChange={() => onChosen(all ? [] : expenses.map(({ id }) => id))} /> All {expenses.length}</label>
        </li>}
        {expenses.map(expense => <Row key={expense.id} expense={expense} later={people(expense.expense_splits.length)} ticked={ticked.has(expense.id)} onTick={tick} currency={currency} />)}
      </ul>
    </fieldset>
  )
}
