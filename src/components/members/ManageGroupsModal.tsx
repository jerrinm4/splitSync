import { useState, type ReactNode } from 'react'
import { useAddMemberGroup, useUpdateMemberGroup, deleteMemberGroup } from '@/features/members/hooks/useMemberGroups'
import { useTripAccess } from '@/features/trips/hooks/useTripAccess'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { ConfirmModal } from '@/components/ui/confirm-modal'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { Pencil, Trash2 } from 'lucide-react'
import { toastWithUndo, useToast } from '@/hooks/use-toast'
import { withAllGroup, ALL_GROUP_ID } from '@/lib/groups'
import { amountGroupOf, moveOutOfOtherGroups } from '@/lib/expected'
import { amountText, formatMoney, parseOptionalAmount } from '@/lib/money'
import { isReservedGroupName } from '@/lib/validation'
import type { MemberGroup, TripDetails, TripMember } from '@/types/trip'

interface ManageGroupsModalProps {
  trip: TripDetails
  members: TripMember[]
  groups: MemberGroup[]
  /** The button that opens it. */
  children: ReactNode
}

/** Groups pick several people at once, and can say what each person in them should pay. */
export function ManageGroupsModal({ trip, members, groups, children }: ManageGroupsModalProps) {
  const tripId = trip.id
  const { can } = useTripAccess(trip)
  const [open, setOpen] = useState(false)
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null)

  const [name, setName] = useState('')
  const [amount, setAmount] = useState('')
  const [selectedMemberIds, setSelectedMemberIds] = useState<Set<string>>(new Set())
  const [deleting, setDeleting] = useState<{ id: string; name: string } | null>(null)
  // Separate, so the name stays while the pop-up fades out.
  const [confirmDelete, setConfirmDelete] = useState(false)

  const addGroup = useAddMemberGroup()
  const updateGroup = useUpdateMemberGroup()
  const { toast } = useToast()

  const amountPaise = parseOptionalAmount(amount)
  /** The other group this person would leave. Each person is in one group with an amount, so nobody is asked to pay twice. */
  const leaves = (memberId: string) => amountPaise ? amountGroupOf(groups.filter(group => group.id !== editingGroupId), memberId) : undefined
  // Taking someone out of another group changes that group, which needs edit access.
  const isLocked = (memberId: string) => !!leaves(memberId) && !can('members.edit')
  const activeMemberIds = members.filter(member => member.status !== 'INACTIVE' && !isLocked(member.id)).map(member => member.id)
  const allActiveSelected = activeMemberIds.length > 0 && activeMemberIds.every(id => selectedMemberIds.has(id))

  const handleOpenChange = (isOpen: boolean) => {
    setOpen(isOpen)
    if (!isOpen) {
      resetForm()
    }
  }

  const resetForm = () => {
    setEditingGroupId(null)
    setName('')
    setAmount('')
    setSelectedMemberIds(new Set())
  }

  const handleEdit = (group: Pick<MemberGroup, 'id' | 'name' | 'member_ids' | 'amount_paise'>) => {
    setEditingGroupId(group.id)
    setName(group.name)
    setAmount(amountText(group.amount_paise))
    setSelectedMemberIds(new Set(group.member_ids || []))
  }

  const handleSave = async () => {
    if (!name.trim()) {
      toast({ title: 'Group name is required', variant: 'destructive' })
      return
    }
    if (isReservedGroupName(name)) {
      toast({ title: 'All is already there', description: 'The built-in All group always includes every active member. Choose another name.', variant: 'destructive' })
      return
    }

    if (amountPaise === undefined) {
      toast({ title: 'Check the amount', description: 'Enter an amount above 0, or leave it empty.', variant: 'destructive' })
      return
    }

    const memberIds = Array.from(selectedMemberIds).filter(id => !isLocked(id))
    const moves = amountPaise ? moveOutOfOtherGroups(groups, memberIds, editingGroupId || undefined) : []
    const moved = memberIds.filter(id => leaves(id)).length
    const description = moved ? `${moved} ${moved === 1 ? 'person' : 'people'} moved here from another group.` : undefined
    try {
      for (const move of moves) await updateGroup.mutateAsync({ groupId: move.groupId, tripId, updates: { member_ids: move.memberIds } })
      if (editingGroupId) {
        await updateGroup.mutateAsync({
          groupId: editingGroupId,
          tripId,
          updates: {
            name: name.trim(),
            member_ids: memberIds,
            amount_paise: amountPaise,
          }
        })
        toast({ title: 'Group updated', description })
      } else {
        await addGroup.mutateAsync({
          tripId,
          name: name.trim(),
          memberIds,
          amountPaise,
        })
        toast({ title: 'Group created', description })
      }
      resetForm()
    } catch (error) {
      toast({ title: 'Failed to save group', description: error instanceof Error ? error.message : undefined, variant: 'destructive' })
    }
  }

  const handleDelete = async (groupId: string) => {
    toastWithUndo('Group deleted', groups.find(group => group.id === groupId)?.name, await deleteMemberGroup(tripId, groupId))
    if (editingGroupId === groupId) resetForm()
  }

  const toggleMember = (memberId: string) => {
    const next = new Set(selectedMemberIds)
    if (next.has(memberId)) next.delete(memberId)
    else next.add(memberId)
    setSelectedMemberIds(next)
  }

  if (!can('members.add') && !can('members.edit') && !can('members.delete')) return null

  const listed = withAllGroup(groups, members)
  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogTrigger asChild>{children}</DialogTrigger>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Manage Member Groups</DialogTitle>
            <DialogDescription>Pick several people with one tap, and set what each of them should pay.</DialogDescription>
          </DialogHeader>

          {listed.length > 0 && !editingGroupId && (
            <ul className="divide-y divide-border rounded-xl border border-border">
              {listed.map(group => (
                <li key={group.id} className="flex min-h-14 items-center justify-between gap-2 py-1 pl-3 pr-1">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold">{group.name}</div>
                    <div className="text-xs text-muted-foreground">{group.member_ids?.length || 0} {group.id === ALL_GROUP_ID ? 'active members, updated automatically' : group.member_ids?.length === 1 ? 'member' : 'members'}{group.amount_paise ? ` · ${formatMoney(group.amount_paise, trip.currency)} per head` : ''}</div>
                  </div>
                  {group.id !== ALL_GROUP_ID && <div className="flex shrink-0">
                    {can('members.edit') && <Button variant="ghost" size="icon" aria-label={`Edit group ${group.name}`} onClick={() => handleEdit(group)}><Pencil /></Button>}
                    {can('members.delete') && <Button variant="ghost" size="icon" className="text-negative hover:text-negative" aria-label={`Delete group ${group.name}`} onClick={() => { setDeleting(group); setConfirmDelete(true) }}><Trash2 /></Button>}
                  </div>}
                </li>
              ))}
            </ul>
          )}

          {(editingGroupId || can('members.add')) && <form noValidate onSubmit={event => { event.preventDefault(); void handleSave() }} className="space-y-4">
            <div className="flex min-h-9 items-center justify-between gap-3">
              <h3 className="font-semibold">{editingGroupId ? 'Edit Group' : 'Create New Group'}</h3>
              {editingGroupId && <Button type="button" variant="ghost" size="sm" onClick={resetForm}>Cancel Edit</Button>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="group-name">Group Name</Label>
              <Input id="group-name" value={name} onChange={event => setName(event.target.value)} autoComplete="off" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="group-amount">Amount per head (₹, optional)</Label>
              <Input id="group-amount" inputMode="decimal" autoComplete="off" value={amount} onChange={event => setAmount(event.target.value)} aria-invalid={amountPaise === undefined} aria-describedby="group-amount-help" />
              <p id="group-amount-help" className="text-xs text-muted-foreground">Leave it empty to use the group only for picking people quickly.</p>
            </div>
            <fieldset className="min-w-0 space-y-2">
              <legend className="float-left mb-2 flex w-full items-center justify-between text-sm font-medium"><span>Select Members</span><span className="font-normal text-muted-foreground">{selectedMemberIds.size} selected</span></legend>
              <ul className="clear-both max-h-64 divide-y divide-border overflow-y-auto rounded-xl border border-border">
                {activeMemberIds.length > 0 && <li>
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm font-semibold hover:bg-accent">
                    <Checkbox checked={allActiveSelected} onCheckedChange={() => setSelectedMemberIds(new Set(allActiveSelected ? [] : activeMemberIds))} /> Select all members
                  </label>
                </li>}
                {members.map(member => (
                  <li key={member.id}>
                    <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-accent">
                      <Checkbox checked={selectedMemberIds.has(member.id) && !isLocked(member.id)} disabled={isLocked(member.id)} onCheckedChange={() => toggleMember(member.id)} />
                      <span className="min-w-0">
                        {member.name}{member.status === 'INACTIVE' && <span className="text-muted-foreground"> (Inactive)</span>}
                        {leaves(member.id) && <span className="block text-xs text-muted-foreground">Now in {leaves(member.id)!.name}</span>}
                      </span>
                    </label>
                  </li>
                ))}
                {members.length === 0 && <li className="p-4 text-center text-sm text-muted-foreground">No members found.</li>}
              </ul>
            </fieldset>
            <Button type="submit" className="w-full" disabled={addGroup.isPending || updateGroup.isPending}>{editingGroupId ? 'Save Changes' : 'Create Group'}</Button>
          </form>}
        </DialogContent>
      </Dialog>
      <ConfirmModal isOpen={confirmDelete} onClose={() => setConfirmDelete(false)} onConfirm={() => handleDelete(deleting!.id)} title={`Delete the group ${deleting?.name || ''}?`} confirmLabel="Delete group"
        description="The people in it stay in the event, and expenses do not change." />
    </>
  )
}
