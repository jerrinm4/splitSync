import { memo } from 'react'
import { Link } from '@tanstack/react-router'
import { PendingBadge } from '@/components/layout/SyncStatus'
import { ExpectedAmount } from '@/components/members/ExpectedAmount'
import { Avatar } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Money, type Tone } from '@/components/ui/money'
import type { PersonWallet } from '@/lib/cash'
import type { Expected, Position } from '@/lib/expected'
import { personRowId } from '@/lib/letters'
import { applyRounding, formatMoney, type RoundingMode } from '@/lib/money'
import { cn } from '@/lib/utils'
import type { TripMember } from '@/types/trip'

const RING: Partial<Record<Tone, string>> = { negative: 'text-negative', positive: 'text-positive', muted: 'text-positive' }

/** The initials, with a ring that fills up as this person's share is paid. The numbers are next to it. */
function PaidRing({ name, part, tone, inactive }: { name: string; part: number; tone: Tone; inactive: boolean }) {
  return (
    <span aria-hidden="true" className="relative grid h-[3.25rem] w-[3.25rem] place-items-center">
      <svg viewBox="0 0 52 52" className={cn('absolute inset-0 -rotate-90', inactive ? 'text-muted-foreground' : RING[tone])}>
        <circle cx="26" cy="26" r="24" fill="none" strokeWidth="3" className="stroke-muted" />
        {part > 0 && <circle cx="26" cy="26" r="24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" pathLength="100" className="paid-ring" strokeDasharray={`${part * 100} 100`} />}
      </svg>
      <Avatar name={name} className={cn('h-10 w-10', inactive && 'grayscale')} />
    </span>
  )
}

interface MemberCardProps {
  tripId: string
  currency?: string
  rounding: RoundingMode
  member: TripMember
  wallet: PersonWallet
  position: Position
  expected?: Expected
  /** The letter slider is on this person's letter. */
  spotted: boolean
  onSettle?: (memberId: string, amountPaise: number) => void
  onGiveBack?: (memberId: string, amountPaise: number) => void
}

/** One person: how much they owe or get back, and how that came about. A tap opens their page. */
export const MemberCard = memo(function MemberCard({ tripId, currency, rounding, member, wallet, position, expected, spotted, onSettle, onGiveBack }: MemberCardProps) {
  const { label, tone, amount, needed, holding, toReturn } = position
  const act = label === 'Owes' ? onSettle : label === 'Gets back' ? onGiveBack : undefined
  const money = (paise: number) => formatMoney(applyRounding(paise, rounding, 'COLLECT'), currency)
  const { putIn, share } = wallet
  const inactive = member.status === 'INACTIVE'
  return (
    <li id={personRowId(member.id)} className={cn(
      'relative grid scroll-mt-3 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 rounded-2xl border border-border bg-card py-3 pl-3 pr-4 transition-colors hover:bg-accent has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring',
      spotted && 'border-primary bg-primary/10',
    )}>
      <PaidRing name={member.name} part={needed > 0 ? Math.min(Math.max(putIn, 0) / needed, 1) : putIn > 0 ? 1 : 0} tone={tone} inactive={inactive} />
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-bold leading-snug">
          {/* The whole card is this link. */}
          <Link to="/trips/$tripId/members/$memberId" params={{ tripId, memberId: member.id }} className="min-w-0 [overflow-wrap:anywhere] after:absolute after:inset-0 after:rounded-2xl after:content-[''] focus-visible:outline-none">{member.name}</Link>
          {inactive && <Badge variant="secondary">Inactive</Badge>}<PendingBadge show={member.pending} />
        </p>
        {member.note && <p className="line-clamp-1 text-xs text-muted-foreground">{member.note}</p>}
        <p className="mt-0.5 flex flex-wrap gap-x-2.5 text-xs text-muted-foreground">{!expected && <span className="whitespace-nowrap">Put in {money(putIn)}</span>}<span className="whitespace-nowrap">Share {money(share)}</span></p>
      </div>
      <div className="flex flex-col items-end">
        {amount > 0
          ? <><span className="text-xs text-muted-foreground">{label}</span><Money paise={amount} currency={currency} tone={tone} className="text-lg font-extrabold leading-tight" /></>
          : <Badge variant="positive">{label}</Badge>}
        {act && <Button type="button" variant="outline" size="sm" aria-label={label === 'Owes' ? `Settle for ${member.name}` : `Give back to ${member.name}`} onClick={() => act(member.id, amount)}
          className="relative z-[1] mt-1.5 h-8 rounded-full border-primary/40 bg-primary/10 px-3.5 text-xs text-primary after:absolute after:-inset-1.5 after:content-[''] hover:bg-primary hover:text-primary-foreground">{label === 'Owes' ? 'Settle' : 'Give back'}</Button>}
      </div>
      {(expected || holding > 0) && <div className="col-span-3 mt-2.5 space-y-0.5 border-t border-border pt-2">
        <ExpectedAmount value={expected} currency={currency} />
        {holding > 0 && <p className="text-xs font-semibold">Has {formatMoney(holding, currency)} in hand{toReturn < holding && `, ${formatMoney(toReturn, currency)} of it to spend or return`}</p>}
      </div>}
    </li>
  )
})
