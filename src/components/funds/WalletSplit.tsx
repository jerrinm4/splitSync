import type { MoneyBoard } from '@/lib/expected'
import { formatMoney } from '@/lib/money'
import { cn } from '@/lib/utils'

/** "₹6,680 more with people". Shows nothing while nobody has wallet money to spend or return. */
export function WalletSplit({ board, currency, className }: { board: MoneyBoard; currency: string; className?: string }) {
  const { amount } = board.withPeople
  return amount > 0 ? <p className={cn('text-sm', className)}><strong className="tabular-nums">{formatMoney(amount, currency)}</strong> more with people</p> : null
}
