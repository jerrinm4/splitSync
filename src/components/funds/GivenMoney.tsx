import { useState } from 'react'
import { MoneyEntries } from '@/components/funds/MoneyEntries'
import { Segmented } from '@/components/ui/segmented'
import { SumLine } from '@/components/ui/sum-line'
import type { PersonWallet } from '@/lib/cash'
import { passbook } from '@/lib/member-money'
import type { TripDetails, TripMember } from '@/types/trip'

const expenses = (count: number) => count === 1 ? '1 expense' : `${count} expenses`

/** The wallet money one person was given: the sum, and below it a passbook that says what was left after every entry. */
export function GivenMoney({ trip, member, wallet }: { trip: TripDetails; member: TripMember; wallet: PersonWallet }) {
  const [show, setShow] = useState<'ALL' | 'GIVE' | 'SPEND'>('ALL')
  const entries = passbook(trip, member.id)
  const [got, spent] = (['GIVE', 'SPEND'] as const).map(kind => entries.filter(entry => entry.kind === kind).length)
  const money = (label: string, paise: number, strong = false) => <SumLine label={label} paise={paise} currency={trip.currency} strong={strong} />
  return (
    <div className="space-y-3">
      <dl className="text-sm">
        {money('Got', wallet.given)}
        {money(`Spent on ${expenses(spent!)}`, wallet.spent - wallet.over)}
        {wallet.returned > 0 && money('Taken back', wallet.returned)}
        {money('Left', wallet.inHand, true)}
      </dl>
      {got! > 0 && spent! > 0 && <Segmented label="Which entries" value={show} onChange={setShow} options={[{ value: 'ALL', label: 'All' }, { value: 'GIVE', label: `Got (${got})` }, { value: 'SPEND', label: `Spent (${spent})` }]} />}
      <MoneyEntries label={`Given money of ${member.name}`} tripId={trip.id} currency={trip.currency} entries={show === 'ALL' ? entries : entries.filter(({ kind }) => kind === show)} />
    </div>
  )
}
