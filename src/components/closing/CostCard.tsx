import { Fold } from '@/components/closing/Fold'
import { PersonRow } from '@/components/closing/PersonRow'
import { Card } from '@/components/ui/card'
import { Money } from '@/components/ui/money'
import { SectionTitle } from '@/components/ui/page-header'
import type { ClosingSheet } from '@/lib/closing'
import { formatMoney } from '@/lib/money'
import { isSponsor } from '@/lib/sponsors'
import type { TripDetails, TripMember } from '@/types/trip'

const count = (people: number) => people === 1 ? '1 person' : `${people} people`

/** What was spent, and what each person has to pay for, group by group. */
export function CostCard({ trip, sheet, onPart }: { trip: TripDetails; sheet: ClosingSheet; onPart?: (member: TripMember) => void }) {
  const { costs, expenses, spent, sponsorMoney, sponsorUsed, sponsors, board } = sheet
  const money = (paise: number) => formatMoney(paise, trip.currency)
  return (
    <Card className="px-4 pb-2 pt-2.5 md:px-5 md:pb-3 md:pt-4">
      <section aria-labelledby="closing-costs">
        <SectionTitle id="closing-costs" action={<strong className="shrink-0 text-xl tabular-nums">{money(spent)}</strong>}>What it cost</SectionTitle>
        <p className="text-sm text-muted-foreground">{expenses} {expenses === 1 ? 'expense' : 'expenses'}{sponsorUsed > 0 && `. Sponsors pay ${money(sponsorUsed)} of it`}.</p>
        <ul className="mt-1 divide-y divide-border">
          {costs.map(({ id, name, people, costs: cost, sponsored, share, lowest, highest }) => {
            const mixed = highest - lowest > expenses + 1
            return (
              <Fold key={id} title={name || (people.length === 1 ? people[0]!.name : 'Same share')} count={count(people.length)} unit={mixed || people.length === 1 ? undefined : 'each'}
                value={mixed ? <><Money paise={lowest} currency={trip.currency} /> to <Money paise={highest} currency={trip.currency} /></> : <Money paise={share} currency={trip.currency} />}
                detail={mixed ? 'Not everyone is in the same expenses' : sponsored > 0 ? `${money(cost)} costs − ${money(sponsored)} from sponsors` : undefined}>
                <ul className="divide-y divide-border rounded-xl bg-muted/50 px-3">{people.map(member => <PersonRow key={member.id} tripId={trip.id} member={member} onPart={onPart} value={mixed ? <Money paise={board.wallets[member.id]!.share} currency={trip.currency} /> : undefined} />)}</ul>
              </Fold>
            )
          })}
          {sponsors.length > 0 && <Fold title="Sponsors" count={String(sponsors.length)} value={<Money paise={sponsorMoney} currency={trip.currency} />} detail="Split equally, so everyone pays less">
            <ul className="divide-y divide-border rounded-xl bg-muted/50 px-3">{sponsors.map(({ member, gave }) => <PersonRow key={member.id} tripId={trip.id} member={member} detail={isSponsor(member) ? member.sponsor_label : undefined} value={<Money paise={gave} currency={trip.currency} />} />)}</ul>
          </Fold>}
        </ul>
      </section>
    </Card>
  )
}
