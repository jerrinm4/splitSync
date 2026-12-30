import { submitWithUndo } from '@/lib/offline/outbox'
import { useQueuedMutation } from '@/lib/offline/useQueuedMutation'

export function useAddMemberGroup() {
  return useQueuedMutation(({ name, memberIds, amountPaise }: { tripId: string, name: string, memberIds: string[], amountPaise?: number | null }) => ({ kind: 'group.create', id: crypto.randomUUID(), name, memberIds, amountPaise }))
}

export function useUpdateMemberGroup() {
  return useQueuedMutation(({ groupId, updates }: { groupId: string, tripId: string, updates: { name?: string, member_ids?: string[], amount_paise?: number | null } }) => ({
    kind: 'group.update', id: groupId, changes: updates,
  }))
}

export const deleteMemberGroup = (tripId: string, groupId: string) => submitWithUndo(tripId, [{ kind: 'group.delete', id: groupId }])
