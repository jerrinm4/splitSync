import { CircleCheck } from 'lucide-react'
import { Fold } from '@/components/closing/Fold'
import { PersonRow } from '@/components/closing/PersonRow'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Money } from '@/components/ui/money'
import { SectionTitle } from '@/components/ui/page-header'
import type { ClosingSheet } from '@/lib/closing'
import { settleStep, type SettleStep } from '@/lib/expected'
import { formatMoney } from '@/lib/money'
import type { TripDetails, TripMember } from '@/types/trip'

const count = (people: number) => people === 1 ? '1 person' : `${people} people`
const STEP_TEXT = { COLLECT: 'Collect', GIVE_BACK: 'Give back', SETTLE: 'Settle' }
const STEP_LABEL = { COLLECT: 'Collect from', GIVE_BACK: 'Give back to', SETTLE: 'Settle with' }

export interface PayProps {
  trip: TripDetails
  sheet: ClosingSheet
  /** What this person may do with the wallet. */
  can: { add: boolean; withdraw: boolean }
  onStep: (step: SettleStep, memberId: string, amountPaise: number) => void
  onPart?: (member: TripMember) => void
}

function StepButton({ sheet, member, amount, can, onStep }: Pick<PayProps, 'sheet' | 'can' | 'onStep'> & { member: TripMember; amount: number }) {
  const step = settleStep(sheet.board.positions[member.id]!, can)
  return step ? <Button type="button" variant="secondary" size="sm" className="rounded-full text-primary" aria-label={`${STEP_LABEL[step]} ${member.name}`} onClick={() => onStep(step, member.id, amount)}>{STEP_TEXT[step]}</Button> : null
}

/** Who still has to pay. People with the same reason are one line, so the reason is written once. */
export function CollectCard({ trip, sheet, can, onStep, onPart }: PayProps) {
  const { collect, result } = sheet
  const money = (paise: number) => formatMoney(paise, trip.currency)
  return (
    <Card className="px-4 pb-2 pt-2.5 md:px-5 md:pb-3 md:pt-4">
      <section aria-labelledby="closing-collect">
        <SectionTitle id="closing-collect" action={<strong className="shrink-0 text-xl tabular-nums">{money(result.collect.amount)}</strong>}>To collect</SectionTitle>
        {!collect.length && <p className="flex items-center gap-2 py-2 text-sm text-muted-foreground"><CircleCheck aria-hidden="true" className="h-5 w-5 text-positive" /> Nobody has to pay anything.</p>}
        <ul className="divide-y divide-border">
          {collect.map(({ id, name, people, putIn, share, exact, amount }) => (
            <Fold key={id} title={`${name ? `${name}, paid` : 'Paid'} ${money(putIn)}`} count={count(people.length)} value={<Money paise={amount} currency={trip.currency} tone="negative" />} unit={people.length > 1 ? 'each' : undefined}
              detail={`${money(share)} share − ${money(putIn)} paid${exact === amount ? '' : ` = ${money(exact)}`}`}>
              <ul className="divide-y divide-border rounded-xl bg-muted/50 px-3">
                {people.map(member => <PersonRow key={member.id} tripId={trip.id} member={member} onPart={onPart} action={<StepButton sheet={sheet} member={member} amount={amount} can={can} onStep={onStep} />} />)}
              </ul>
            </Fold>
          ))}
        </ul>
      </section>
    </Card>
  )
}

export function GiveCard({ trip, sheet, can, onStep, onPart }: PayProps) {
  const { give, result, missing } = sheet
  const money = (paise: number) => formatMoney(paise, trip.currency)
  return (
    <Card className="px-4 pb-2 pt-2.5 md:px-5 md:pb-3 md:pt-4">
      <section aria-labelledby="closing-give">
        <SectionTitle id="closing-give" action={<strong className="shrink-0 text-xl tabular-nums">{money(result.give.amount)}</strong>}>To give back</SectionTitle>
        {!give.length && <p className="flex items-center gap-2 py-2 text-sm text-muted-foreground"><CircleCheck aria-hidden="true" className="h-5 w-5 text-positive" /> Nobody gets money back.</p>}
        {missing > 0 && <p className="my-1 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm">The wallet has {money(sheet.board.inWallet)}. Collect <strong>{money(missing)}</strong> first to give everyone their money.</p>}
        <ul className="divide-y divide-border">
          {give.map(({ member, putIn, share, kept, amount }) => (
            <PersonRow key={member.id} tripId={trip.id} member={member} onPart={onPart} value={<Money paise={amount} currency={trip.currency} tone="positive" />}
              detail={`${money(putIn)} paid − ${money(share)} share${kept > 0 ? ` − ${money(kept)} in hand already` : ''}`} action={<StepButton sheet={sheet} member={member} amount={amount} can={can} onStep={onStep} />} />
          ))}
        </ul>
      </section>
    </Card>
  )
}

/** Wallet money that people got to buy things with and still have. Nothing to do with their own money. */
export function HoldCard({ trip, sheet, can, onStep }: PayProps) {
  const { hold, result } = sheet
  if (!hold.length) return null
  const money = (paise: number) => formatMoney(paise, trip.currency)
  return (
    <Card className="px-4 pb-2 pt-2.5 md:px-5 md:pb-3 md:pt-4">
      <section aria-labelledby="closing-hold">
        <SectionTitle id="closing-hold" action={<strong className="shrink-0 text-xl tabular-nums">{money(result.hold.amount)}</strong>}>Event money to return</SectionTitle>
        <p className="text-sm text-muted-foreground">Given to buy for the event, and not spent.</p>
        <ul className="divide-y divide-border">
          {hold.map(({ member, given, spent, returned, inHand, amount }) => (
            <PersonRow key={member.id} tripId={trip.id} member={member} value={<Money paise={amount} currency={trip.currency} tone="warning" />} action={<StepButton sheet={sheet} member={member} amount={amount} can={can} onStep={onStep} />}
              detail={`Got ${money(given)}, spent ${money(spent)}${returned > 0 ? `, returned ${money(returned)}` : ''}${inHand > amount ? `. ${money(inHand - amount)} of it is theirs to keep` : ''}`} />
          ))}
        </ul>
      </section>
    </Card>
  )
}
