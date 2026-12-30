import { Button } from '@/components/ui/button'
import type { Expected } from '@/lib/expected'
import { formatMoney } from '@/lib/money'
import { cn } from '@/lib/utils'

/** "With alcohol · Expected ₹1,200 · Paid ₹500 · Left ₹700". Shows nothing for people without an amount. */
export function ExpectedAmount({ value, currency, className }: { value: Expected | undefined; currency?: string; className?: string }) {
  if (!value) return null
  return (
    <p className={cn('flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-foreground', className)}>
      {value.group && <span className="max-w-full truncate font-semibold text-primary">{value.group.name}</span>}
      <span>Expected {formatMoney(value.expected, currency)}</span>
      <span>Paid {formatMoney(value.paid, currency)}</span>
      {value.left > 0
        ? <span className="font-semibold text-warning">Left {formatMoney(value.left, currency)}</span>
        : <span className="font-semibold text-positive">Fully paid</span>}
    </p>
  )
}

/** Fills in what this person still has to pay. */
export function FillAmountLeft({ value, currency, onFill }: { value: Expected | undefined; currency?: string; onFill: (paise: number) => void }) {
  if (!value || value.left <= 0) return null
  return <Button type="button" variant="outline" size="sm" onClick={() => onFill(value.left)}>Fill {formatMoney(value.left, currency)} left</Button>
}
