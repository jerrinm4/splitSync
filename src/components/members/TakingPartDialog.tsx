import { useMemo, useState, type ReactNode } from 'react'
import { format } from 'date-fns'
import { ExpensePicker } from '@/components/expenses/ExpensePicker'
import { Button } from '@/components/ui/button'
import { ChoiceList } from '@/components/ui/choice-list'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Money } from '@/components/ui/money'
import { Select } from '@/components/ui/select'
import { afterSteps, expensesOf, leavingSteps, otherShares, returningSteps, whyNotSponsor, type Leaving, type LeavingSteps } from '@/features/members/taking-part'
import { useTakingPart } from '@/features/members/hooks/useTakingPart'
import { useUpdateMember } from '@/features/members/hooks/useMembers'
import { useToast } from '@/hooks/use-toast'
import { fromDateOnly } from '@/lib/dates'
import { moneyBoard } from '@/lib/expected'
import { formatMoney, parseMoneyToPaise } from '@/lib/money'
import type { TripAccess } from '@/lib/permissions'
import { isSponsor } from '@/lib/sponsors'
import type { TripDetails, TripMember } from '@/types/trip'

interface Props { trip: TripDetails; member: TripMember; access: TripAccess; onClose: () => void }

const reason = (error: unknown) => error instanceof Error ? error.message : 'Please try again.'
const expensesText = (amount: number) => amount === 1 ? '1 expense' : `${amount} expenses`

/** What the change does to this person and to everyone else, before it is saved. */
function Result({ trip, after, member, givenNow = 0 }: { trip: TripDetails; after: TripDetails; member: TripMember; /** Money that goes back to them with the change itself. */ givenNow?: number }) {
  const person = after.trip_members.find(({ id }) => id === member.id)!
  const { label, amount } = moneyBoard(after, 'ACTUAL').positions[member.id]!
  const money = (paise: number) => formatMoney(paise, trip.currency)
  const others = otherShares(trip, after, member.id)
  return (
    <section aria-labelledby="part-result" className="rounded-xl bg-muted px-3 py-2.5 text-sm">
      <h3 id="part-result" className="font-semibold">Result</h3>
      <dl>
        <div className="flex justify-between gap-3 py-1"><dt className="min-w-0 break-words text-muted-foreground">{member.name}</dt>
          <dd className="shrink-0 font-medium">{isSponsor(person) ? givenNow > 0 ? `gets ${money(givenNow)} now` : 'pays and gets nothing more' : label === 'Settled' ? 'settled' : label === 'Owes' ? `has to pay ${money(amount)}` : `gets back ${money(amount)}`}</dd></div>
        {others.map(({ id, name, before, after: now }) => (
          <div key={id} className="flex flex-wrap justify-between gap-x-3 py-1"><dt className="min-w-0 break-words text-muted-foreground">{name}</dt>
            <dd className="tabular-nums">{before === now ? <Money paise={now} currency={trip.currency} /> : <><Money paise={before} currency={trip.currency} tone="muted" /> <span aria-label="becomes">→</span> <Money paise={now} currency={trip.currency} className="font-semibold" /></>}</dd></div>
        ))}
      </dl>
    </section>
  )
}

