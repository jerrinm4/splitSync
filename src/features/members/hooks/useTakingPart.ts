import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { LeavingSteps } from '@/features/members/taking-part'
import type { Operation } from '@/lib/offline/operations'
import { submitOperations } from '@/lib/offline/outbox'

const refusals = (results: ('sent' | 'waiting' | Error)[]) => results.filter(result => result instanceof Error)
/** The newest event is waited for this long after a refusal. Without internet it does not come at all. */
const RELOAD_MS = 5000
const count = (amount: number) => amount === 1 ? '1 expense' : `${amount} expenses`

/**
 * Saves the changes of someone who stops or comes back, one part after the other. When the server refuses a part, the next ones are not sent,
 * and the error says what was saved. Nothing is half done for good: the window then starts again from how the event is now.
 */
export function useTakingPart() {
  const queryClient = useQueryClient()
  return useMutation({
    networkMode: 'always',
    // Someone else may have changed it. Trying again with the old version would be refused once more.
    onError: (_, { tripId }) => Promise.race([queryClient.refetchQueries({ queryKey: ['trips', tripId], exact: true }), new Promise<void>(resolve => { setTimeout(resolve, RELOAD_MS) })]),
    mutationFn: async ({ tripId, name, leaving, steps: { expenses, person, money } }: { tripId: string; name: string; leaving: boolean; steps: LeavingSteps }) => {
      const change = async (operations: Operation[], what: (refused: number) => string) => {
        if (!operations.length) return
        const refused = refusals(await submitOperations(tripId, operations, true))
        if (refused.length) throw new Error(`${what(refused.length)} ${refused[0]!.message}`)
      }
      const split = () => change(expenses, refused => `${refused} of ${count(expenses.length)} could not be split again${leaving ? `, so ${name} still takes part` : ''}.`)
      // Nobody may be a sponsor while they still have a share, so the order depends on the direction.
      if (leaving) await split()
      await change([person], () => expenses.length && leaving ? `${count(expenses.length)} changed, but ${name} still shows as taking part.` : '')
      if (!leaving) await split()
      if (money) await change([money], () => `${name} is a sponsor now, but no money was given back.`)
    },
  })
}
