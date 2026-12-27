import { useMutation } from '@tanstack/react-query'
import type { Operation } from './operations'
import { submitOperation } from './outbox'

/** A mutation that works with or without internet. `build` turns the form values into a queued change. */
export function useQueuedMutation<Variables extends { tripId: string }>(build: (variables: Variables) => Operation) {
  return useMutation({
    networkMode: 'always',
    mutationFn: async (variables: Variables) => {
      const operation = build(variables)
      const result = await submitOperation(variables.tripId, operation)
      return { id: operation.id, result }
    },
  })
}
