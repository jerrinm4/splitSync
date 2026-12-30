import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { format } from 'date-fns'
import { ArrowDownLeft, ArrowUpRight, ChevronDown, Copy, HandCoins, Plus, ShoppingBag } from 'lucide-react'
import { CashDialog, type CashMove } from '@/components/funds/CashDialog'
import { PendingBadge } from '@/components/layout/SyncStatus'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { SectionTitle } from '@/components/ui/page-header'
import { useToast } from '@/hooks/use-toast'
import { cashByMember, cashHistory, cashMessage, type CashEntry, type HeldCash } from '@/lib/cash'
import { formatMoney } from '@/lib/money'
import type { TripAccess } from '@/lib/permissions'
import { copyText } from '@/lib/share'
import { cn } from '@/lib/utils'
import type { TripDetails, TripMember } from '@/types/trip'

const ENTRY: Record<CashEntry['kind'], { icon: typeof Plus; label: string }> = {
  GIVE: { icon: ArrowUpRight, label: 'Given' }, RETURN: { icon: ArrowDownLeft, label: 'Taken back' }, BUY: { icon: ShoppingBag, label: 'Bought' },
}

function Left({ held, currency }: { held: HeldCash; currency: string }) {
  if (held.left === 0) return <span className="text-sm font-semibold text-positive">Settled</span>
  return <>
    <span className={cn('block text-base font-bold tabular-nums', held.left < 0 && 'text-warning')}>{formatMoney(Math.abs(held.left), currency)}</span>
    <span className="block text-xs text-muted-foreground">{held.left < 0 ? 'to pay back' : 'left'}</span>
  </>
}

const totals = (held: HeldCash, currency: string) => [
  `Given ${formatMoney(held.given, currency)}`, `Spent ${formatMoney(held.spent, currency)}`, ...(held.returned > 0 ? [`Taken back ${formatMoney(held.returned, currency)}`] : []),
].join(' · ')

/** What happened to one person's money, and what can be done with it next. */
function PersonDetails({ trip, member, held, access, onMove }: { trip: TripDetails; member: TripMember; held: HeldCash; access: TripAccess; onMove: (move: CashMove) => void }) {
  const { toast } = useToast()
  const copy = async () => {
    if (await copyText(cashMessage(trip, member), 'Copy this message:')) toast({ title: 'Message copied' })
  }
  return (
    <div className="space-y-4">
      <ul aria-label={`Money history of ${member.name}`} className="divide-y divide-border">
        {cashHistory(trip, member.id).reverse().map(entry => {
          const { icon: Icon, label } = ENTRY[entry.kind]
          return (
            <li key={entry.id} className="flex items-center gap-3 py-2 text-sm">
              <Icon aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block break-words font-medium">{entry.kind === 'BUY' ? entry.text : label}</span>
                <span className="block break-words text-xs text-muted-foreground">{[format(entry.day, 'd MMM yyyy'), entry.kind === 'BUY' ? label : entry.text].filter(Boolean).join(' · ')}</span>
                <PendingBadge show={entry.pending} />
              </span>
              <span className="shrink-0 font-semibold tabular-nums">{entry.kind === 'GIVE' ? '+' : '-'}{formatMoney(entry.amount, trip.currency)}</span>
            </li>
          )
        })}
      </ul>
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        {access.can('expenses.add') && <Button asChild size="sm"><Link to="/trips/$tripId/expenses/new" params={{ tripId: trip.id }} search={{ cashMemberId: member.id }}><Plus /> Add purchase</Link></Button>}
        {access.can('wallet.add') && held.left > 0 && <Button variant="outline" size="sm" onClick={() => onMove({ type: 'RETURN', memberId: member.id })}><ArrowDownLeft /> Take back</Button>}
        {access.can('wallet.withdraw') && <Button variant="outline" size="sm" onClick={() => onMove({ type: 'GIVE', memberId: member.id })}><ArrowUpRight /> {held.left < 0 ? 'Pay back' : 'Give more'}</Button>}
        <Button variant="outline" size="sm" onClick={() => { void copy() }}><Copy /> Copy</Button>
      </div>
    </div>
  )
}

/** Shared wallet money that people are holding to buy things. With `memberId`, only that person's, for their own page. */
export function CashCard({ trip, access, memberId }: { trip: TripDetails; access: TripAccess; memberId?: string }) {
  const [open, setOpen] = useState<string | null>(null)
  const [move, setMove] = useState<CashMove | null>(null)
  const held = cashByMember(trip)
  // People who still have money come first.
  const people = trip.trip_members.filter(member => held[member.id] && (!memberId || member.id === memberId))
    .sort((a, b) => Number(held[b.id]!.left !== 0) - Number(held[a.id]!.left !== 0) || a.name.localeCompare(b.name))
  const canGive = access.can('wallet.withdraw')
  if (!people.length && (memberId || !canGive)) return null
  const dialog = <CashDialog trip={trip} move={move} onClose={() => setMove(null)} />

  if (memberId) {
    const member = people[0]!
    return (
      <Card className="p-4 md:p-5"><section aria-labelledby="held-money" className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="held-money" className="flex items-center gap-2 text-base font-bold tracking-tight"><HandCoins aria-hidden className="h-5 w-5 shrink-0 text-primary" /> Wallet money with {member.name}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{totals(held[member.id]!, trip.currency)}</p>
          </div>
          <div className="shrink-0 text-right"><Left held={held[member.id]!} currency={trip.currency} /></div>
        </div>
        <PersonDetails trip={trip} member={member} held={held[member.id]!} access={access} onMove={setMove} />
        {dialog}
      </section></Card>
    )
  }

  return (
    <Card className="p-4 md:p-5"><section aria-labelledby="money-with-people">
      <SectionTitle id="money-with-people" action={canGive && <Button variant="outline" size="sm" className="shrink-0" onClick={() => setMove({ type: 'GIVE' })}><HandCoins /> <span>Give<span className="max-[359px]:sr-only"> money</span></span></Button>}>Money with people</SectionTitle>
      {people.length === 0
        ? <p className="mt-2 text-sm text-muted-foreground">Give wallet money to someone who buys for the event. You then see what they spent and what is left.</p>
        : <ul className="mt-2 divide-y divide-border">
            {people.map(member => (
              <li key={member.id} className="py-1">
                <button type="button" aria-expanded={open === member.id} onClick={() => setOpen(open === member.id ? null : member.id)}
                  className="flex w-full items-center gap-3 rounded-xl py-2 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <Avatar name={member.name} className="h-9 w-9" />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words font-semibold">{member.name}</span>
                    <span className="block text-xs text-muted-foreground">{totals(held[member.id]!, trip.currency)}</span>
                  </span>
                  <span className="shrink-0 text-right"><Left held={held[member.id]!} currency={trip.currency} /></span>
                  <ChevronDown aria-hidden className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', open === member.id && 'rotate-180')} />
                </button>
                {open === member.id && <div className="pb-3"><PersonDetails trip={trip} member={member} held={held[member.id]!} access={access} onMove={setMove} /></div>}
              </li>
            ))}
          </ul>}
      {dialog}
    </section></Card>
  )
}
