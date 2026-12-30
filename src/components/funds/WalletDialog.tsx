import { useMemo, useState } from 'react'
import { FillAmountLeft } from '@/components/members/ExpectedAmount'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useManageFunds } from '@/features/funds/hooks/useFunds'
import { useToast } from '@/hooks/use-toast'
import { calculateMemberBalances } from '@/lib/balances'
import { walletSplit } from '@/lib/cash'
import { expectedByMember } from '@/lib/expected'
import { amountText, formatMoney, parseMoneyToPaise } from '@/lib/money'
import type { TripDetails } from '@/types/trip'

/** Money a member puts in the shared wallet, or gets out of it. Without a member, the person is chosen in the form. */
export interface WalletMove { action: 'ADD' | 'REMOVE'; memberId?: string; /** Filled in to start with. It can still be changed. */ amountPaise?: number }

function WalletForm({ trip: current, move, onClose }: { trip: TripDetails; move: WalletMove; onClose: () => void }) {
  // A change counts as soon as it is queued. Keep the amounts from before it while it is saving.
  const [saving, setSaving] = useState<TripDetails | null>(null)
  const trip = saving || current
  const adding = move.action === 'ADD'
  const [memberId, setMemberId] = useState(move.memberId || '')
  const [amount, setAmount] = useState(move.amountPaise ? amountText(move.amountPaise) : '')
  const [note, setNote] = useState('')
  const [tried, setTried] = useState(false)
  const manageFunds = useManageFunds()
  const { toast } = useToast()
  const { inWallet, withPeople } = walletSplit(trip)
  const expected = useMemo(() => expectedByMember(trip, calculateMemberBalances(trip.trip_members, trip.expenses, trip.fund_transactions)), [trip])

  const money = (paise: number) => formatMoney(paise, trip.currency)
  const paise = parseMoneyToPaise(amount)
  // Only what is really in the wallet can be taken out, not what people are holding.
  const limit = Math.max(inWallet, 0)
  const tooMuch = !adding && paise > limit
  const amountError = tooMuch ? `Only ${money(limit)} is in the wallet.` : tried && paise <= 0 ? 'Enter an amount above 0.' : ''
  const memberError = tried && !memberId

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    setTried(true)
    if (saving || !memberId || paise <= 0 || tooMuch) return
    setSaving(trip)
    try {
      await manageFunds.mutateAsync({ action: move.action, tripId: trip.id, memberId, amountPaise: paise, note: note.trim() })
      toast({ title: adding ? `${money(paise)} added to the wallet` : `${money(paise)} withdrawn from the wallet` })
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
          {[...trip.trip_members].sort((a, b) => a.name.localeCompare(b.name)).map(({ id, name, status }) => <option key={id} value={id}>{name}{status === 'INACTIVE' ? ' (Inactive)' : ''}</option>)}
        </Select>
        {memberError && <p id="wallet-member-error" role="alert" className="text-sm text-destructive">{adding ? 'Choose who puts the money in.' : 'Choose who gets the money.'}</p>}
      </div>}
      <div className="space-y-2">
        <Label htmlFor="wallet-amount">Amount (₹)</Label>
        <Input id="wallet-amount" value={amount} inputMode="decimal" autoComplete="off" placeholder="0" aria-invalid={!!amountError} aria-describedby={amountError ? 'wallet-amount-error' : 'wallet-amount-after'} onChange={event => setAmount(event.target.value)} className="h-14 text-2xl font-bold tabular-nums md:h-12 md:text-xl" />
        {adding && <FillAmountLeft value={expected[memberId]} currency={trip.currency} onFill={left => setAmount(amountText(left))} />}
        {amountError && <p id="wallet-amount-error" role="alert" className="text-sm text-destructive">{amountError}</p>}
        {!amountError && <p id="wallet-amount-after" className="text-sm text-muted-foreground">
          {paise > 0 ? `After this: ${money(adding ? inWallet + paise : inWallet - paise)} in the wallet.` : `${money(inWallet)} is in the wallet.${withPeople > 0 ? ` ${money(withPeople)} is with people.` : ''}`}
        </p>}
      </div>
      <div className="space-y-2">
        <Label htmlFor="wallet-note">Note (optional)</Label>
        <Textarea id="wallet-note" rows={2} value={note} maxLength={200} autoComplete="off" onChange={event => setNote(event.target.value)} />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={!!saving}>{saving ? 'Saving...' : adding ? 'Add money' : 'Withdraw'}</Button>
      </DialogFooter>
    </form>
  )
}

export function WalletDialog({ trip, move, onClose }: { trip: TripDetails; move: WalletMove | null; onClose: () => void }) {
  const name = trip.trip_members.find(member => member.id === move?.memberId)?.name
  const adding = move?.action !== 'REMOVE'
  return (
    <Dialog open={!!move} onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{adding ? 'Add money to the wallet' : 'Withdraw money'}</DialogTitle>
          <DialogDescription>{adding ? `Money ${name || 'someone'} puts in for the event.` : `Money ${name || 'someone'} gets back from the wallet.`}</DialogDescription>
        </DialogHeader>
        {move && <WalletForm trip={trip} move={move} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}
