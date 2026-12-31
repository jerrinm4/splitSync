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
import { NO_MONEY, returnable } from '@/lib/cash'
import { moneyBoard, type Position } from '@/lib/expected'
import { amountText, formatMoney, parseMoneyToPaise } from '@/lib/money'
import type { CashHandover, TripDetails } from '@/types/trip'

/** Giving wallet money to someone, or taking it back. Without a member, the person is chosen in the form. */
export interface CashMove { type: CashHandover['type']; memberId?: string; /** Filled in to start with. It can still be changed. */ amountPaise?: number }

const nameIn = (trip: TripDetails, id: string | undefined) => trip.trip_members.find(member => member.id === id)?.name

/** "Rahul still gets ₹500", "Rahul owes ₹200 and has ₹300 in hand" or "Rahul is settled". */
function describePosition(name: string, { toPay, toGive, holding }: Position, money: (paise: number) => string) {
  const parts = [toPay > 0 && `owes ${money(toPay)}`, toGive > 0 && `still gets ${money(toGive)}`, holding > 0 && `has ${money(holding)} in hand`].filter(Boolean)
  return `${name} ${parts.length ? parts.join(' and ') : 'is settled'}`
}

function CashForm({ trip: current, move, onClose }: { trip: TripDetails; move: CashMove; onClose: () => void }) {
  // A change counts as soon as it is queued. Keep the amounts from before it, or the form says there is not enough while it is saving.
  const [saving, setSaving] = useState<TripDetails | null>(null)
  const trip = saving || current
  const giving = move.type === 'GIVE'
  const { view, canChoose } = useMoneyView(trip)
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
  const limit = Math.max(giving ? board.inWallet : returnable(trip, memberId), 0)
  const tooMuch = !!name && paise > limit
  const amountError = tooMuch
    ? giving ? `Only ${money(limit)} is in the wallet. Add money to the wallet first.` : `${name} was given only ${money(limit)}.`
    : tried && paise <= 0 ? 'Enter an amount above 0.' : ''
  const memberError = tried && !name

  // What the event looks like with this change, worked out by the same rule as every page.
  const after = position && paise > 0 && !tooMuch
    ? moneyBoard({ ...trip, cash_handovers: [...(trip.cash_handovers || []), { member_id: memberId, type: move.type, amount_paise: paise } as CashHandover] }, view)
    : undefined
  // The amount on the cards is rounded, so a rounded amount is not extra money.
  const gets = position ? Math.max(position.toGive, position.label === 'Gets back' ? position.amount : 0) : 0
  const warning = !after ? '' : giving
    ? paise > gets ? `${money(paise - gets)} more than ${name} gets back. It stays with ${name}, to spend or return.` : ''
    : paise > inHand ? `${money(paise - inHand)} more than ${name} has left. It counts as ${name}'s own money for what they paid.` : ''
  // At the end people get what is left by the real cost, also when the board still shows the amount per head.
  const byCost = canChoose && view === 'PER_HEAD' ? moneyBoard(trip, 'ACTUAL').positions[memberId]?.toGive || 0 : 0
  const fills = (giving
    ? [{ paise: gets, text: `Fill ${money(gets)} to give back` }, { paise: byCost === position?.toGive ? 0 : byCost, text: `Fill ${money(byCost)} by actual cost` }]
    : [{ paise: position?.toReturn || 0, text: `Fill ${money(position?.toReturn || 0)} to return` }, { paise: inHand === position?.toReturn ? 0 : inHand, text: `Fill all ${money(inHand)} in hand` }]
  ).filter(fill => fill.paise > 0 && fill.paise <= limit)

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
          <MemberOptions members={trip.trip_members} />
        </Select>
        {memberError && <p id="cash-member-error" role="alert" className="text-sm text-destructive">Choose who gets the money.</p>}
      </div>}
      {position && <p className="rounded-xl bg-muted px-3 py-2.5 text-sm font-medium">{describePosition(name, position, money)}.</p>}
      <div className="space-y-2">
        <Label htmlFor="cash-amount">Amount (₹)</Label>
        <Input id="cash-amount" value={amount} inputMode="decimal" autoComplete="off" placeholder="0" aria-invalid={!!amountError} aria-describedby={amountError ? 'cash-amount-error' : 'cash-amount-after'} onChange={event => setAmount(event.target.value)} className="h-14 text-2xl font-bold tabular-nums md:h-12 md:text-xl" />
        {fills.length > 0 && <div className="flex flex-wrap gap-2">{fills.map(fill => <Button key={fill.text} type="button" variant="outline" size="sm" onClick={() => setAmount(amountText(fill.paise))}>{fill.text}</Button>)}</div>}
        {amountError && <p id="cash-amount-error" role="alert" className="text-sm text-destructive">{amountError}</p>}
        {warning && <p role="status" className="text-sm text-warning">{warning}</p>}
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
          <DialogDescription>{giving ? 'From the shared wallet. What they pay for uses this money first.' : 'Back into the shared wallet.'}</DialogDescription>
        </DialogHeader>
        {move && <CashForm trip={trip} move={move} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}
