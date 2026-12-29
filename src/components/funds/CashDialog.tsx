import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useMoveCash } from '@/features/funds/hooks/useCash'
import { useToast } from '@/hooks/use-toast'
import { cashByMember, walletSplit } from '@/lib/cash'
import { amountText, formatMoney, parseMoneyToPaise } from '@/lib/money'
import type { CashHandover, TripDetails } from '@/types/trip'

/** Giving money to someone, or taking it back. Without a member, the person is chosen in the form. */
export interface CashMove { type: CashHandover['type']; memberId?: string }

const nameIn = (trip: TripDetails, id: string | undefined) => trip.trip_members.find(member => member.id === id)?.name

function CashForm({ trip: current, move, onClose }: { trip: TripDetails; move: CashMove; onClose: () => void }) {
  // A change counts as soon as it is queued. Keep the amounts from before it, or the form says there is not enough while it is saving.
  const [saving, setSaving] = useState<TripDetails | null>(null)
  const trip = saving || current
  const giving = move.type === 'GIVE'
  const held = cashByMember(trip)
  const { inWallet } = walletSplit(trip)
  const [memberId, setMemberId] = useState(move.memberId || '')
  const left = held[memberId]?.left || 0
  // Money someone spent on top of what they had is what they should get now.
  const [amount, setAmount] = useState(() => giving && left < 0 ? amountText(-left) : '')
  const [note, setNote] = useState('')
  const [tried, setTried] = useState(false)
  const moveCash = useMoveCash()
  const { toast } = useToast()

  const money = (paise: number) => formatMoney(paise, trip.currency)
  const name = nameIn(trip, memberId) || ''
  const paise = parseMoneyToPaise(amount)
  const limit = Math.max(giving ? inWallet : left, 0)
  const tooMuch = !!name && paise > limit
  const amountError = tooMuch
    ? giving ? `Only ${money(limit)} is in the wallet. Add money to the wallet first.` : `${name} has only ${money(limit)}.`
    : tried && paise <= 0 ? 'Enter an amount above 0.' : ''
  const memberError = tried && !name
  const leftAfter = giving ? left + paise : left - paise

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    setTried(true)
    if (!name || paise <= 0 || tooMuch) return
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
    <form onSubmit={save} noValidate className="space-y-4 pt-2">
      {!move.memberId && <div className="space-y-2">
        <Label htmlFor="cash-member">Who is buying?</Label>
        <select id="cash-member" value={memberId} aria-invalid={memberError} aria-describedby={memberError ? 'cash-member-error' : undefined} onChange={event => setMemberId(event.target.value)}
          className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <option value="">Choose a member</option>
          {trip.trip_members.filter(member => member.status !== 'INACTIVE').sort((a, b) => a.name.localeCompare(b.name)).map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
        </select>
        {memberError && <p id="cash-member-error" role="alert" className="text-sm text-destructive">Choose who gets the money.</p>}
      </div>}
      <div className="space-y-2">
        <Label htmlFor="cash-amount">Amount (₹)</Label>
        <Input id="cash-amount" value={amount} inputMode="decimal" autoComplete="off" placeholder="0" aria-invalid={!!amountError} aria-describedby={amountError ? 'cash-amount-error' : 'cash-amount-after'} onChange={event => setAmount(event.target.value)} />
        {!giving && left > 0 && <Button type="button" variant="outline" size="sm" onClick={() => setAmount(amountText(left))}>Fill all {money(left)}</Button>}
        {amountError && <p id="cash-amount-error" role="alert" className="text-sm text-destructive">{amountError}</p>}
        {!amountError && <p id="cash-amount-after" className="text-sm text-muted-foreground">
          {name && paise > 0
            ? `After this: ${money(giving ? inWallet - paise : inWallet + paise)} in the wallet, ${leftAfter < 0 ? `${money(-leftAfter)} still to pay back to ${name}` : `${money(leftAfter)} with ${name}`}.`
            : giving ? `${money(limit)} is in the wallet.` : `${name} has ${money(limit)}.`}
        </p>}
      </div>
      <div className="space-y-2">
        <Label htmlFor="cash-note">Note (optional)</Label>
        <Input id="cash-note" value={note} maxLength={200} placeholder={giving ? 'For groceries' : ''} onChange={event => setNote(event.target.value)} />
      </div>
      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={moveCash.isPending}>{moveCash.isPending ? 'Saving...' : giving ? 'Give money' : 'Take back'}</Button>
      </div>
    </form>
  )
}

export function CashDialog({ trip, move, onClose }: { trip: TripDetails; move: CashMove | null; onClose: () => void }) {
  const name = nameIn(trip, move?.memberId)
  const owed = !!move?.memberId && (cashByMember(trip)[move.memberId]?.left || 0) < 0
  return (
    <Dialog open={!!move} onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{move?.type === 'RETURN' ? `Take money back from ${name}` : !name ? 'Give money to a buyer' : owed ? `Pay ${name} back` : `Give money to ${name}`}</DialogTitle>
          <DialogDescription>This only moves shared wallet money. Nobody's balance changes.</DialogDescription>
        </DialogHeader>
        {move && <CashForm trip={trip} move={move} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}
