import { Wallet } from 'lucide-react'
import { MoneyEntries } from '@/components/funds/MoneyEntries'
import { Card } from '@/components/ui/card'
import { Money } from '@/components/ui/money'
import { SectionTitle } from '@/components/ui/page-header'
import { SumLine } from '@/components/ui/sum-line'
import type { PersonWallet } from '@/lib/cash'
import type { Position } from '@/lib/expected'
import { isOwn, moneyHistory } from '@/lib/member-money'
import { isSponsor, sponsorGave } from '@/lib/sponsors'
import type { TripDetails, TripMember } from '@/types/trip'

/** What one person paid with their own money, against what they should pay. Wallet money they were given is never part of it. */
export function OwnMoney({ trip, member, wallet, position }: { trip: TripDetails; member: TripMember; wallet: PersonWallet; position: Position }) {
  const { added, takenOut, own, inHand, putIn, costs, sponsored, share } = wallet
  const { needed, settle } = position
  const sponsor = isSponsor(member)
  const perHead = needed > share
  const entries = moneyHistory(trip, member.id).filter(isOwn)
  const rows = [
    { label: 'Added to the wallet', amount: added },
    { label: 'Paid from own pocket', amount: own },
    // A sponsor buys nothing, so wallet money they were given is their own money back.
    { label: 'Given back', amount: -takenOut - (sponsor ? inHand : 0) },
  ].filter(({ amount }) => amount !== 0)
  return (
    <Card className="p-4 md:p-5"><section aria-labelledby="own-money" className="space-y-3">
      <SectionTitle id="own-money">Own money</SectionTitle>
      {entries.length === 0 && needed === 0
        ? <p className="flex items-center gap-2 py-1 text-sm text-muted-foreground"><Wallet aria-hidden="true" className="h-5 w-5" /> Nothing paid with their own money yet.</p>
        : <dl className="text-sm">
            {rows.map(({ label, amount }) => <SumLine key={label} label={label} paise={amount} currency={trip.currency} signed />)}
            {sponsor ? <SumLine label="Gave" paise={sponsorGave(wallet)} currency={trip.currency} strong /> : <>
              <SumLine label="Paid" paise={putIn} currency={trip.currency} strong />
              <SumLine label={perHead ? 'Amount per head' : 'Share of the costs'} paise={perHead ? -needed : -costs} currency={trip.currency} signed />
              {!perHead && sponsored > 0 && <SumLine label="Paid by sponsors" paise={sponsored} currency={trip.currency} signed />}
              <SumLine label={settle.pay > 0 ? 'Left to pay' : settle.back > 0 ? 'Paid extra' : 'Even'} paise={settle.pay || settle.back} currency={trip.currency} strong />
            </>}
          </dl>}
      {perHead && share > 0 && <p className="text-xs text-muted-foreground">The share of the costs so far is <Money paise={share} currency={trip.currency} />{sponsored > 0 && <>, after <Money paise={sponsored} currency={trip.currency} /> from sponsors</>}.</p>}
      {entries.length > 0 && <MoneyEntries label={`Own money of ${member.name}`} tripId={trip.id} currency={trip.currency} entries={entries} />}
    </section></Card>
  )
}
