import { useState } from 'react'
import { ExpensePicker } from '@/components/expenses/ExpensePicker'
import { SponsorLabelField } from '@/components/members/SponsorLabelField'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useResplitExpenses } from '@/features/expenses/hooks/useExpenses'
import { useDeleteMember, useUpdateMember } from '@/features/members/hooks/useMembers'
import { useToast } from '@/hooks/use-toast'
import { activeExpenses, buyersOf } from '@/lib/expense-list'
import type { TripAccess } from '@/lib/permissions'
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
  const canSponsor = sponsor || expenses === 0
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
            <p id="editSponsorHelp" className="text-xs text-muted-foreground">{canSponsor ? 'Gives money to the event wallet, and is in no expense.'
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

/** Takes someone out of new expenses, or puts them back, and changes earlier expenses with them if wanted. */
export function MemberStatusDialog({ trip, member, access, onClose }: Props & { access: TripAccess }) {
  // What was true when it opened, so the words do not change while it is saving.
  const [disabling] = useState(member.status !== 'INACTIVE')
  const [expenses] = useState(() => trip.expenses.filter(expense => expense.split_method === 'EQUAL' && access.canEditExpense(expense)
    && expense.expense_splits.some(share => share.member_id === member.id) === disabling
    // Someone has to share the cost, so an expense that is only for this person stays as it is.
    && !(disabling && expense.expense_splits.length === 1)))
  const [chosen, setChosen] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const updateMember = useUpdateMember()
  const resplit = useResplitExpenses()
  const { toast } = useToast()
  const save = async () => {
    setSaving(true)
    try {
      await updateMember.mutateAsync({ tripId: trip.id, memberId: member.id, name: member.name, status: disabling ? 'INACTIVE' : 'ACTIVE' })
      // As they are now, not as they were when this opened: someone else may have changed one in between.
      const changed = trip.expenses.filter(({ id }) => chosen.includes(id))
      await resplit.mutateAsync({ tripId: trip.id, expenses: changed, people: current => disabling ? current.filter(id => id !== member.id) : [...current, member.id] })
      toast({ title: `${member.name} is ${disabling ? 'disabled' : 'active again'}`, description: changed.length ? `${changed.length} ${changed.length === 1 ? 'expense was' : 'expenses were'} split again.` : undefined })
      onClose()
    } catch (error) {
      toast({ title: 'This was not saved', description: reason(error), variant: 'destructive' })
      setSaving(false)
    }
  }
  return (
    <Dialog open onOpenChange={() => { if (!saving) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{disabling ? 'Disable Member?' : 'Enable Member?'}</DialogTitle>
          <DialogDescription>{disabling ? 'They are left out of new expenses. Everything so far stays, and you can enable them again at any time.' : 'They can be chosen in new expenses again.'}</DialogDescription>
        </DialogHeader>
        {!isSponsor(member) && <ExpensePicker title={disabling ? 'Also take out of earlier expenses?' : 'Also put back in earlier expenses?'} help="Only expenses that are split equally."
          expenses={expenses} chosen={chosen} onChosen={setChosen} currency={trip.currency} people={now => disabling ? now - 1 : now + 1} />}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancel</Button>
          <Button type="button" variant={disabling ? 'destructive' : 'default'} disabled={saving} onClick={() => { void save() }}>{saving ? 'Saving...' : disabling ? 'Disable' : 'Enable'}</Button>
        </DialogFooter>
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
            ? 'This member has financial history. Disable the member to keep existing expenses, payments and balances intact.'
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
