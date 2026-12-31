import { useMutation } from '@tanstack/react-query'
import type { Operation } from '@/lib/offline/operations'
import { submitOperations } from '@/lib/offline/outbox'

/** One record: own money in or out of the wallet (ADD, REMOVE), or wallet money for a person (GIVE, RETURN). */
export interface MoneyStep { type: 'ADD' | 'REMOVE' | 'GIVE' | 'RETURN'; memberId: string; amountPaise: number; note?: string }

const toOperation = ({ type, memberId, amountPaise, note = '' }: MoneyStep): Operation => type === 'ADD' || type === 'REMOVE'
  ? { kind: 'fund', id: crypto.randomUUID(), action: type, memberId, amountPaise, note }
  : { kind: 'cash', id: crypto.randomUUID(), action: type, memberId, amountPaise, note }

/** Saves records that belong together, in this order. Each one is saved on its own, so the result lists the ones that were refused. */
export function useMoneySteps() {
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ tripId, steps }: { tripId: string; steps: MoneyStep[] }) => {
      const results = await submitOperations(tripId, steps.map(toOperation))
      return steps.flatMap((step, index) => {
        const result = results[index]
        return result instanceof Error ? [{ step, message: result.message }] : []
      })
    },
  })
}
