import { useQueuedMutation } from '@/lib/offline/useQueuedMutation'

export function useManageFunds() {
  return useQueuedMutation(({ action, memberId, amountPaise, note }: { action: 'ADD' | 'REMOVE', tripId: string, memberId: string, amountPaise: number, note?: string }) => ({
    kind: 'fund', id: crypto.randomUUID(), action, memberId, amountPaise, note: note || '',
  }))
}
