import { formatMoney } from '@/lib/money'
import type { CategorySummary } from '@/lib/expense-list'
import { cn } from '@/lib/utils'

/** How much of a budget is used. The words next to it say the same. */
export function BudgetBar({ spent, budget, className }: { spent: number; budget: number; className?: string }) {
  return (
    <span aria-hidden="true" className={cn('block h-1.5 overflow-hidden rounded-full bg-muted', className)}>
      <span className={cn('block h-full rounded-full', spent > budget ? 'bg-negative' : 'bg-primary')} style={{ width: `${Math.min(100, spent / budget * 100)}%` }} />
    </span>
  )
}

/** One category: what is spent, how much of its budget that is, and what is still planned. */
export function CategoryLine({ category: { name, color, spent, estimated, budget }, currency }: { category: CategorySummary; currency?: string }) {
  const money = (amount: number) => formatMoney(amount, currency)
  const over = budget > 0 && spent > budget
  return (
    <span className="block w-full space-y-1.5">
      <span className="flex items-baseline justify-between gap-3 text-sm">
        <span className="flex min-w-0 items-baseline gap-2 font-medium">
          <span aria-hidden="true" className={cn('h-2.5 w-2.5 shrink-0 rounded-full', !color && 'bg-muted-foreground')} style={color ? { backgroundColor: color } : undefined} />
          <span>{name}</span>
        </span>
        <span className="shrink-0 text-right tabular-nums"><span className="font-semibold">{money(spent)}</span>{budget > 0 && <span className="text-xs text-muted-foreground"> of {money(budget)}</span>}</span>
      </span>
      {budget > 0 && <BudgetBar spent={spent} budget={budget} />}
      {(estimated > 0 || over) && <span className="flex flex-wrap gap-x-3 text-xs">
        {over && <span className="font-semibold text-negative">{money(spent - budget)} over budget</span>}
        {estimated > 0 && <span className="text-warning">{money(estimated)} estimated</span>}
      </span>}
    </span>
  )
}
