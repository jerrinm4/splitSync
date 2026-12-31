import type { Expected } from '@/lib/expected'
import { formatMoney } from '@/lib/money'
import { cn } from '@/lib/utils'

/** "With alcohol · Expected ₹1,200 · Paid ₹500 · Left ₹700". Shows nothing for people without an amount. */
export function ExpectedAmount({ value, currency, hideGroup, className }: { value: Expected | undefined; currency?: string; /** Where the group already shows. */ hideGroup?: boolean; className?: string }) {
  if (!value) return null
  // Someone who gets money back sees how much is extra, so "fully paid" does not hide it.
  return (
    <p className={cn('flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-foreground', className)}>
      {value.group && !hideGroup && <span className="max-w-full truncate font-semibold text-primary">{value.group.name}</span>}
      <span>Expected {formatMoney(value.expected, currency)}</span>
      <span>Paid {formatMoney(value.paid, currency)}</span>
      {value.left > 0
        ? <span className="font-semibold text-warning">Left {formatMoney(value.left, currency)}</span>
        : <span className="font-semibold text-positive">{value.extra > 0 ? `${formatMoney(value.extra, currency)} extra` : 'Fully paid'}</span>}
    </p>
  )
}
