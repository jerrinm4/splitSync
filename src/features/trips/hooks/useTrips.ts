import { useEffect, useMemo } from 'react'
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Trip, TripDetails } from '@/types/trip'
import { activityQuery } from '@/features/activity/hooks/useActivity'
import { tripAdminsQuery, tripOwnerQuery } from '@/features/trips/hooks/useTripAdmins'
import { tripQuery } from '@/features/trips/hooks/useTrip'
import { upiQuery } from '@/features/upi/hooks/useUpiSettings'
import { useOnline } from '@/hooks/use-online'
import { supabase } from '@/lib/supabase'
import { SAVED_QUERIES } from '@/lib/offline/cache'
import type { EventKind } from '@/lib/event-kinds'
import { activeEntries, localTrip } from '@/lib/offline/operations'
import { submitOperations, useOutbox } from '@/lib/offline/outbox'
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
  const data = useMemo(() => {
    const saved = query.data?.map(trip => activeEntries(entries).reduce((result, { tripId, operation }) =>
      operation.kind === 'trip.update' && tripId === trip.id ? { ...result, ...operation.changes } : result, trip))
    // Newest first, like the server's list.
    const unsent = entries.filter(({ operation, tripId }) => operation.kind === 'trip.create' && !saved?.some(trip => trip.id === tripId))
      .map(({ tripId }): Trip => localTrip(undefined, entries, tripId)!).reverse()
    return unsent.length ? [...unsent, ...(saved || [])] : saved
  }, [query.data, entries])
  return { data, isLoading: !data && query.isLoading, error: data ? null : query.error, refetch: query.refetch }
}

const DETAILS_FRESH_MS = 5 * 60_000
const EXTRAS_FRESH_MS = 60 * 60_000

/** Saves every trip on this device while online, so trips that were never opened work offline too. */
export function useSaveTripsForOffline(trips: Trip[] | undefined) {
  const queryClient = useQueryClient()
  const online = useOnline()
  // Events the server does not have yet are kept, but there is nothing to get for them.
  const ids = trips?.map(trip => trip.pending ? `~${trip.id}` : trip.id).join(',')

  useEffect(() => {
    if (!online || ids === undefined) return
    const listed = ids ? ids.split(',') : []
    const current = listed.map(id => id.replace('~', ''))
    let active = true
    // Start after the open page has loaded, and fetch one at a time to stay out of its way.
    const timer = setTimeout(async () => {
      // Trips that were deleted, or that this person can no longer open, should not stay on the device.
      queryClient.removeQueries({
        type: 'inactive',
        predicate: ({ queryKey: [name, tripId] }) => SAVED_QUERIES.has(String(name)) && typeof tripId === 'string' && !current.includes(tripId),
      })
      for (const id of listed.filter(id => !id.startsWith('~'))) {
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

/** Saved copies of every event on this device, for lists that show more than the server's short list has. */
export function useSavedTrips(trips: Trip[] | undefined) {
  const entries = useOutbox()
  const saved = useQueries({
    queries: (trips || []).map(trip => ({ ...tripQuery(trip.id), enabled: false })),
  })
  return new Map<string, TripDetails>((trips || []).flatMap((trip, index) => {
    const details = localTrip(saved[index]?.data, entries, trip.id)
    return details ? [[trip.id, details]] : []
  }))
}

interface NewEvent { name: string; kind: EventKind; note?: string; currency: string; perHeadPaise: number | null; groups: { name: string; amountPaise: number | null }[] }

/** Makes the event on this device, with or without internet, and sends it in the background. */
export function useCreateTrip() {
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ name, kind, note, currency, perHeadPaise, groups }: NewEvent) => {
      const id = crypto.randomUUID()
      await submitOperations(id, [
        { kind: 'trip.create', id, name, eventKind: kind, note, currency, perHeadPaise },
        ...groups.map(group => ({ kind: 'group.create' as const, id: crypto.randomUUID(), name: group.name, memberIds: [], amountPaise: group.amountPaise })),
      ])
      return { id }
    },
  })
}
