import { useQueuedMutation } from '@/lib/offline/useQueuedMutation'
import type { CashHandover } from '@/types/trip'

/** Gives shared wallet money to a member who buys for the event, or takes it back. */
export function useMoveCash() {
  return useQueuedMutation(({ type, memberId, amountPaise, note }: { type: CashHandover['type']; tripId: string; memberId: string; amountPaise: number; note?: string }) => ({
    kind: 'cash', id: crypto.randomUUID(), action: type, memberId, amountPaise, note: note || '',
  }))
}
