import { useState } from 'react'
import { MemberOptions } from '@/components/members/MemberOptions'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useMoneySteps, type MoneyStep } from '@/features/funds/hooks/useMoneySteps'
import { useMoneyView } from '@/features/trips/hooks/useMoneyBoard'
import { useTripAccess } from '@/features/trips/hooks/useTripAccess'
import { useToast } from '@/hooks/use-toast'
import { moneyBoard, type MoneyView } from '@/lib/expected'
import { amountText, formatMoney, parseMoneyToPaise } from '@/lib/money'
import { isSponsor, peopleOf } from '@/lib/sponsors'
import type { TripDetails } from '@/types/trip'

/** A person's own money. ADD: they put it in. REMOVE: it is given back to them. Without a member, the person is chosen in the form. */
export interface WalletMove { type: 'ADD' | 'REMOVE'; memberId?: string; /** Filled in to start with. It can still be changed. */ amountPaise?: number }

const NOTE_LENGTH = 200

interface WalletDialogProps { trip: TripDetails; move: WalletMove | null; /** For pages that always count one way. Left out, it is what the person chose on the board. */ view?: MoneyView; onClose: () => void }

function WalletForm({ trip: current, move, view: fixedView, onClose }: WalletDialogProps & { move: WalletMove }) {
  // A change counts as soon as it is queued. Keep the amounts from before it while it is saving.
  const [saving, setSaving] = useState<TripDetails | null>(null)
  const trip = saving || current
  const adding = move.type === 'ADD'
  const access = useTripAccess(trip)
  const { view: chosenView, canChoose } = useMoneyView(trip)
  const view = fixedView ?? chosenView
  const [memberId, setMemberId] = useState(move.memberId || '')
  const [receiverId, setReceiverId] = useState('')
  const [amount, setAmount] = useState(move.amountPaise ? amountText(move.amountPaise) : '')
  const [note, setNote] = useState('')
  const [tried, setTried] = useState(false)
  const steps = useMoneySteps()
  const { toast } = useToast()
  const { inWallet, withPeople, positions, wallets } = moneyBoard(trip, view)

  const money = (paise: number) => formatMoney(paise, trip.currency)
  const nameOf = (id: string) => trip.trip_members.find(member => member.id === id)?.name
  const name = nameOf(memberId) || ''
  const receiver = receiverId && nameOf(receiverId)
  const sponsor = isSponsor(trip.trip_members.find(member => member.id === memberId))
  const position = positions[memberId]
  const paise = parseMoneyToPaise(amount)
  const tooMuch = !adding && paise > Math.max(inWallet, 0)
  const amountError = tooMuch ? `Only ${money(Math.max(inWallet, 0))} is in the wallet.` : tried && paise <= 0 ? 'Enter an amount above 0.' : ''
  const memberError = tried && !name

  const gets = !sponsor && position?.label === 'Gets back' ? position.amount : 0
  // At the end people get what is left by the real cost, also when the board still shows the amount per head.
  const byCost = !adding && !sponsor && canChoose && view === 'PER_HEAD' ? moneyBoard(trip, 'ACTUAL').positions[memberId] : undefined
  const costGets = byCost?.label === 'Gets back' && byCost.amount !== gets ? byCost.amount : 0
  const toPay = position?.label === 'Owes' ? position.amount : 0
  const fills = (adding ? [{ paise: toPay, text: `Fill ${money(toPay)} left` }] : [{ paise: gets, text: `Fill ${money(gets)} to give back` }, { paise: costGets, text: `Fill ${money(costGets)} by actual cost` }])
    .filter(fill => fill.paise > 0 && (adding || fill.paise <= inWallet))
  const warning = !adding && !sponsor && !tooMuch && paise > Math.max(gets, costGets) ? `${money(paise - Math.max(gets, costGets))} more than ${name} gets back. ${name} then has to pay it again.` : ''

  const after = () => {
    if (paise <= 0) return `${money(inWallet)} is in the wallet.${withPeople.amount > 0 ? ` ${money(withPeople.amount)} is with people.` : ''}`
    if (receiver) return `After this: ${receiver} has ${money((wallets[receiverId]?.inHand || 0) + paise)} to spend for the event. The wallet stays at ${money(inWallet)}.`
    return `After this: ${money(inWallet + (adding ? paise : -paise))} in the wallet.`
  }

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    setTried(true)
    if (saving || !name || paise <= 0 || tooMuch) return
    setSaving(trip)
    const text = note.trim()
    const records: MoneyStep[] = [{ type: move.type, memberId, amountPaise: paise, note: text }]
    // It never was in the wallet, but it counts as put in by one person and given to the other.
    if (receiver) records.push({ type: 'GIVE', memberId: receiverId, amountPaise: paise, note: `From ${name}${text && `: ${text}`}`.slice(0, NOTE_LENGTH) })
    try {
      const refused = await steps.mutateAsync({ tripId: trip.id, steps: records })
      if (refused.length === records.length) throw new Error(refused[0]!.message)
      if (refused.length) {
        toast({
          title: refused[0]!.step.type === 'GIVE' ? `${money(paise)} was added to the wallet, but not given to ${receiver}` : `${money(paise)} was given to ${receiver}, but not added for ${name}`,
          description: refused[0]!.message, variant: 'destructive',
        })
      } else toast({ title: !adding ? `${money(paise)} given back to ${name}` : receiver ? `${money(paise)} from ${name}, received by ${receiver}` : `${money(paise)} added to the wallet` })
      onClose()
    } catch (error) {
      setSaving(null)
      toast({ title: 'This was not saved', description: error instanceof Error ? error.message : undefined, variant: 'destructive' })
    }
  }

  return (
    <form onSubmit={save} noValidate className="space-y-4">
      {!move.memberId && <div className="space-y-2">
        <Label htmlFor="wallet-member">Member</Label>
        <Select id="wallet-member" value={memberId} aria-invalid={memberError} aria-describedby={memberError ? 'wallet-member-error' : undefined} onChange={event => setMemberId(event.target.value)}>
          <option value="">Choose a member</option>
          <MemberOptions members={access.closed ? peopleOf(trip) : trip.trip_members} />
        </Select>
        {memberError && <p id="wallet-member-error" role="alert" className="text-sm text-destructive">Choose who puts the money in.</p>}
      </div>}
      <div className="space-y-2">
        <Label htmlFor="wallet-amount">Amount (₹)</Label>
        <Input id="wallet-amount" value={amount} inputMode="decimal" autoComplete="off" placeholder="0" aria-invalid={!!amountError} aria-describedby={amountError ? 'wallet-amount-error' : 'wallet-amount-after'} onChange={event => setAmount(event.target.value)} className="h-14 text-2xl font-bold tabular-nums md:h-12 md:text-xl" />
        {fills.length > 0 && <div className="flex flex-wrap gap-2">{fills.map(fill => <Button key={fill.text} type="button" variant="outline" size="sm" onClick={() => setAmount(amountText(fill.paise))}>{fill.text}</Button>)}</div>}
        {amountError && <p id="wallet-amount-error" role="alert" className="text-sm text-destructive">{amountError}</p>}
        {warning && <p role="status" className="text-sm text-warning">{warning}</p>}
        {!amountError && <p id="wallet-amount-after" className="text-sm text-muted-foreground">{after()}</p>}
      </div>
      {adding && access.can('wallet.withdraw') && <div className="space-y-2">
        <Label htmlFor="wallet-receiver">Who received it?</Label>
        <Select id="wallet-receiver" value={receiverId} onChange={event => setReceiverId(event.target.value)}>
          <option value="">The wallet</option>
          <MemberOptions members={peopleOf(trip).filter(member => member.status !== 'INACTIVE')} />
        </Select>
        {receiver && <p className="text-xs text-muted-foreground">It is added for {name || 'the member'}, and given to {receiver} to spend for the event.</p>}
      </div>}
      <div className="space-y-2">
        <Label htmlFor="wallet-note">Note (optional)</Label>
        <Textarea id="wallet-note" rows={2} value={note} maxLength={NOTE_LENGTH} autoComplete="off" onChange={event => setNote(event.target.value)} />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={!!saving}>{saving ? 'Saving...' : adding ? 'Add money' : 'Give back'}</Button>
      </DialogFooter>
    </form>
  )
}

export function WalletDialog({ trip, move, view, onClose }: WalletDialogProps) {
  const member = trip.trip_members.find(({ id }) => id === move?.memberId)
  const name = member?.name
  const adding = move?.type !== 'REMOVE'
  return (
    <Dialog open={!!move} onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{adding ? 'Add money' : `Give money back to ${name}`}</DialogTitle>
          <DialogDescription>{adding ? `Money ${name || 'someone'} puts in for the event.` : `${name}'s own money, out of the shared wallet. It lowers what ${name} ${isSponsor(member) ? 'gave' : 'paid'}.`}</DialogDescription>
        </DialogHeader>
        {move && <WalletForm trip={trip} move={move} view={view} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}
