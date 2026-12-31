import { useState } from 'react'
import { MemberOptions } from '@/components/members/MemberOptions'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useManageFunds } from '@/features/funds/hooks/useFunds'
import { useMoneyBoard } from '@/features/trips/hooks/useMoneyBoard'
import { useToast } from '@/hooks/use-toast'
import { amountText, formatMoney, parseMoneyToPaise } from '@/lib/money'
import type { TripDetails } from '@/types/trip'

/** Money someone puts in the shared wallet. Without a member, the person is chosen in the form. */
export interface WalletMove { memberId?: string; /** Filled in to start with. It can still be changed. */ amountPaise?: number }

function WalletForm({ trip: current, move, onClose }: { trip: TripDetails; move: WalletMove; onClose: () => void }) {
  // A change counts as soon as it is queued. Keep the amounts from before it while it is saving.
  const [saving, setSaving] = useState<TripDetails | null>(null)
  const trip = saving || current
  const [memberId, setMemberId] = useState(move.memberId || '')
  const [amount, setAmount] = useState(move.amountPaise ? amountText(move.amountPaise) : '')
  const [note, setNote] = useState('')
  const [tried, setTried] = useState(false)
  const manageFunds = useManageFunds()
  const { toast } = useToast()
  const { inWallet, withPeople, positions } = useMoneyBoard(trip)
  const left = positions[memberId]?.toPay || 0

  const money = (paise: number) => formatMoney(paise, trip.currency)
  const paise = parseMoneyToPaise(amount)
  const amountError = tried && paise <= 0 ? 'Enter an amount above 0.' : ''
  const memberError = tried && !memberId

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    setTried(true)
    if (saving || !memberId || paise <= 0) return
    setSaving(trip)
    try {
      await manageFunds.mutateAsync({ action: 'ADD', tripId: trip.id, memberId, amountPaise: paise, note: note.trim() })
      toast({ title: `${money(paise)} added to the wallet` })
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
          <MemberOptions members={trip.trip_members} />
        </Select>
        {memberError && <p id="wallet-member-error" role="alert" className="text-sm text-destructive">Choose who puts the money in.</p>}
      </div>}
      <div className="space-y-2">
        <Label htmlFor="wallet-amount">Amount (₹)</Label>
        <Input id="wallet-amount" value={amount} inputMode="decimal" autoComplete="off" placeholder="0" aria-invalid={!!amountError} aria-describedby={amountError ? 'wallet-amount-error' : 'wallet-amount-after'} onChange={event => setAmount(event.target.value)} className="h-14 text-2xl font-bold tabular-nums md:h-12 md:text-xl" />
        {left > 0 && <Button type="button" variant="outline" size="sm" onClick={() => setAmount(amountText(left))}>Fill {money(left)} left</Button>}
        {amountError && <p id="wallet-amount-error" role="alert" className="text-sm text-destructive">{amountError}</p>}
        {!amountError && <p id="wallet-amount-after" className="text-sm text-muted-foreground">
          {paise > 0 ? `After this: ${money(inWallet + paise)} in the wallet.` : `${money(inWallet)} is in the wallet.${withPeople.amount > 0 ? ` ${money(withPeople.amount)} is with people.` : ''}`}
        </p>}
      </div>
      <div className="space-y-2">
        <Label htmlFor="wallet-note">Note (optional)</Label>
        <Textarea id="wallet-note" rows={2} value={note} maxLength={200} autoComplete="off" onChange={event => setNote(event.target.value)} />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={!!saving}>{saving ? 'Saving...' : 'Add money'}</Button>
      </DialogFooter>
    </form>
  )
}

export function WalletDialog({ trip, move, onClose }: { trip: TripDetails; move: WalletMove | null; onClose: () => void }) {
  const name = trip.trip_members.find(member => member.id === move?.memberId)?.name
  return (
    <Dialog open={!!move} onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add money to the wallet</DialogTitle>
          <DialogDescription>Money {name || 'someone'} puts in for the event.</DialogDescription>
        </DialogHeader>
        {move && <WalletForm trip={trip} move={move} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}
