import { useState } from 'react'
import { MemberOptions } from '@/components/members/MemberOptions'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useMoveCash } from '@/features/funds/hooks/useCash'
import { useMoneyView } from '@/features/trips/hooks/useMoneyBoard'
import { useToast } from '@/hooks/use-toast'
import { NO_MONEY } from '@/lib/cash'
import { moneyBoard, type Position } from '@/lib/expected'
import { amountText, formatMoney, parseMoneyToPaise } from '@/lib/money'
import { peopleOf } from '@/lib/sponsors'
import type { CashHandover, TripDetails } from '@/types/trip'

/** Giving wallet money to someone who buys for the event, or taking it back. Without a member, the person is chosen in the form. */
export interface CashMove { type: CashHandover['type']; memberId?: string; /** Filled in to start with. It can still be changed. */ amountPaise?: number }

const nameIn = (trip: TripDetails, id: string | undefined) => trip.trip_members.find(member => member.id === id)?.name

/** "Rahul has ₹300 of given money and owes ₹200", "Rahul gets ₹500 back" or "Rahul is settled". */
function describePosition(name: string, { label, amount, settle: { given } }: Position, money: (paise: number) => string) {
  const parts = [given > 0 && `has ${money(given)} of given money`, label === 'Owes' && `owes ${money(amount)}`, label === 'Gets back' && `gets ${money(amount)} back`].filter(Boolean)
  return `${name} ${parts.length ? parts.join(' and ') : 'is settled'}`
}

function CashForm({ trip: current, move, onClose }: { trip: TripDetails; move: CashMove; onClose: () => void }) {
  // A change counts as soon as it is queued. Keep the amounts from before it, or the form says there is not enough while it is saving.
  const [saving, setSaving] = useState<TripDetails | null>(null)
  const trip = saving || current
  const giving = move.type === 'GIVE'
  const { view } = useMoneyView(trip)
  const [memberId, setMemberId] = useState(move.memberId || '')
  const [amount, setAmount] = useState(move.amountPaise ? amountText(move.amountPaise) : '')
  const [note, setNote] = useState('')
  const [tried, setTried] = useState(false)
  const moveCash = useMoveCash()
  const { toast } = useToast()

  const money = (paise: number) => formatMoney(paise, trip.currency)
  const name = nameIn(trip, memberId) || ''
  const paise = parseMoneyToPaise(amount)
  const board = moneyBoard(trip, view)
  const position = board.positions[memberId]
  const { inHand } = board.wallets[memberId] || NO_MONEY
  const limit = giving ? Math.max(board.inWallet, 0) : inHand
  const tooMuch = !!name && paise > limit
  const amountError = tooMuch
    ? giving ? `Only ${money(limit)} is in the wallet. Add money to the wallet first.` : `${name} has only ${money(limit)} of given money left.`
    : tried && paise <= 0 ? 'Enter an amount above 0.' : ''
  const memberError = tried && !name

  // What the event looks like with this change, worked out by the same rule as every page.
  const after = position && paise > 0 && !tooMuch
    ? moneyBoard({ ...trip, cash_handovers: [...(trip.cash_handovers || []), { member_id: memberId, type: move.type, amount_paise: paise } as CashHandover] }, view)
    : undefined
  // The two are easily mixed up: this money is never counted as given back.
  const hint = giving && position?.label === 'Gets back' ? `This is money to spend for the event. To pay back ${name}'s own ${money(position.amount)}, use Give back.` : ''

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    setTried(true)
    if (saving || !name || paise <= 0 || tooMuch) return
    setSaving(trip)
    try {
      await moveCash.mutateAsync({ tripId: trip.id, type: move.type, memberId, amountPaise: paise, note: note.trim() })
      toast({ title: giving ? `${money(paise)} given to ${name}` : `${money(paise)} taken back from ${name}` })
      onClose()
    } catch (error) {
      setSaving(null)
      toast({ title: 'This was not saved', description: error instanceof Error ? error.message : undefined, variant: 'destructive' })
    }
  }

  return (
    <form onSubmit={save} noValidate className="space-y-4">
      {!move.memberId && <div className="space-y-2">
        <Label htmlFor="cash-member">Who gets it?</Label>
        <Select id="cash-member" value={memberId} aria-invalid={memberError} aria-describedby={memberError ? 'cash-member-error' : undefined} onChange={event => setMemberId(event.target.value)}>
          <option value="">Choose a person</option>
          <MemberOptions members={peopleOf(trip)} />
        </Select>
        {memberError && <p id="cash-member-error" role="alert" className="text-sm text-destructive">Choose who gets the money.</p>}
      </div>}
      {position && <p className="rounded-xl bg-muted px-3 py-2.5 text-sm font-medium">{describePosition(name, position, money)}.</p>}
      <div className="space-y-2">
        <Label htmlFor="cash-amount">Amount (₹)</Label>
        <Input id="cash-amount" value={amount} inputMode="decimal" autoComplete="off" placeholder="0" aria-invalid={!!amountError} aria-describedby={amountError ? 'cash-amount-error' : 'cash-amount-after'} onChange={event => setAmount(event.target.value)} className="h-14 text-2xl font-bold tabular-nums md:h-12 md:text-xl" />
        {!giving && inHand > 0 && <Button type="button" variant="outline" size="sm" onClick={() => setAmount(amountText(inHand))}>Fill all {money(inHand)}</Button>}
        {amountError && <p id="cash-amount-error" role="alert" className="text-sm text-destructive">{amountError}</p>}
        {hint && <p className="text-sm text-warning">{hint}</p>}
        {!amountError && <p id="cash-amount-after" className="text-sm text-muted-foreground">
          {after ? `After this: ${money(after.inWallet)} in the wallet. ${describePosition(name, after.positions[memberId]!, money)}.` : `${money(board.inWallet)} is in the wallet.`}
        </p>}
      </div>
      <div className="space-y-2">
        <Label htmlFor="cash-note">Note (optional)</Label>
        <Textarea id="cash-note" rows={2} value={note} maxLength={200} onChange={event => setNote(event.target.value)} />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={!!saving}>{saving ? 'Saving...' : giving ? 'Give money' : 'Take back'}</Button>
      </DialogFooter>
    </form>
  )
}

export function CashDialog({ trip, move, onClose }: { trip: TripDetails; move: CashMove | null; onClose: () => void }) {
  const name = nameIn(trip, move?.memberId)
  const giving = move?.type !== 'RETURN'
  return (
    <Dialog open={!!move} onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{giving ? name ? `Give money to ${name}` : 'Give money' : `Take money back from ${name}`}</DialogTitle>
          <DialogDescription>{giving ? 'Wallet money to buy things for the event.' : 'Back into the shared wallet.'}</DialogDescription>
        </DialogHeader>
        {move && <CashForm trip={trip} move={move} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}
