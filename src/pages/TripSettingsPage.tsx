import { useState } from 'react'
import { useParams } from '@tanstack/react-router'
import { Calculator, CalendarDays, Database, Share2 } from 'lucide-react'
import { EditEventDialog } from '@/components/events/EditEventDialog'
import { ClosedNote } from '@/components/closing/ClosedNote'
import { ShareDialog } from '@/components/events/ShareDialog'
import { LoadError } from '@/components/layout/LoadError'
import { AdminsSection } from '@/components/settings/AdminsSection'
import { SettingsRow, SettingsSection } from '@/components/settings/SettingsSection'
import { Button } from '@/components/ui/button'
import { ConfirmModal } from '@/components/ui/confirm-modal'
import { PageHeader } from '@/components/ui/page-header'
import { PageSkeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { UpiSettings } from '@/components/upi/UpiSettings'
import { useResyncExpenses } from '@/features/expenses/hooks/useExpenses'
import { useTrip, useUpdateTrip } from '@/features/trips/hooks/useTrip'
import { useTripAccess } from '@/features/trips/hooks/useTripAccess'
import { useToast } from '@/hooks/use-toast'
import { eventKind } from '@/lib/event-kinds'
import { createTripBackup, downloadFile, exportFilename } from '@/lib/export'
import { recalculateAllTripSplits, type RoundingMode } from '@/lib/money'
import type { Trip } from '@/types/trip'

const ROUNDING: { value: RoundingMode; label: string; help: string }[] = [
  { value: 'PAISE', label: 'Exact', help: '₹125.60 stays ₹125.60' },
  { value: 'FLOOR', label: 'Round down', help: 'When returning money' },
  { value: 'CEIL', label: 'Round up', help: 'When returning money' },
]

export default function TripSettingsPage() {
  const { tripId } = useParams({ strict: false }) as { tripId: string }
  const { data: trip, isLoading, refetch } = useTrip(tripId)
  const { isOwner, can, closed } = useTripAccess(trip)
  const updateTrip = useUpdateTrip()
  const resyncExpenses = useResyncExpenses()
  const { toast } = useToast()
  const [editing, setEditing] = useState(false)
  const [resyncing, setResyncing] = useState(false)

  if (isLoading) return <PageSkeleton />
  if (!trip) return <LoadError retry={refetch} />

  const canChange = can('settings')

  const update = async (updates: Partial<Trip>, saved: string) => {
    try {
      await updateTrip.mutateAsync({ tripId, updates })
      toast({ title: saved })
    } catch (error) {
      toast({ title: 'The setting was not saved', description: error instanceof Error ? error.message : undefined, variant: 'destructive' })
    }
  }

  const handleResync = async () => {
    try {
      const updatedExpenses = recalculateAllTripSplits(trip.expenses)
      if (updatedExpenses.length) await resyncExpenses.mutateAsync({ tripId, updatedExpenses })
      toast(updatedExpenses.length
        ? { title: 'Leftover paise shared out', description: `${updatedExpenses.length} ${updatedExpenses.length === 1 ? 'expense was' : 'expenses were'} updated.` }
        : { title: 'Already fair', description: 'No expense needed a change.', variant: 'info' })
    } catch (error) {
      toast({ title: 'The expenses were not updated', description: error instanceof Error ? error.message : undefined, variant: 'destructive' })
    }
    setResyncing(false)
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Event settings" />
      {closed && <ClosedNote trip={trip} />}
      {!(canChange && can('sharing') && (can('expenses.edit') || closed)) && <p className="text-sm text-muted-foreground">Some settings are locked for you. Ask the event owner if you need to change them.</p>}

      <SettingsSection icon={CalendarDays} title="Event">
        <SettingsRow title={trip.name} help={`${eventKind(trip.kind).label}${trip.note ? ` · ${trip.note}` : ''}`}
          action={<Button variant="outline" size="sm" disabled={!canChange} onClick={() => setEditing(true)}>Edit event</Button>} />
      </SettingsSection>

      <SettingsSection icon={Share2} title="Sharing and payments">
        <SettingsRow title="Shared link" help={trip.share_enabled ? `On${trip.share_pin ? ', with a PIN' : ''}. Anyone with the link can see the expenses${trip.share_show_split ? ' and what each person has to pay' : ''}.` : 'Off. Only admins can see this event.'}
          action={<ShareDialog trip={trip}><Button variant="outline" size="sm">{can('sharing') ? 'Manage link' : 'View link'}</Button></ShareDialog>} />
        <UpiSettings trip={trip} isOwner={isOwner} />
      </SettingsSection>

      <AdminsSection tripId={tripId} isOwner={isOwner} unsent={trip.pending} />

      <SettingsSection icon={Calculator} title="Amounts">
        <SettingsRow title="Include estimates per person" help="Counts planned expenses and category budgets, not only what is already paid."
          action={<Switch aria-label="Include estimates per person" checked={trip.show_estimated_per_head !== false} disabled={!canChange || updateTrip.isPending}
            onCheckedChange={checked => { void update({ show_estimated_per_head: checked }, checked ? 'Estimates are included' : 'Only paid amounts are used') }} />} />
        <SettingsRow title="Rounding when settling up" help="Changes how the amounts between members are shown.">
          <fieldset disabled={!canChange || updateTrip.isPending}>
            <legend className="sr-only">Rounding when settling up</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {ROUNDING.map(({ value, label, help }) => {
                const isSelected = (trip.rounding_mode || 'PAISE') === value
                return (
                  <label key={value} className={`relative rounded-xl border p-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring ${canChange ? 'cursor-pointer' : 'cursor-not-allowed'} ${isSelected ? 'border-primary bg-primary/10' : `border-border ${canChange ? 'hover:bg-accent' : ''}`}`}>
                    <input type="radio" name="rounding" value={value} checked={isSelected} onChange={() => { void update({ rounding_mode: value }, 'Rounding saved') }} className="sr-only" />
                    <span className="block text-sm font-semibold text-foreground">{label}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{help}</span>
                  </label>
                )
              })}
            </div>
          </fieldset>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection icon={Database} title="Data">
        <SettingsRow title="Download a copy" help="Saves everything except receipt photos in one file. Keep it private. It cannot be loaded back automatically."
          action={<Button variant="outline" size="sm" onClick={() => downloadFile(JSON.stringify(createTripBackup(trip), null, 2), exportFilename(trip.name, 'json'), 'application/json')}>Download backup</Button>} />
        <SettingsRow title="Share out leftover paise" help="Splits leave 1 paisa over at times. Use this if one person keeps getting it."
          action={<Button variant="outline" size="sm" disabled={!can('expenses.edit') || resyncExpenses.isPending} onClick={() => setResyncing(true)}>Fix rounding</Button>} />
      </SettingsSection>

      <EditEventDialog trip={trip} open={editing} onOpenChange={setEditing} />
      <ConfirmModal
        isOpen={resyncing}
        onClose={() => setResyncing(false)}
        onConfirm={handleResync}
        title="Share out leftover paise"
        description="This checks every expense and spreads the leftover paise evenly over the members. Amounts change by 1 paisa at most. It may take a few seconds."
        requiredText="resync"
        isDestructive={false}
      />
    </div>
  )
}
