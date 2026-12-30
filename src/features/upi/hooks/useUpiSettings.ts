import { useMemo } from 'react'
import { queryOptions, useQuery } from '@tanstack/react-query'
import type { UpiSettings } from '@/types/trip'
import { activeEntries, creationOf } from '@/lib/offline/operations'
import { useOutbox } from '@/lib/offline/outbox'
import { requireSession } from '@/lib/offline/session'
import { useQueuedMutation } from '@/lib/offline/useQueuedMutation'
import { supabase } from '@/lib/supabase'

export const upiQuery = (tripId: string) => queryOptions({
  queryKey: ['trip-upi', tripId],
  queryFn: async (): Promise<UpiSettings | null> => {
    await requireSession()
    const { data, error } = await supabase.from('trip_upi_settings').select('*').eq('trip_id', tripId).maybeSingle()
    if (error) throw error
    return data as UpiSettings | null
  },
  enabled: !!tripId,
})

export function useUpiSettings(tripId: string) {
  const query = useQuery(upiQuery(tripId))
  const entries = useOutbox()
  const data = useMemo(() => activeEntries(entries).reduce<UpiSettings | null | undefined>((settings, entry) =>
    entry.tripId === tripId && entry.operation.kind === 'upi.save'
      ? { ...entry.operation.values, trip_id: tripId, pay_token: entry.operation.values.pay_token ?? settings?.pay_token }
      // Nothing can be set up on the server for an event it does not have yet.
      : settings, query.data === undefined && creationOf(entries, tripId) ? null : query.data), [query.data, entries, tripId])
  const server = query.data
  // Changes only when the server's values do, so a refused save never wipes what was typed.
  const serverVersion = server ? JSON.stringify([server.enabled, server.upi_id, server.payee_name, server.amount_paise, server.note, server.allow_amount_edit, server.show_qr, server.show_link, server.pay_token]) : 'none'
  return { data, serverVersion, isLoading: query.isLoading, error: data === undefined ? query.error : null, refetch: query.refetch }
}

export function useSaveUpiSettings() {
  return useQueuedMutation(({ tripId, values }: { tripId: string; values: Omit<UpiSettings, 'trip_id'> }) => ({ kind: 'upi.save', id: `upi-${tripId}`, values }))
}
