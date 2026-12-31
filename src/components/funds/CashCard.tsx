import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowDownLeft, ArrowUpRight, ChevronDown, Copy, Plus } from 'lucide-react'
import { CashDialog, type CashMove } from '@/components/funds/CashDialog'
import { MoneyEntries } from '@/components/funds/MoneyEntries'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { SectionTitle } from '@/components/ui/page-header'
import { useToast } from '@/hooks/use-toast'
import { personWallets, type PersonWallet } from '@/lib/cash'
import { givenMoneyMessage, moneyHistory } from '@/lib/member-money'
import { formatMoney } from '@/lib/money'
import type { TripAccess } from '@/lib/permissions'
import { copyText } from '@/lib/share'
import { cn } from '@/lib/utils'
import type { TripDetails, TripMember } from '@/types/trip'

/** What is left of the money, or how much of their own they used on top of it. */
function Left({ wallet, currency }: { wallet: PersonWallet; currency: string }) {
  if (!wallet.inHand && !wallet.own) return <span className="text-sm font-semibold text-positive">All used</span>
  return <>
    <span className="block text-base font-bold tabular-nums">{formatMoney(wallet.inHand || wallet.own, currency)}</span>
    <span className="block text-xs text-muted-foreground">{wallet.inHand ? 'in hand' : 'own money used'}</span>
  </>
}

const totals = ({ given, returned, bought }: PersonWallet, currency: string) => [
  `Given ${formatMoney(given, currency)}`, `Paid for ${formatMoney(bought, currency)}`, ...(returned > 0 ? [`Taken back ${formatMoney(returned, currency)}`] : []),
].join(' · ')

/** What happened to one person's money, and what can be done with it next. */
function PersonDetails({ trip, member, wallet, access, onMove }: { trip: TripDetails; member: TripMember; wallet: PersonWallet; access: TripAccess; onMove: (move: CashMove) => void }) {
  const { toast } = useToast()
  const copy = async () => {
    if (await copyText(givenMoneyMessage(trip, member), 'Copy this message:')) toast({ title: 'Message copied' })
  }
  return (
    <div className="space-y-4">
      <MoneyEntries label={`Money history of ${member.name}`} tripId={trip.id} currency={trip.currency} about="IN_HAND" entries={moneyHistory(trip, member.id).filter(({ kind }) => kind !== 'ADD' && kind !== 'REMOVE')} />
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        {access.can('expenses.add') && <Button asChild size="sm"><Link to="/trips/$tripId/expenses/new" params={{ tripId: trip.id }} search={{ prefillMemberId: member.id }}><Plus /> Add purchase</Link></Button>}
        {access.can('wallet.add') && wallet.inHand > 0 && <Button variant="outline" size="sm" onClick={() => onMove({ type: 'RETURN', memberId: member.id })}><ArrowDownLeft /> Take back</Button>}
        {access.can('wallet.withdraw') && <Button variant="outline" size="sm" onClick={() => onMove({ type: 'GIVE', memberId: member.id })}><ArrowUpRight /> Give more</Button>}
        <Button variant="outline" size="sm" onClick={() => { void copy() }}><Copy /> Copy</Button>
      </div>
    </div>
  )
}

/** Everyone who was given wallet money, with what they paid for and what is left. */
export function CashCard({ trip, access }: { trip: TripDetails; access: TripAccess }) {
  const [open, setOpen] = useState<string | null>(null)
  const [move, setMove] = useState<CashMove | null>(null)
  const wallets = personWallets(trip)
  // People who still have money come first.
  const people = trip.trip_members.filter(({ id }) => wallets[id]!.given > 0)
    .sort((a, b) => Number(wallets[b.id]!.inHand > 0) - Number(wallets[a.id]!.inHand > 0) || a.name.localeCompare(b.name))
  if (!people.length && !access.can('wallet.withdraw')) return null

  return (
    <Card className="p-4 md:p-5"><section aria-labelledby="money-with-people">
      <SectionTitle id="money-with-people">Money with people</SectionTitle>
      {people.length === 0
        ? <p className="mt-2 text-sm text-muted-foreground">Give wallet money to someone who buys for the event, or who gets money back. You then see what they paid for and what is left.</p>
        : <ul className="mt-2 divide-y divide-border">
            {people.map(member => {
              const wallet = wallets[member.id]!
              return (
                <li key={member.id} className="py-1">
                  <button type="button" aria-expanded={open === member.id} onClick={() => setOpen(open === member.id ? null : member.id)}
                    className="flex w-full items-center gap-3 rounded-xl py-2 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <Avatar name={member.name} className="h-9 w-9" />
                    <span className="min-w-0 flex-1">
                      <span className="block break-words font-semibold">{member.name}</span>
                      <span className="block text-xs text-muted-foreground">{totals(wallet, trip.currency)}</span>
                    </span>
                    <span className="shrink-0 text-right"><Left wallet={wallet} currency={trip.currency} /></span>
                    <ChevronDown aria-hidden className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', open === member.id && 'rotate-180')} />
                  </button>
                  {open === member.id && <div className="pb-3"><PersonDetails trip={trip} member={member} wallet={wallet} access={access} onMove={setMove} /></div>}
                </li>
              )
            })}
          </ul>}
      <CashDialog trip={trip} move={move} onClose={() => setMove(null)} />
    </section></Card>
  )
}