function Frame({ title, description, saving, onClose, children }: { title: string; description: string; saving: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <Dialog open onOpenChange={() => { if (!saving) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  )
}

function Buttons({ saving, disabled, label, onClose, onSave }: { saving: boolean; disabled?: boolean; label: string; onClose: () => void; onSave: () => void }) {
  return (
    <DialogFooter>
      <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancel</Button>
      <Button type="button" disabled={saving || disabled} onClick={onSave}>{saving ? 'Saving...' : label}</Button>
    </DialogFooter>
  )
}

/** Keeps the event as it was while the changes are saved one by one. Otherwise the window would count with half of them. */
function useSaving(current: TripDetails, member: TripMember, leaving: boolean, onClose: () => void) {
  const [saving, setSaving] = useState<TripDetails | null>(null)
  const { mutateAsync } = useTakingPart()
  const { toast } = useToast()
  const save = async (steps: LeavingSteps) => {
    if (saving) return
    setSaving(current)
    try {
      await mutateAsync({ tripId: current.id, name: member.name, leaving, steps })
      toast({ title: leaving ? `${member.name} is not taking part` : `${member.name} takes part again`, description: steps.expenses.length ? `${expensesText(steps.expenses.length)} split again.` : undefined })
      onClose()
    } catch (error) {
      setSaving(null)
      toast({ title: 'This was not saved completely', description: reason(error).trim(), variant: 'destructive' })
    }
  }
  return { trip: saving || current, saving: !!saving, save }
}

/** Someone who did not come, or stopped halfway: which costs are theirs, and what happens with what they paid. */
function NotTakingPart({ trip: current, member: currentMember, access, onClose }: Props) {
  const { trip, saving, save } = useSaving(current, currentMember, true, onClose)
  const member = trip.trip_members.find(({ id }) => id === currentMember.id)!
  const { free, byHand } = useMemo(() => expensesOf(trip, member, access), [trip, member, access])
  const board = useMemo(() => moneyBoard(trip, 'ACTUAL'), [trip])
  const days = useMemo(() => [...new Set(free.map(({ expense_date }) => expense_date.slice(0, 10)))].sort(), [free])
  const [costs, setCosts] = useState<Leaving['costs']>('NONE')
  const [day, setDay] = useState(days.at(-2) || '')
  const [out, setOut] = useState<string[]>([])
  const [chosenMoney, setMoney] = useState<Leaving['money']>('SPONSOR')
  const [keepText, setKeep] = useState('')

  const money = (paise: number) => formatMoney(paise, trip.currency)
  const { putIn } = board.wallets[member.id]!
  const noSponsor = whyNotSponsor(trip, member, board, byHand)
  const canGive = access.can('wallet.withdraw')
  const choice = noSponsor || chosenMoney === 'PART' && !canGive ? 'BACK' : chosenMoney
  const asksMoney = costs === 'NONE' && putIn > 0
  const keep = parseMoneyToPaise(keepText)
  const rest = putIn - keep
  const keepError = !asksMoney || choice !== 'PART' ? '' : keep <= 0 || rest <= 0 ? `Enter an amount below ${money(putIn)}.` : rest > Math.max(board.inWallet, 0) ? `The wallet has ${money(Math.max(board.inWallet, 0))}, and ${money(rest)} has to go back.` : ''
  const incomplete = !!keepError || (costs === 'CHOSEN' && !out.length && free.length > 0)
  const leaving: Leaving = { costs, day, out, money: asksMoney ? choice : 'BACK', keep }
  // The id of a new wallet entry is made anew each time, so the changes that are saved are made when Save is pressed.
  const after = incomplete ? undefined : afterSteps(trip, leavingSteps(trip, member, leaving, free))

  return (
    <Frame title={`${member.name} is not taking part`} saving={saving} onClose={onClose}
      description={putIn > 0 ? `Paid ${money(putIn)}. They are left out of new expenses, and you can undo this at any time.` : 'They are left out of new expenses, and you can undo this at any time.'}>
      <div className="space-y-4">
        {free.length > 0 && <ChoiceList title="Which costs are theirs?" value={costs} onChange={setCosts} choices={[
          { value: 'NONE', label: 'None, did not come', help: `Taken out of ${expensesText(free.length)}` },
          ...(days.length > 1 ? [{ value: 'UNTIL' as const, label: 'Until a day', help: 'Left early, and pays for everything before that', children: (
            <Select aria-label="Last day they pay for" value={day} onChange={event => setDay(event.target.value)}>
              {days.slice(0, -1).map(item => <option key={item} value={item}>Up to and with {format(fromDateOnly(item), 'd MMM yyyy')}</option>)}
            </Select>) }] : []),
          { value: 'CHOSEN', label: 'I choose the expenses' },
        ]} />}
        {costs === 'CHOSEN' && <ExpensePicker title="Take out of these expenses" expenses={free} chosen={out} onChosen={setOut} currency={trip.currency} people={now => now - 1} />}
        {byHand.length > 0 && <div className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2.5 text-sm">
          <p className="font-semibold">Stays in {expensesText(byHand.length)}</p>
          <p className="text-muted-foreground">{byHand.map(({ title }) => title).join(', ')}. {access.can('expenses.edit') ? 'These are not split equally, or only for this person. Change them by hand.' : 'You cannot change these.'}</p>
        </div>}
        {asksMoney && <ChoiceList title="What happens with their money?" value={choice} onChange={setMoney} choices={[
          { value: 'SPONSOR', label: 'Stays as a sponsor', side: money(putIn), disabled: !!noSponsor, help: noSponsor || "It lowers everyone's share. They pay and get nothing more." },
          { value: 'BACK', label: 'Give it back', side: money(putIn), help: 'They show under To give back' },
          ...(canGive ? [{ value: 'PART' as const, label: 'Keep a part', disabled: !!noSponsor, help: 'The rest is given back now', children: (
            <div className="space-y-1.5">
              <Input aria-label="How much stays (₹)" inputMode="decimal" autoComplete="off" placeholder="0" value={keepText} onChange={event => setKeep(event.target.value)} aria-invalid={!!keepText && !!keepError} aria-describedby="keep-text" />
              <p id="keep-text" className={keepText && keepError ? 'text-sm text-destructive' : 'text-xs text-muted-foreground'}>{keepText && keepError || (keepError ? 'How much stays for the event.' : `${money(rest)} goes back to ${member.name}.`)}</p>
            </div>) }] : []),
        ]} />}
        {after && <Result trip={trip} after={after} member={member} givenNow={asksMoney && choice === 'PART' ? rest : 0} />}
        <Buttons saving={saving} disabled={incomplete} label="Save" onClose={onClose} onSave={() => { void save(leavingSteps(trip, member, leaving, free)) }} />
      </div>
    </Frame>
  )
}

/** Undoes it: back into new expenses, into the chosen earlier ones, and no longer a sponsor if that is what they became. */
function TakesPartAgain({ trip: current, member: currentMember, access, onClose }: Props) {
  const { trip, saving, save } = useSaving(current, currentMember, false, onClose)
  const member = trip.trip_members.find(({ id }) => id === currentMember.id)!
  const sponsor = isSponsor(member)
  const expenses = trip.expenses.filter(expense => expense.split_method === 'EQUAL' && access.canEditExpense(expense) && !expense.expense_splits.some(share => share.member_id === currentMember.id))
  const [chosen, setChosen] = useState<string[]>([])
  const [as, setAs] = useState<'PERSON' | 'SPONSOR'>('PERSON')
  const asSponsor = sponsor && as === 'SPONSOR'
  const back = expenses.filter(({ id }) => !asSponsor && chosen.includes(id))
  const steps = returningSteps(member, back, asSponsor)
  return (
    <Frame title={`${member.name} takes part again`} description="They can be chosen in new expenses again." saving={saving} onClose={onClose}>
      <div className="space-y-4">
        {sponsor && <ChoiceList title="How?" value={as} onChange={setAs} choices={[
          { value: 'PERSON', label: 'Shares the costs again', help: 'What they gave counts as paid for their own share' }, { value: 'SPONSOR', label: 'Stays a sponsor' },
        ]} />}
        {!asSponsor && <ExpensePicker title="Put back in these expenses" help="Only expenses that are split equally." expenses={expenses} chosen={chosen} onChosen={setChosen} currency={trip.currency} people={now => now + 1} />}
        {!asSponsor && <Result trip={trip} after={afterSteps(trip, steps)} member={member} />}
        <Buttons saving={saving} label="Save" onClose={onClose} onSave={() => { void save(steps) }} />
      </div>
    </Frame>
  )
}

/** A sponsor has no share, so there is nothing to choose. */
function DisableSponsor({ trip, member, onClose }: Props) {
  const updateMember = useUpdateMember()
  const { toast } = useToast()
  const save = async () => {
    try {
      await updateMember.mutateAsync({ tripId: trip.id, memberId: member.id, name: member.name, status: 'INACTIVE' })
      toast({ title: `${member.name} is disabled` })
      onClose()
    } catch (error) { toast({ title: 'This was not saved', description: reason(error), variant: 'destructive' }) }
  }
  return (
    <Frame title="Disable sponsor?" description="What they gave stays in the event. You can enable them again at any time." saving={updateMember.isPending} onClose={onClose}>
      <Buttons saving={updateMember.isPending} label="Disable" onClose={onClose} onSave={() => { void save() }} />
    </Frame>
  )
}

export function TakingPartDialog(props: Props) {
  // What was true when it opened, so the window does not change into the other one while it is saving.
  const [Body] = useState(() => props.member.status === 'INACTIVE' ? TakesPartAgain : isSponsor(props.member) ? DisableSponsor : NotTakingPart)
  return <Body {...props} />
}
