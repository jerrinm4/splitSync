import { useState } from 'react'
import { EventKindPicker } from '@/components/events/EventKindPicker'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useUpdateTrip } from '@/features/trips/hooks/useTrip'
import { useToast } from '@/hooks/use-toast'
import { eventKind } from '@/lib/event-kinds'
import type { Trip } from '@/types/trip'

function EditEventForm({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const [name, setName] = useState(trip.name)
  const [note, setNote] = useState(trip.note || '')
  const [kind, setKind] = useState(eventKind(trip.kind).id)
  const updateTrip = useUpdateTrip()
  const { toast } = useToast()

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!name.trim()) return
    try {
      await updateTrip.mutateAsync({ tripId: trip.id, updates: { name: name.trim(), note: note.trim(), kind } })
      toast({ title: 'Event updated' })
      onClose()
    } catch (error) {
      toast({ title: 'The event was not updated', description: error instanceof Error ? error.message : undefined, variant: 'destructive' })
    }
  }

  return (
    <form onSubmit={save} className="space-y-4 pt-2">
      <EventKindPicker value={kind} onChange={setKind} />
      <div className="space-y-2">
        <Label htmlFor="event-name">Name</Label>
        <Input id="event-name" value={name} maxLength={120} onChange={event => setName(event.target.value)} placeholder={eventKind(kind).example} required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="event-note">Note (optional)</Label>
        <Input id="event-note" value={note} onChange={event => setNote(event.target.value)} />
      </div>
      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={!name.trim() || updateTrip.isPending}>Save changes</Button>
      </div>
    </form>
  )
}

export function EditEventDialog({ trip, open, onOpenChange }: { trip: Trip; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit event</DialogTitle>
          <DialogDescription>Change the type, name or note.</DialogDescription>
        </DialogHeader>
        <EditEventForm trip={trip} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}
