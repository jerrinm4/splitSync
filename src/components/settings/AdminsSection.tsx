import { useState } from 'react'
import { format } from 'date-fns'
import { Shield, Trash2, UserPlus } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useRemoveTripAdmin, useTripAdmins, useTripOwner, type TripAdmin } from '@/features/trips/hooks/useTripAdmins'
import { useOnline } from '@/hooks/use-online'
import { useToast } from '@/hooks/use-toast'
import { describeAccess } from '@/lib/permissions'
import { AdminAccessDialog } from './AdminAccessDialog'
import { SettingsRow, SettingsSection } from './SettingsSection'

/** `unsent`: the event is only on this device, so the server has no list of admins for it yet. */
export function AdminsSection({ tripId, isOwner, unsent }: { tripId: string; isOwner: boolean; unsent?: boolean }) {
  const { data: admins, isLoading: adminsLoading, refetch: refetchAdmins } = useTripAdmins(unsent ? '' : tripId)
  const { data: owner, isLoading: ownerLoading, refetch: refetchOwner } = useTripOwner(unsent ? '' : tripId)
  const removeAdmin = useRemoveTripAdmin()
  const online = useOnline()
  const { toast } = useToast()
  // The admin stays set while the dialog closes, so its text does not change on the way out.
  const [access, setAccess] = useState<{ open: boolean; admin?: TripAdmin }>({ open: false })
  const [removing, setRemoving] = useState<{ id: string; email: string } | null>(null)

  const remove = async () => {
    if (!removing) return
    try {
      await removeAdmin.mutateAsync({ tripId, userId: removing.id })
      toast({ title: 'Admin removed' })
      setRemoving(null)
    } catch (error) {
      toast({ title: 'The admin was not removed', description: error instanceof Error ? error.message : undefined, variant: 'destructive' })
    }
  }

  return (
    <SettingsSection icon={Shield} title="Who can manage">
      {unsent ? <SettingsRow title="Admins" help="You can add admins once this event is sent." />
        : adminsLoading || ownerLoading ? <SettingsRow title="Admins" help="Loading..." />
        : !owner || !admins ? (
          <SettingsRow title="Admins" help={<span role="alert">{online ? 'The list of admins could not be loaded.' : 'The list of admins is not saved on this device yet. Connect to the internet to load it.'}</span>}
            action={<Button variant="outline" size="sm" onClick={() => { void refetchAdmins(); void refetchOwner() }}>Try again</Button>} />
        ) : <>
          <SettingsRow title={<span className="min-w-0 break-all">{owner.email}</span>} help="Created this event" action={<Badge>Owner</Badge>} />
          {admins.map(admin => (
            <SettingsRow key={admin.user_id} title={<span className="min-w-0 break-all">{admin.email}</span>} help={`${admin.permissions ? `${describeAccess(admin.permissions)} · ` : ''}Admin since ${format(new Date(admin.created_at), 'd MMM yyyy')}`}
              action={isOwner && <>
                {admin.permissions && <Button variant="outline" size="sm" aria-label={`Change access for ${admin.email}`} disabled={!online} onClick={() => setAccess({ open: true, admin })}>Change access</Button>}
                <Button variant="ghost" size="icon" aria-label={`Remove admin ${admin.email}`} disabled={!online} className="text-negative hover:text-negative" onClick={() => setRemoving({ id: admin.user_id, email: admin.email })}><Trash2 /></Button>
              </>} />
          ))}
          {isOwner && <SettingsRow title="Add an admin" help={online ? 'You choose what each admin can add, edit or delete.' : 'Needs internet. Admins can be changed when you are back online.'}
            action={<Button variant="outline" size="sm" disabled={!online} onClick={() => setAccess({ open: true })}><UserPlus /> Add admin</Button>} />}
        </>}

      <AdminAccessDialog tripId={tripId} admin={access.admin} open={access.open} onClose={() => setAccess(current => ({ ...current, open: false }))} />

      <Dialog open={!!removing} onOpenChange={open => { if (!open) setRemoving(null) }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Remove this admin?</DialogTitle>
            <DialogDescription><strong className="break-all">{removing?.email}</strong> will no longer be able to open or change this event.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoving(null)} disabled={removeAdmin.isPending}>Cancel</Button>
            <Button variant="destructive" onClick={() => { void remove() }} disabled={removeAdmin.isPending}>{removeAdmin.isPending ? 'Removing...' : 'Remove admin'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SettingsSection>
  )
}
