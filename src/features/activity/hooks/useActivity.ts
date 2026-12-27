import { infiniteQueryOptions, useInfiniteQuery } from '@tanstack/react-query'
import type { ActivityLog } from '@/lib/activity'
import { requireSession } from '@/lib/offline/session'
import { supabase } from '@/lib/supabase'

const PAGE_SIZE = 200

export const activityQuery = (tripId: string, expenseId?: string) => infiniteQueryOptions({
  queryKey: ['audit_logs', tripId, expenseId ?? null],
  initialPageParam: null as { created_at: string; id: string } | null,
  queryFn: async ({ pageParam }) => {
    await requireSession()
    const { data, error } = await supabase.rpc('get_trip_audit_logs', {
      p_trip_id: tripId, p_entity_id: expenseId ?? null, p_before: pageParam?.created_at ?? null, p_before_id: pageParam?.id ?? null, p_limit: PAGE_SIZE,
    })
    if (error) throw error
    return data as ActivityLog[]
  },
  getNextPageParam: page => {
    const last = page.at(-1)
    return page.length === PAGE_SIZE && last ? { created_at: last.created_at, id: last.id } : undefined
  },
  enabled: !!tripId,
})

export const useActivity = (tripId: string, expenseId?: string) => {
  const all = useInfiniteQuery({ ...activityQuery(tripId), enabled: !!tripId && !expenseId })
  const one = useInfiniteQuery({ ...activityQuery(tripId, expenseId), enabled: !!tripId && !!expenseId })
  return expenseId ? one : all
}
