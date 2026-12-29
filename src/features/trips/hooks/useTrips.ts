import { useEffect, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import type { Trip } from '@/types/trip'
import { activityQuery } from '@/features/activity/hooks/useActivity'
import { tripAdminsQuery, tripOwnerQuery } from '@/features/trips/hooks/useTripAdmins'
import { tripQuery } from '@/features/trips/hooks/useTrip'
import { upiQuery } from '@/features/upi/hooks/useUpiSettings'
import { useOnline } from '@/hooks/use-online'
import { supabase } from '@/lib/supabase'
import { SAVED_QUERIES } from '@/lib/offline/cache'
import type { EventKind } from '@/lib/event-kinds'
import { activeEntries } from '@/lib/offline/operations'
import { submitOperation, useOutbox } from '@/lib/offline/outbox'
import { requireSession } from '@/lib/offline/session'

export function useTrips() {
  const query = useQuery({
    queryKey: ['trips'],
    queryFn: async () => {
      await requireSession()
      const { data, error } = await supabase
        .from('trips')
        .select('*')
        .order('created_at', { ascending: false })

      if (error) throw error
      return data as Trip[]
    }
  })
  const entries = useOutbox()
  const data = useMemo(() => query.data?.map(trip => activeEntries(entries).reduce((result, { tripId, operation }) =>
    operation.kind === 'trip.update' && tripId === trip.id ? { ...result, ...operation.changes } : result, trip)), [query.data, entries])
  return { data, isLoading: query.isLoading, error: data ? null : query.error, refetch: query.refetch }
}

const DETAILS_FRESH_MS = 5 * 60_000
const EXTRAS_FRESH_MS = 60 * 60_000

/** Saves every trip on this device while online, so trips that were never opened work offline too. */
export function useSaveTripsForOffline(trips: Trip[] | undefined) {
  const queryClient = useQueryClient()
  const online = useOnline()
  const ids = trips?.map(trip => trip.id).join(',')

  useEffect(() => {
    if (!online || ids === undefined) return
    const current = ids ? ids.split(',') : []
    let active = true
    // Start after the open page has loaded, and fetch one at a time to stay out of its way.
    const timer = setTimeout(async () => {
      // Trips that were deleted, or that this person can no longer open, should not stay on the device.
      queryClient.removeQueries({
        type: 'inactive',
        predicate: ({ queryKey: [name, tripId] }) => SAVED_QUERIES.has(String(name)) && typeof tripId === 'string' && !current.includes(tripId),
      })
      for (const id of current) {
        if (!active) return
        await queryClient.prefetchQuery({ ...tripQuery(id), staleTime: DETAILS_FRESH_MS })
        if (!active) return
        await Promise.all([
          queryClient.prefetchQuery({ ...tripAdminsQuery(id), staleTime: EXTRAS_FRESH_MS }),
          queryClient.prefetchQuery({ ...tripOwnerQuery(id), staleTime: EXTRAS_FRESH_MS }),
          queryClient.prefetchQuery({ ...upiQuery(id), staleTime: EXTRAS_FRESH_MS }),
          queryClient.prefetchInfiniteQuery({ ...activityQuery(id), staleTime: EXTRAS_FRESH_MS }),
        ])
      }
    }, 2000)
    return () => { active = false; clearTimeout(timer) }
  }, [online, ids, queryClient])
}

export function useCreateTrip() {
  const queryClient = useQueryClient()

  return useMutation({
    networkMode: 'always',
    mutationFn: async (tripData: { name: string, kind: EventKind, note?: string, currency: string, perHeadPaise: number | null, groups: { name: string, amountPaise: number | null }[] }) => {
      if (!navigator.onLine) throw new Error('Connect to the internet to create an event.')
      const { data: user } = await supabase.auth.getUser()
      if (!user.user) throw new Error('Not authenticated')

      const { data, error } = await supabase
        .from('trips')
        .insert({
          name: tripData.name,
          kind: tripData.kind,
          note: tripData.note,
          currency: tripData.currency,
          per_head_paise: tripData.perHeadPaise,
          owner_id: user.user.id
        })
        .select()
        .single()

      if (error) throw error
      // The event exists now. Its groups wait on the device if the connection drops, so they are not lost.
      let groupsSaved = true
      try {
        for (const { name, amountPaise } of tripData.groups) {
          await submitOperation(data.id, { kind: 'group.create', id: crypto.randomUUID(), name, memberIds: [], amountPaise })
        }
      } catch { groupsSaved = false }
      return { id: data.id as string, groupsSaved }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['trips'] })
    }
  })
}
