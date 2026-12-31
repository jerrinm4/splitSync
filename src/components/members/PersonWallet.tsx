import { ArrowDownLeft, Wallet } from 'lucide-react'
import { MoneyEntries } from '@/components/funds/MoneyEntries'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Money } from '@/components/ui/money'
import { SectionTitle } from '@/components/ui/page-header'
import type { PersonWallet as Amounts } from '@/lib/cash'
import type { Position } from '@/lib/expected'
import { moneyHistory } from '@/lib/member-money'
import { isSponsor, sponsorGave } from '@/lib/sponsors'
import { cn } from '@/lib/utils'
import type { TripDetails, TripMember } from '@/types/trip'

interface PersonWalletProps { trip: TripDetails; member: TripMember; wallet: Amounts; position: Position; /** Left out for people who may not do it. */ onTakeBack?: () => void }

/** How one person's amount came about: the sum, and below it every entry it is made of. */
export function PersonWallet({ trip, member, wallet, position, onTakeBack }: PersonWalletProps) {
  const { added, takenOut, given, returned, bought, inHand, putIn, share } = wallet
  const sponsor = isSponsor(member)
  const perHead = position.needed > share
  const above = Math.max(putIn - position.needed, 0)
  const rows = [
    { label: 'Added to the wallet', amount: added },
    { label: 'Paid for expenses', amount: bought },
    { label: `Given to ${member.name}`, amount: -given },
    { label: 'Taken back', amount: returned },
    { label: 'Taken out of the wallet', amount: -takenOut },
    // Money that is not spent yet is not a cost of theirs, so it does not lower what they put in. What a sponsor was given is their money back.
    { label: 'Still in hand', amount: sponsor ? 0 : inHand },
  ].filter(({ amount }) => amount !== 0)
  const line = (label: string, amount: number, strong = false) => (
    <div key={label} className={cn('flex justify-between gap-3 py-1.5', strong && 'border-t border-border font-bold')}>
      <dt className={cn('min-w-0 break-words', !strong && 'text-muted-foreground')}>{label}</dt>
      <dd className="shrink-0"><Money paise={Math.abs(amount)} currency={trip.currency} sign={strong ? undefined : amount < 0 ? '−' : '+'} /></dd>
    </div>
  )
  const entries = moneyHistory(trip, member.id)
  return (
    <Card className="p-4 md:p-5"><section aria-labelledby="person-wallet" className="space-y-3">
      <SectionTitle id="person-wallet">Person wallet</SectionTitle>
      {entries.length === 0 && share === 0
        ? <p className="flex items-center gap-2 py-1 text-sm text-muted-foreground"><Wallet aria-hidden="true" className="h-5 w-5" /> No money put in, given or spent yet.</p>
        : <dl className="text-sm">
            {rows.map(({ label, amount }) => line(label, amount))}
            {sponsor ? line('Gave', sponsorGave(wallet), true) : <>
              {line(putIn < 0 ? 'Got more than put in' : 'Put in', putIn, true)}
              {line(perHead ? 'Amount per head' : 'Share of the expenses', -position.needed)}
              {line(position.toPay > 0 ? 'Owes' : above === 0 ? 'Settled' : 'Gets back', position.toPay || above, true)}
            </>}
          </dl>}
      {perHead && share > 0 && <p className="text-xs text-muted-foreground">The share of the expenses so far is <Money paise={share} currency={trip.currency} />.</p>}
      {!sponsor && above > 0 && inHand > 0 && <p className="text-xs text-muted-foreground"><Money paise={Math.min(above, inHand)} currency={trip.currency} /> of it is in hand already{position.toGive > 0 && <>, so <Money paise={position.toGive} currency={trip.currency} /> is still to give</>}.</p>}
      {position.holding > 0 && <div className="flex items-center justify-between gap-3 rounded-xl bg-muted px-3 py-2.5 text-sm">
        <span><strong><Money paise={inHand} currency={trip.currency} /></strong> in hand, {position.toReturn < inHand && <><Money paise={position.toReturn} currency={trip.currency} /> of it </>}to spend or return</span>
        {onTakeBack && <Button type="button" variant="outline" size="sm" className="shrink-0 bg-card" onClick={onTakeBack}><ArrowDownLeft /> Take back</Button>}
      </div>}
      {entries.length > 0 && <div>
        <h3 className="text-xs font-semibold text-muted-foreground">Every entry</h3>
        <MoneyEntries label={`Money history of ${member.name}`} tripId={trip.id} currency={trip.currency} about="PUT_IN" entries={entries} />
      </div>}
    </section></Card>
  )
}
