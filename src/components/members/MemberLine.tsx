import type { ReactNode } from 'react'
import { PendingBadge } from '@/components/layout/SyncStatus'
import { Avatar } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Money } from '@/components/ui/money'
import { describeBalance } from '@/lib/balance-text'
import type { Balance } from '@/lib/balances'
import { applyRounding, formatMoney } from '@/lib/money'
import { cn } from '@/lib/utils'
import type { TripDetails, TripMember } from '@/types/trip'

interface MemberLineProps {
  trip: Pick<TripDetails, 'currency' | 'rounding_mode'>
  member: TripMember
  balance: Balance
  /** How many of the paid expenses this person shares. */
  included: number
  expenses: number
  children?: ReactNode
}

/** What a person looks like in every list: the balance large, and how it came about in small. */
export function MemberLine({ trip, member, balance, included, expenses, children }: MemberLineProps) {
  const { label, tone, amount } = describeBalance(balance.finalBalance, trip.rounding_mode)
  const money = (paise: number) => formatMoney(applyRounding(paise, trip.rounding_mode, 'COLLECT'), trip.currency)
  const inactive = member.status === 'INACTIVE'
  return (
    <>
      <Avatar name={member.name} className={cn('self-start', inactive && 'grayscale')} />
      <span className="min-w-0 flex-1 space-y-1">
        <span className="flex flex-wrap items-start justify-between gap-x-3 gap-y-0.5">
          <span className="min-w-0 flex-[1_1_6rem]">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold leading-snug"><span className="min-w-0 [overflow-wrap:anywhere]">{member.name}</span>{inactive && <Badge variant="secondary">Inactive</Badge>}<PendingBadge show={member.pending} /></span>
            {member.note && <span className="line-clamp-1 text-xs text-muted-foreground">{member.note}</span>}
          </span>
          <span className="flex shrink-0 items-baseline gap-1.5 text-sm">
            <span className={cn('text-xs', tone === 'muted' ? 'text-muted-foreground' : 'font-medium')}>{label}</span>
            {amount > 0 && <Money paise={amount} currency={trip.currency} tone={tone} className="text-base font-bold" />}
          </span>
        </span>
        <span className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
          <span>Paid {money(balance.totalPaid)}</span><span>Share {money(balance.totalOwed)}</span><span>Wallet {money(balance.walletContribution)}</span>
          {expenses > 0 && <span>In {included} of {expenses} expenses</span>}
        </span>
        {children}
      </span>
    </>
  )
}
