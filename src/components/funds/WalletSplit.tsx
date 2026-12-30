import { cashByMember, walletSplit } from '@/lib/cash'
import { formatMoney } from '@/lib/money'
import { cn } from '@/lib/utils'
import type { TripDetails } from '@/types/trip'

/** "In wallet ₹3,000 · With people ₹6,680". Shows nothing while nobody is holding wallet money. */
export function WalletSplit({ trip, className }: { trip: TripDetails; className?: string }) {
  const { inWallet, withPeople, toPayBack } = walletSplit(trip)
  if (!withPeople && !toPayBack) return null
  return (
    <span className={cn('flex flex-wrap gap-x-4 gap-y-1 text-sm', className)}>
      <span>In wallet <strong className="tabular-nums">{formatMoney(inWallet, trip.currency)}</strong></span>
      {withPeople > 0 && <span>With people <strong className="tabular-nums">{formatMoney(withPeople, trip.currency)}</strong></span>}
      {toPayBack > 0 && <span>To pay back <strong className="tabular-nums">{formatMoney(toPayBack, trip.currency)}</strong></span>}
    </span>
  )
}

/** "Has ₹6,680 of wallet money", for the list of members. */
export function HeldAmount({ trip, memberId, className }: { trip: TripDetails; memberId: string; className?: string }) {
  const left = cashByMember(trip)[memberId]?.left || 0
  if (!left) return null
  return (
    <p className={cn('text-xs font-semibold', left < 0 && 'text-warning', className)}>
      {left > 0 ? `Has ${formatMoney(left, trip.currency)} of wallet money` : `Pay back ${formatMoney(-left, trip.currency)} from the wallet`}
    </p>
  )
}
