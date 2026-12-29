import { useState } from 'react'
import { useAddMemberGroup, useUpdateMemberGroup, useDeleteMemberGroup } from '@/features/members/hooks/useMemberGroups'
import { useTrip } from '@/features/trips/hooks/useTrip'
import { useTripAccess } from '@/features/trips/hooks/useTripAccess'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { Users, Plus, Pencil, Trash2, X, Save } from 'lucide-react'
import { useToast } from '@/hooks/use-toast'
import { withAllGroup, ALL_GROUP_ID } from '@/lib/groups'
import { amountGroupOf, moveOutOfOtherGroups } from '@/lib/expected'
import { amountText, formatMoney, parseOptionalAmount } from '@/lib/money'
import { isReservedGroupName } from '@/lib/validation'
import type { MemberGroup } from '@/types/trip'

interface ManageGroupsModalProps {
  tripId: string
  members: any[]
  groups: MemberGroup[]
  trigger?: React.ReactNode
}

export function ManageGroupsModal({ tripId, members, groups, trigger }: ManageGroupsModalProps) {
  const { data: trip } = useTrip(tripId)
  const { can } = useTripAccess(trip)
  const [open, setOpen] = useState(false)
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null)

  const [name, setName] = useState('')
  const [amount, setAmount] = useState('')
  const [selectedMemberIds, setSelectedMemberIds] = useState<Set<string>>(new Set())

  const addGroup = useAddMemberGroup()
  const updateGroup = useUpdateMemberGroup()
  const deleteGroup = useDeleteMemberGroup()
  const { toast } = useToast()

  const amountPaise = parseOptionalAmount(amount)
  /** The other group this person would leave. Each person is in one group with an amount, so nobody is asked to pay twice. */
  const leaves = (memberId: string) => amountPaise ? amountGroupOf(groups.filter(group => group.id !== editingGroupId), memberId) : undefined
  // Taking someone out of another group changes that group, which needs edit access.
  const isLocked = (memberId: string) => !!leaves(memberId) && !can('members.edit')
  const activeMemberIds = members.filter(member => member.status !== 'INACTIVE' && !isLocked(member.id)).map(member => member.id as string)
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

  const handleEdit = (group: any) => {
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
    } catch (err: any) {
      toast({ title: 'Failed to save group', description: err.message, variant: 'destructive' })
    }
  }

  const handleDelete = async (groupId: string) => {
    if (confirm('Are you sure you want to delete this group?')) {
      try {
        await deleteGroup.mutateAsync({ groupId, tripId })
        toast({ title: 'Group deleted' })
        if (editingGroupId === groupId) resetForm()
      } catch (err: any) {
        toast({ title: 'Failed to delete group', description: err.message, variant: 'destructive' })
      }
    }
  }

  const toggleMember = (memberId: string) => {
    const next = new Set(selectedMemberIds)
    if (next.has(memberId)) next.delete(memberId)
    else next.add(memberId)
    setSelectedMemberIds(next)
  }

  if (!can('members.add') && !can('members.edit') && !can('members.delete')) return null

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        {trigger || (
          <Button aria-label="Manage member groups" variant="outline" className="rounded-full shadow-sm">
            <Users className="w-4 h-4 sm:mr-2" />
            <span className="hidden sm:inline">Groups</span>
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="glass border border-border/50 max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users className="w-5 h-5 text-primary" />
            Manage Member Groups
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-6 pt-2">
          {members.length > 0 && !editingGroupId && (
            <div className="space-y-2">
              <Label className="text-xs uppercase text-muted-foreground font-bold tracking-wider">Existing Groups</Label>
              <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                {withAllGroup(groups, members).map(g => (
                  <div key={g.id} className="flex items-center justify-between p-2 rounded-lg bg-background/50 border border-border/50">
                    <div>
                      <div className="font-semibold text-sm">{g.name}</div>
                      <div className="text-xs text-muted-foreground">{g.member_ids?.length || 0} {g.id === ALL_GROUP_ID ? 'active members, updated automatically' : g.member_ids?.length === 1 ? 'member' : 'members'}{g.amount_paise ? ` · ${formatMoney(g.amount_paise, trip?.currency)} per head` : ''}</div>
                    </div>
                    {g.id !== ALL_GROUP_ID && <div className="flex gap-1">
                      {can('members.edit') && <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-foreground" aria-label={`Edit group ${g.name}`} onClick={() => handleEdit(g)}>
                        <Pencil className="w-4 h-4" />
                      </Button>}
                      {can('members.delete') && <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:bg-destructive/10" aria-label={`Delete group ${g.name}`} onClick={() => handleDelete(g.id)}>
                        <Trash2 className="w-4 h-4" />
                      </Button>}
                    </div>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {(editingGroupId || can('members.add')) && <div className="space-y-4 p-4 rounded-xl border border-border/50 bg-background/30">
            <div className="flex items-center justify-between mb-2">
              <Label className="font-bold text-sm">
                {editingGroupId ? 'Edit Group' : 'Create New Group'}
              </Label>
              {editingGroupId && (
                <Button variant="ghost" size="sm" className="h-6 text-xs px-2" onClick={resetForm}>
                  <X className="w-3 h-3 mr-1" /> Cancel Edit
                </Button>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="group-name" className="text-xs">Group Name</Label>
              <Input
                id="group-name"
                placeholder="Enter group name"
                value={name}
                onChange={e => setName(e.target.value)}
                className="bg-background/80 h-10"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="group-amount" className="text-xs">Amount per head (₹, optional)</Label>
              <Input id="group-amount" inputMode="decimal" autoComplete="off" value={amount} onChange={e => setAmount(e.target.value)}
                aria-invalid={amountPaise === undefined} aria-describedby="group-amount-help" className="bg-background/80 h-10" />
              <p id="group-amount-help" className="text-xs text-muted-foreground">Leave it empty to use the group only for picking people quickly.</p>
            </div>

            <div className="space-y-2">
              <Label className="text-xs flex justify-between items-center">
                <span>Select Members</span>
                <span className="text-muted-foreground font-normal">{selectedMemberIds.size} selected</span>
              </Label>
              <div className="max-h-48 overflow-y-auto space-y-1 p-1 rounded-md border border-border/30 bg-background/50">
                {activeMemberIds.length > 0 && (
                  <label className="flex items-center gap-3 p-2 hover:bg-background/80 rounded-md cursor-pointer transition-colors border-b border-border/40">
                    <Checkbox checked={allActiveSelected} onCheckedChange={() => setSelectedMemberIds(new Set(allActiveSelected ? [] : activeMemberIds))} />
                    <span className="text-sm font-semibold">Select all members</span>
                  </label>
                )}
                {members.map(m => (
                  <label key={m.id} className="flex items-center gap-3 p-2 hover:bg-background/80 rounded-md cursor-pointer transition-colors">
                    <Checkbox
                      checked={selectedMemberIds.has(m.id) && !isLocked(m.id)}
                      disabled={isLocked(m.id)}
                      onCheckedChange={() => toggleMember(m.id)}
                    />
                    <span className={`text-sm ${m.status === 'INACTIVE' ? 'text-muted-foreground italic' : ''}`}>
                      {m.name} {m.status === 'INACTIVE' ? '(Inactive)' : ''}
                      {leaves(m.id) && <span className="block text-xs text-muted-foreground">Now in {leaves(m.id)!.name}</span>}
                    </span>
                  </label>
                ))}
                {members.length === 0 && (
                  <div className="p-4 text-center text-xs text-muted-foreground">No members found.</div>
                )}
              </div>
            </div>

            <Button onClick={handleSave} className="w-full" disabled={addGroup.isPending || updateGroup.isPending}>
              {editingGroupId ? (
                <><Save className="w-4 h-4 mr-2" /> Save Changes</>
              ) : (
                <><Plus className="w-4 h-4 mr-2" /> Create Group</>
              )}
            </Button>
          </div>}

        </div>
      </DialogContent>
    </Dialog>
  )
}
