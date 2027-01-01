import { useState } from 'react'
import { Lock, LockOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConfirmModal } from '@/components/ui/confirm-modal'
import { useUpdateTrip } from '@/features/trips/hooks/useTrip'
import { useToast } from '@/hooks/use-toast'
import { closedText } from '@/lib/closing'
import type { TripDetails } from '@/types/trip'

/** Locks everything that changes a share, or opens it again. `open` is how many people are not settled yet. */
export function CloseEvent({ trip, canChange, open }: { trip: TripDetails; canChange: boolean; open: number }) {
  const [asking, setAsking] = useState(false)
  const closed = !!trip.closed_at
  // The words in the window stay as they were while it is saving and fading out.
  const [closing, setClosing] = useState(!closed)
  const updateTrip = useUpdateTrip()
  const { toast } = useToast()
  // A server without this update does not know it yet.
  if (trip.closed_at === undefined || (!closed && !canChange)) return null
  const save = async () => {
    await updateTrip.mutateAsync({ tripId: trip.id, updates: { closed_at: closing ? new Date().toISOString() : null } })
    toast({ title: closing ? 'Event closed' : 'Event opened again' })
  }
  const Icon = closed ? Lock : LockOpen
  return (
    <section aria-label="Close event" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-2xl border border-border bg-card px-4 py-3">
      <p className="flex min-w-0 flex-[1_1_12rem] items-start gap-2.5 text-sm"><Icon aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <span>{closed ? <><strong>{closedText(trip.closed_at!)}.</strong> The shares cannot change any more. Collecting and giving back still work.</> : 'No more expenses? Close the event, so the amounts below cannot change any more.'}</span></p>
      {canChange && <Button type="button" variant={closed ? 'outline' : 'default'} onClick={() => { setClosing(!closed); setAsking(true) }}>{closed ? 'Open again' : 'Close event'}</Button>}
      <ConfirmModal isOpen={asking} onClose={() => setAsking(false)} onConfirm={save} isDestructive={false} title={closing ? 'Close this event?' : 'Open this event again?'} confirmLabel={closing ? 'Close event' : 'Open again'} pendingLabel="Saving..."
        description={closing
          ? `Nobody can add, change or delete an expense, or change sponsor money, until it is opened again. Every page then shows the actual cost.${open > 0 ? ` ${open === 1 ? '1 person is' : `${open} people are`} not settled yet. You can still collect and give back money.` : ''}`
          : 'Expenses and sponsor money can change again, and with them what each person pays or gets.'} />
    </section>
  )
}
