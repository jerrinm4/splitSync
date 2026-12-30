import { submitWithUndo } from '@/lib/offline/outbox'
import { useMemo } from 'react'
import { useTrip } from '@/features/trips/hooks/useTrip'
import { useQueuedMutation } from '@/lib/offline/useQueuedMutation'

/** Categories come from the trip itself, so waiting changes show here as well. */
export function useCategories(tripId: string) {
  const { data: trip, isLoading } = useTrip(tripId)
  const data = useMemo(() => trip && [...trip.expense_categories].sort((a, b) => a.created_at.localeCompare(b.created_at)), [trip])
  return { data, isLoading }
}

export function useAddCategory() {
  return useQueuedMutation(({ name, color, estimatedAmountPaise }: { tripId: string; name: string; color: string; estimatedAmountPaise?: number }) => ({
    kind: 'category.create', id: crypto.randomUUID(), name, color, estimatedAmountPaise: estimatedAmountPaise || 0,
  }))
}

export function useUpdateCategory() {
  return useQueuedMutation(({ categoryId, name, color, estimatedAmountPaise }: { categoryId: string; tripId: string; name: string; color: string; estimatedAmountPaise?: number }) => ({
    kind: 'category.update', id: categoryId, changes: { name, color, estimated_amount_paise: estimatedAmountPaise || 0 },
  }))
}

export const deleteCategory = (tripId: string, categoryId: string) => submitWithUndo(tripId, [{ kind: 'category.delete', id: categoryId }])
