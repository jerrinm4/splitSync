import { useState } from 'react'
import { EventKindPicker } from '@/components/events/EventKindPicker'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useUpdateTrip } from '@/features/trips/hooks/useTrip'
import { useToast } from '@/hooks/use-toast'
import { eventKind } from '@/lib/event-kinds'
import { hasAmount } from '@/lib/expected'
import { amountText, parseOptionalAmount } from '@/lib/money'
import type { TripDetails } from '@/types/trip'

function EditEventForm({ trip, onClose }: { trip: TripDetails; onClose: () => void }) {
  const [name, setName] = useState(trip.name)
  const [note, setNote] = useState(trip.note || '')
  const [kind, setKind] = useState(eventKind(trip.kind).id)
  const [perHead, setPerHead] = useState(amountText(trip.per_head_paise))
  const [showError, setShowError] = useState(false)
  const perHeadPaise = parseOptionalAmount(perHead)
  const amountError = showError && perHeadPaise === undefined
  const updateTrip = useUpdateTrip()
  const { toast } = useToast()

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!name.trim()) return
    setShowError(true)
    if (perHeadPaise === undefined) return
    try {
      await updateTrip.mutateAsync({ tripId: trip.id, updates: { name: name.trim(), note: note.trim(), kind, per_head_paise: perHeadPaise } })
      toast({ title: 'Event updated' })
      onClose()
    } catch (error) {
      toast({ title: 'The event was not updated', description: error instanceof Error ? error.message : undefined, variant: 'destructive' })
    }
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <EventKindPicker value={kind} onChange={setKind} />
      <div className="space-y-2">
        <Label htmlFor="event-name">Name</Label>
        <Input id="event-name" value={name} maxLength={120} onChange={event => setName(event.target.value)} placeholder={eventKind(kind).example} required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="event-note">Note (optional)</Label>
        <Textarea id="event-note" rows={2} value={note} onChange={event => setNote(event.target.value)} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="event-amount">{trip.trip_member_groups?.some(hasAmount) ? 'Amount for everyone else (₹, optional)' : 'Amount per person (₹, optional)'}</Label>
        <Input id="event-amount" value={perHead} inputMode="decimal" autoComplete="off" aria-invalid={amountError} aria-describedby={amountError ? 'event-amount-error' : 'event-amount-help'} onChange={event => setPerHead(event.target.value)} />
        {amountError && <p id="event-amount-error" role="alert" className="text-sm text-destructive">Enter an amount above 0, or leave it empty.</p>}
        <p id="event-amount-help" className="text-xs text-muted-foreground">Group amounts are in Members, under Groups.</p>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={!name.trim() || updateTrip.isPending}>Save changes</Button>
      </DialogFooter>
    </form>
  )
}

export function EditEventDialog({ trip, open, onOpenChange }: { trip: TripDetails; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit event</DialogTitle>
          <DialogDescription>Change the type, name, note or amount per person.</DialogDescription>
        </DialogHeader>
        <EditEventForm trip={trip} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}
