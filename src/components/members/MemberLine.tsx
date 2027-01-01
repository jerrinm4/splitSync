import type { ReactNode } from 'react'
import { PendingBadge } from '@/components/layout/SyncStatus'
import { Avatar } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Money } from '@/components/ui/money'
import type { PersonWallet } from '@/lib/cash'
import type { Position } from '@/lib/expected'
import { applyRounding, formatMoney } from '@/lib/money'
import { cn } from '@/lib/utils'
import type { TripDetails, TripMember } from '@/types/trip'

interface MemberLineProps {
  trip: Pick<TripDetails, 'currency' | 'rounding_mode'>
  member: TripMember
  wallet: PersonWallet
  position: Position
  /** How many of the paid expenses this person shares. Left out when the page is not told how expenses are split. */
  included?: number
  expenses: number
  children?: ReactNode
}

/** A person on the shared page: the balance large, and how it came about in small. Paid is everything they put in, less what they have back already. */
export function MemberLine({ trip, member, wallet, position, included, expenses, children }: MemberLineProps) {
  const { label, tone, amount } = position
  const money = (paise: number) => formatMoney(applyRounding(paise, trip.rounding_mode, 'COLLECT'), trip.currency)
  const inactive = member.status === 'INACTIVE'
  return (
    <>
      <Avatar name={member.name} className={cn('self-start', inactive && 'grayscale')} />
      <span className="min-w-0 flex-1 space-y-1">
        <span className="flex flex-wrap items-start justify-between gap-x-3 gap-y-0.5">
          <span className="min-w-0 flex-auto">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold leading-snug"><span className="min-w-0 [overflow-wrap:anywhere]">{member.name}</span>{inactive && <Badge variant="secondary">Inactive</Badge>}<PendingBadge show={member.pending} /></span>
            {member.note && <span className="line-clamp-1 w-0 min-w-full text-xs text-muted-foreground">{member.note}</span>}
          </span>
          <span className="flex shrink-0 items-baseline gap-1.5 text-sm">
            <span className={cn('text-xs', tone === 'muted' ? 'text-muted-foreground' : 'font-medium')}>{label}</span>
            {amount > 0 && <Money paise={amount} currency={trip.currency} tone={tone} className="text-base font-bold" />}
          </span>
        </span>
        <span className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
          <span>Paid {money(wallet.putIn - wallet.inHand)}</span><span>Share {money(wallet.share)}</span>
          {expenses > 0 && included !== undefined && <span>In {included} of {expenses} expenses</span>}
        </span>
        {children}
      </span>
    </>
  )
}
