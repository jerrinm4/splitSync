import { useState } from 'react'
import { SponsorLabelField } from '@/components/members/SponsorLabelField'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useDeleteMember, useUpdateMember } from '@/features/members/hooks/useMembers'
import { useToast } from '@/hooks/use-toast'
import { activeExpenses, buyersOf } from '@/lib/expense-list'
import { isSponsor, SPONSOR } from '@/lib/sponsors'
import type { TripDetails, TripMember } from '@/types/trip'

interface Props { trip: TripDetails; member: TripMember; onClose: () => void }
const reason = (error: unknown) => error instanceof Error ? error.message : 'Please try again.'

export function EditMemberDialog({ trip, member, onClose }: Props) {
  const [name, setName] = useState(member.name)
  const [note, setNote] = useState(member.note || '')
  const [sponsor, setSponsor] = useState(isSponsor(member))
  const [label, setLabel] = useState(member.sponsor_label || SPONSOR)
  // A sponsor is in no expense. Someone who is would leave a share behind that nobody pays.
  const expenses = activeExpenses(trip.expenses).filter(expense => [...expense.expense_splits, ...buyersOf(expense)].some(share => share.member_id === member.id)).length
  // In a closed event the shares stay as they are, and a sponsor changes them.
  const closed = !!trip.closed_at
  const canSponsor = !closed && (sponsor || expenses === 0)
  const updateMember = useUpdateMember()
  const { toast } = useToast()
  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!name.trim()) return
    try {
      await updateMember.mutateAsync({ tripId: trip.id, memberId: member.id, name: name.trim(), note: note.trim() || undefined, ...(sponsor || isSponsor(member) ? { sponsorLabel: sponsor ? label.trim() || SPONSOR : null } : {}) })
      toast({ title: 'Member updated successfully' })
      onClose()
    } catch (error) {
      toast({ title: 'This was not saved', description: reason(error), variant: 'destructive' })
    }
  }
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit Details</DialogTitle>
          <DialogDescription>Change the name and note, or make this person a sponsor.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <div className="space-y-2"><Label htmlFor="editName">Name</Label><Input id="editName" value={name} onChange={event => setName(event.target.value)} required autoComplete="off" /></div>
          <div className="space-y-2"><Label htmlFor="editNote">Note (Optional)</Label><Textarea id="editNote" rows={2} value={note} onChange={event => setNote(event.target.value)} autoComplete="off" /></div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-4"><Label htmlFor="editSponsor" className="font-medium">Sponsor</Label><Switch id="editSponsor" checked={sponsor} disabled={!canSponsor} onCheckedChange={setSponsor} aria-describedby="editSponsorHelp" /></div>
            <p id="editSponsorHelp" className="text-xs text-muted-foreground">{closed ? 'This cannot change while the event is closed.' : canSponsor ? "Gives money to the event wallet, and is in no expense. It lowers everyone's share."
              : `Only for someone who is in no expense. ${member.name} is in ${expenses === 1 ? '1 expense' : `${expenses} expenses`}: take them out of ${expenses === 1 ? 'it' : 'those'} first.`}</p>
          </div>
          {sponsor && <SponsorLabelField value={label} onChange={setLabel} />}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={updateMember.isPending}>{updateMember.isPending ? 'Saving...' : 'Save'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Only someone without any money in the event can be deleted. */
export function DeleteMemberDialog({ trip, member, onClose, onDeleted }: Props & { onDeleted: () => void }) {
  const deleteMember = useDeleteMember()
  const { toast } = useToast()
  const isThem = (id: string | null | undefined) => id === member.id
  const [hasHistory] = useState(() => trip.fund_transactions.some(fund => isThem(fund.member_id)) || !!trip.cash_handovers?.some(handover => isThem(handover.member_id)) || trip.expenses.some(expense =>
    isThem(expense.paid_by_member_id) || isThem(expense.cash_member_id) || expense.expense_payers?.some(payer => isThem(payer.member_id)) || expense.expense_splits?.some(share => isThem(share.member_id))))
  const remove = async () => {
    try {
      await deleteMember.mutateAsync({ tripId: trip.id, memberId: member.id })
      toast({ title: 'Member deleted' })
      onDeleted()
    } catch (error) {
      toast({ title: 'Could not delete member', description: reason(error), variant: 'destructive' })
    }
  }
  return (
    <Dialog open onOpenChange={() => { if (!deleteMember.isPending) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete member</DialogTitle>
          <DialogDescription>{hasHistory
            ? 'This member has financial history. If they do not take part, choose Not taking part in their menu. Everything so far stays.'
            : 'This will permanently remove this member from the event.'}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={deleteMember.isPending} onClick={onClose}>Cancel</Button>
          {!hasHistory && <Button type="button" variant="destructive" onClick={() => { void remove() }} disabled={deleteMember.isPending}>{deleteMember.isPending ? 'Deleting...' : 'Delete member'}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
