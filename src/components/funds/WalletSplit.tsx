import { cashByMember, walletSplit } from '@/lib/cash'
import { formatMoney } from '@/lib/money'
import type { TripDetails } from '@/types/trip'

/** "In wallet ₹3,000 · With people ₹6,680". Shows nothing while nobody is holding wallet money. */
export function WalletSplit({ trip, className = '' }: { trip: TripDetails; className?: string }) {
  const { inWallet, withPeople, toPayBack } = walletSplit(trip)
  if (!withPeople && !toPayBack) return null
  return (
    <span className={`flex flex-wrap gap-x-4 gap-y-1 text-sm text-foreground ${className}`}>
      <span>In wallet <strong>{formatMoney(inWallet, trip.currency)}</strong></span>
      {withPeople > 0 && <span>With people <strong>{formatMoney(withPeople, trip.currency)}</strong></span>}
      {toPayBack > 0 && <span>To pay back <strong className="text-amber-800 dark:text-amber-300">{formatMoney(toPayBack, trip.currency)}</strong></span>}
    </span>
  )
}

/** Withdrawing can only take what is really in the wallet. */
export function WithdrawLimit({ trip }: { trip: TripDetails }) {
  const { inWallet, withPeople } = walletSplit(trip)
  if (withPeople <= 0) return null
  return <p className="text-xs text-muted-foreground">{formatMoney(Math.max(inWallet, 0), trip.currency)} is in the wallet. {formatMoney(withPeople, trip.currency)} is with people.</p>
}

/** "Has ₹6,680 of wallet money", for the list of members. */
export function HeldAmount({ trip, memberId, className = '' }: { trip: TripDetails; memberId: string; className?: string }) {
  const left = cashByMember(trip)[memberId]?.left || 0
  if (!left) return null
  return (
    <p className={`text-xs font-semibold ${left > 0 ? 'text-foreground' : 'text-amber-800 dark:text-amber-300'} ${className}`}>
      {left > 0 ? `Has ${formatMoney(left, trip.currency)} of wallet money` : `Pay back ${formatMoney(-left, trip.currency)} from the wallet`}
    </p>
  )
}
