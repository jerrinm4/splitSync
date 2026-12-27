import { useQueuedMutation } from '@/lib/offline/useQueuedMutation'

export function useAddMemberGroup() {
  return useQueuedMutation(({ name, memberIds }: { tripId: string, name: string, memberIds: string[] }) => ({ kind: 'group.create', id: crypto.randomUUID(), name, memberIds }))
}

export function useUpdateMemberGroup() {
  return useQueuedMutation(({ groupId, updates }: { groupId: string, tripId: string, updates: { name?: string, member_ids?: string[] } }) => ({
    kind: 'group.update', id: groupId, changes: updates,
  }))
}

export function useDeleteMemberGroup() {
  return useQueuedMutation(({ groupId }: { groupId: string, tripId: string }) => ({ kind: 'group.delete', id: groupId }))
}
