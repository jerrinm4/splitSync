import { useMemo, useState, type ReactNode } from 'react'
import { ExpensePicker } from '@/components/expenses/ExpensePicker'
import { AddPeopleFields } from '@/components/members/AddPeopleFields'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useResplitExpenses } from '@/features/expenses/hooks/useExpenses'
import { useUpdateMemberGroup } from '@/features/members/hooks/useMemberGroups'
import { useAddMember } from '@/features/members/hooks/useMembers'
import { usePastPeople } from '@/features/members/hooks/usePastPeople'
import { useToast } from '@/hooks/use-toast'
import { formatMoney } from '@/lib/money'
import { sameName } from '@/lib/people'
import type { TripAccess } from '@/lib/permissions'
import type { TripDetails } from '@/types/trip'

const count = (list: unknown[], one: string, many: string) => `${list.length} ${list.length === 1 ? one : many}`

function AddMembersForm({ trip, access, onClose }: { trip: TripDetails; access: TripAccess; onClose: () => void }) {
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  const [chosen, setChosen] = useState<string[]>([])
  const [groupId, setGroupId] = useState('')
  const [expenseIds, setExpenseIds] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  // The form keeps the list it opened with, so people who were just added do not change it while it is saving.
  const [members] = useState(trip.trip_members)
  const suggestions = usePastPeople(trip.id, members, true)
  const addMember = useAddMember()
  const updateGroup = useUpdateMemberGroup()
  const resplit = useResplitExpenses()
  const { toast } = useToast()

  const typedName = chosen.some(person => sameName(person) === sameName(name)) ? '' : name.trim()
  const newNames = [...chosen, ...(typedName ? [typedName] : [])]
  const newPeople = newNames.length === 1 ? newNames[0]! : `${newNames.length} people`
  const equalExpenses = useMemo(() => trip.expenses.filter(expense => expense.split_method === 'EQUAL' && access.canEditExpense(expense)), [trip.expenses, access])
  const withAmount = (label: string, amount: number | null | undefined) => `${label}${amount ? ` · ${formatMoney(amount, trip.currency)}` : ''}`

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!newNames.length || saving) return
    setSaving(true)
    const newIds: string[] = []
    try {
      try {
        for (const person of newNames) {
          const isTyped = person === typedName
          newIds.push((await addMember.mutateAsync({ tripId: trip.id, name: person, note: isTyped ? note : '' })).id)
          // If a later one fails, trying again must not add this person twice.
          if (isTyped) setName('')
          else setChosen(current => current.filter(other => other !== person))
        }
      } finally {
        const group = trip.trip_member_groups.find(item => item.id === groupId)
        if (group && newIds.length) await updateGroup.mutateAsync({ tripId: trip.id, groupId: group.id, updates: { member_ids: [...group.member_ids, ...newIds] } })
      }
      const expenses = equalExpenses.filter(({ id }) => expenseIds.includes(id))
      await resplit.mutateAsync({ tripId: trip.id, expenses, people: current => [...current, ...newIds] })
      toast({
        title: newIds.length > 1 ? `${newIds.length} members added` : 'Member added',
        description: expenses.length ? `Also included in ${count(expenses, 'earlier expense', 'earlier expenses')}.` : undefined,
      })
      onClose()
    } catch (error) {
      const everyoneAdded = newIds.length === newNames.length
      toast({ title: everyoneAdded ? 'Not in every earlier expense' : 'Not everyone was added', description: error instanceof Error ? error.message : undefined, variant: 'destructive' })
      if (everyoneAdded) onClose()
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <AddPeopleFields name={name} onName={setName} suggestions={suggestions} chosen={chosen} onChosen={setChosen} existing={members.map(member => member.name)} />
      {(!chosen.length || typedName) && <div className="space-y-2">
        <Label htmlFor="note">Note (Optional)</Label>
        <Textarea id="note" rows={2} value={note} onChange={event => setNote(event.target.value)} autoComplete="off" />
      </div>}
      {trip.trip_member_groups.length > 0 && access.can('members.edit') && <div className="space-y-2">
        <Label htmlFor="new-member-group">Group (Optional)</Label>
        <Select id="new-member-group" value={groupId} onChange={event => setGroupId(event.target.value)}>
          <option value="">{withAmount('No group', trip.per_head_paise)}</option>
          {trip.trip_member_groups.map(group => <option key={group.id} value={group.id}>{withAmount(group.name, group.amount_paise)}</option>)}
        </Select>
      </div>}
      <ExpensePicker title="Include in earlier expenses?" help={`Only expenses that are split equally. Tick the ones ${newNames.length ? newPeople : 'this person'} should share.`}
        expenses={equalExpenses} chosen={expenseIds} onChosen={setExpenseIds} currency={trip.currency} people={now => now + Math.max(newNames.length, 1)} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={saving} className="min-w-0"><span className="truncate">{saving ? 'Saving...' : `Add ${newNames.length ? newPeople : 'Member'}`}</span></Button>
      </DialogFooter>
    </form>
  )
}

/** `children` is the button that opens it. */
export function AddMembersDialog({ trip, access, children }: { trip: TripDetails; access: TripAccess; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add members</DialogTitle>
          <DialogDescription>Add one person, or several from your other events.</DialogDescription>
        </DialogHeader>
        <AddMembersForm trip={trip} access={access} onClose={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}
