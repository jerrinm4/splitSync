import { Fold } from '@/components/closing/Fold'
import { PersonRow } from '@/components/closing/PersonRow'
import { Card } from '@/components/ui/card'
import type { ClosingSheet } from '@/lib/closing'
import { formatMoney } from '@/lib/money'
import { isSponsor, sponsorGave } from '@/lib/sponsors'
import type { TripDetails, TripMember } from '@/types/trip'

const count = (people: number) => people === 1 ? '1 person' : `${people} people`

/** The people there is nothing left to do for. Closed at first, so it does not hide who still has to pay. */
export function PeopleCard({ trip, sheet, onPart }: { trip: TripDetails; sheet: ClosingSheet; onPart?: (member: TripMember) => void }) {
  const { done, absent, board } = sheet
  if (!done.length && !absent.length) return null
  const money = (paise: number) => formatMoney(paise, trip.currency)
  const absentText = (member: TripMember) => {
    const wallet = board.wallets[member.id]!
    if (isSponsor(member)) return `${money(sponsorGave(wallet))} stays as a sponsor`
    return wallet.putIn > 0 ? `Gets back ${money(wallet.putIn)}` : 'Nothing to pay or get'
  }
  return (
    <Card className="px-4 py-1 md:px-5"><ul className="divide-y divide-border">
      {done.length > 0 && <Fold title="Settled" count={count(done.length)}>
        <ul className="divide-y divide-border rounded-xl bg-muted/50 px-3">{done.map(({ member, putIn, share }) => <PersonRow key={member.id} tripId={trip.id} member={member} onPart={onPart} detail={`${money(putIn)} paid, ${money(share)} share`} />)}</ul>
      </Fold>}
      {absent.length > 0 && <Fold title="Did not take part" count={count(absent.length)}>
        <ul className="divide-y divide-border rounded-xl bg-muted/50 px-3">{absent.map(member => <PersonRow key={member.id} tripId={trip.id} member={member} onPart={onPart} detail={absentText(member)} />)}</ul>
      </Fold>}
    </ul></Card>
  )
}
