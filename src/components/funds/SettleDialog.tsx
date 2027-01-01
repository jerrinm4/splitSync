import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SumLine } from '@/components/ui/sum-line'
import { useMoneySteps, type MoneyStep } from '@/features/funds/hooks/useMoneySteps'
import { useMoneyView } from '@/features/trips/hooks/useMoneyBoard'
import { useToast } from '@/hooks/use-toast'
import { moneyBoard, type MoneyView } from '@/lib/expected'
import { formatMoney } from '@/lib/money'
import type { TripDetails, TripMember } from '@/types/trip'

function SettleForm({ trip: current, member, view: fixedView, onClose }: { trip: TripDetails; member: TripMember; view?: MoneyView; onClose: () => void }) {
  // A change counts as soon as it is queued. Keep the amounts from before it while it is saving.
  const [saving, setSaving] = useState<TripDetails | null>(null)
  const trip = saving || current
  const { view: chosenView, canChoose } = useMoneyView(trip)
  const view = fixedView ?? chosenView
  const [note, setNote] = useState('')
  const steps = useMoneySteps()
  const { toast } = useToast()
  const { inWallet, positions } = moneyBoard(trip, view)
  const { given, pay, back, net } = positions[member.id]!.settle
  const { name } = member
  const money = (paise: number) => formatMoney(paise, trip.currency)
  const missing = Math.max(-(inWallet + net), 0)

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (saving || missing) return
    setSaving(trip)
    const own = { memberId: member.id, note: note.trim() || 'Settled' }
    // The given money comes back first, so the wallet has enough for what is given back.
    const records: MoneyStep[] = [
      { ...own, type: 'RETURN' as const, amountPaise: given }, { ...own, type: 'ADD' as const, amountPaise: pay }, { ...own, type: 'REMOVE' as const, amountPaise: back },
    ].filter(({ amountPaise }) => amountPaise > 0)
    try {
      const refused = await steps.mutateAsync({ tripId: trip.id, steps: records })
      const [first] = refused
      if (first && refused.length === records.length) throw new Error(first.message)
      if (first) {
        const { type } = first.step
        const what = type === 'RETURN' ? 'given money that comes back' : type === 'ADD' ? 'own money that was left to pay' : 'own money that is given back'
        toast({ title: `Only a part was saved for ${name}`, description: `Not saved is the ${what}: ${first.message}`, variant: 'destructive' })
      } else toast({ title: `${name} is settled` })
      onClose()
    } catch (error) {
      setSaving(null)
      toast({ title: 'This was not saved', description: error instanceof Error ? error.message : undefined, variant: 'destructive' })
    }
  }

  return (
    <form onSubmit={save} noValidate className="space-y-4">
      <dl className="rounded-xl bg-muted px-3 py-1.5 text-sm">
        <SumLine label="Given money left" paise={given} currency={trip.currency} />
        {pay > 0 && <SumLine label="Own money left to pay" paise={pay} currency={trip.currency} signed />}
        {back > 0 && <SumLine label="Own money paid extra" paise={-back} currency={trip.currency} signed />}
        <SumLine label={net >= 0 ? `${name} gives` : `${name} gets`} paise={Math.abs(net)} currency={trip.currency} strong />
      </dl>
      <p className="text-sm text-muted-foreground">
        {net === 0 ? 'No money changes hands. This only clears both amounts.' : `After this: ${money(inWallet + net)} in the wallet.`}
        {canChoose && ` Counted with ${view === 'PER_HEAD' ? 'the amount per head' : 'the actual cost'}.`}
      </p>
      {missing > 0 && <p role="alert" className="text-sm text-destructive">The wallet needs {money(missing)} more for this.</p>}
      <div className="space-y-2">
        <Label htmlFor="settle-note">Note (optional)</Label>
        <Input id="settle-note" value={note} maxLength={200} autoComplete="off" onChange={event => setNote(event.target.value)} />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={!!saving || missing > 0}>{saving ? 'Saving...' : 'Settle'}</Button>
      </DialogFooter>
    </form>
  )
}

/** Clears one person who has given money left: it comes back to the wallet, and their own money is evened out. */
export function SettleDialog({ trip, memberId, view, onClose }: { trip: TripDetails; memberId: string | null; /** For pages that always count one way. Left out, it is what the person chose on the board. */ view?: MoneyView; onClose: () => void }) {
  const member = trip.trip_members.find(({ id }) => id === memberId)
  return (
    <Dialog open={!!member} onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Settle with {member?.name}</DialogTitle>
          <DialogDescription>Given money and own money, cleared in one step.</DialogDescription>
        </DialogHeader>
        {member && <SettleForm trip={trip} member={member} view={view} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}
