import { useMemo } from 'react'
import { queryOptions, useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import type { Expense, Trip, TripDetails } from '@/types/trip'
import { supabase } from '@/lib/supabase'
import { creationOf, localTrip } from '@/lib/offline/operations'
import { forgetDrafts } from '@/lib/draft-storage'
import { discardForTrip, discardUnsentTrip, submitOperation, useOutbox } from '@/lib/offline/outbox'
import { requireSession } from '@/lib/offline/session'

type Holder = { member_id: string }
type SavedExpense = Expense & { expense_cash?: Holder | Holder[] | null }

/** Whose held money paid is stored apart from the expense, so the shared link cannot read it. Here it joins the expense again. */
export function withCashHolders(trip: Omit<TripDetails, 'expenses'> & { expenses: SavedExpense[] }): TripDetails {
  return { ...trip, expenses: trip.expenses.map(({ expense_cash, ...expense }) => ({ ...expense, cash_member_id: [expense_cash].flat()[0]?.member_id ?? null })) }
}

export const tripQuery = (tripId: string) => queryOptions({
  queryKey: ['trips', tripId],
  queryFn: async (): Promise<TripDetails | null> => {
    await requireSession()
    const { data, error } = await supabase
      .from('trips')
      .select(`
        *,
        trip_admins (*),
        trip_members (*),
        trip_member_groups (*),
        expense_categories (*),
        expenses (
          *,
          expense_splits (*),
          expense_payers (*),
          expense_cash (member_id)
        ),
        fund_transactions (*),
        cash_handovers (*)
      `)
      .eq('id', tripId)
      .maybeSingle()

    if (error) throw error
    // Deleted, or access was removed: replace the saved copy too.
    return data && withCashHolders(data)
  },
  enabled: !!tripId
})

/** The trip as this person last saw or changed it, including changes still waiting to sync. */
export function useTrip(tripId: string) {
  const entries = useOutbox()
  // The server does not know an event that is still waiting here, so there is nothing to ask for.
  const unsent = !!creationOf(entries, tripId)
  const query = useQuery({ ...tripQuery(tripId), enabled: !!tripId && !unsent })
  const data = useMemo(() => localTrip(query.data, entries, tripId), [query.data, entries, tripId])
  return { data, isLoading: !data && query.isLoading, error: data ? null : query.error, refetch: query.refetch }
}

const SHARING_FIELDS = ['share_enabled', 'share_token', 'share_pin']

export function useUpdateTrip() {
  const queryClient = useQueryClient()

  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ tripId, updates }: { tripId: string, updates: Partial<Trip> }) => {
      if (!Object.keys(updates).some(field => SHARING_FIELDS.includes(field))) {
        await submitOperation(tripId, { kind: 'trip.update', id: tripId, changes: updates })
        return
      }
      // People may already be using the link, so sharing never changes later than expected.
      if (!navigator.onLine) throw new Error('Connect to the internet to change sharing.')
      const { error } = await supabase.from('trips').update(updates).eq('id', tripId).select().single()
      if (error) throw error
      queryClient.setQueryData<TripDetails | null>(['trips', tripId], trip => trip && { ...trip, ...updates })
      void queryClient.invalidateQueries({ queryKey: ['trips'], exact: true })
      void queryClient.invalidateQueries({ queryKey: ['trips', tripId] })
      void queryClient.invalidateQueries({ queryKey: ['audit_logs', tripId] })
    },
  })
}

export function useDeleteTrip() {
  const queryClient = useQueryClient()

  return useMutation({
    networkMode: 'always',
    mutationFn: async (tripId: string) => {
      if (await discardUnsentTrip(tripId)) return true
      if (!navigator.onLine) throw new Error('Connect to the internet to delete an event.')
      const { error } = await supabase
        .from('trips')
        .delete()
        .eq('id', tripId)

      if (error) throw error
      return true
    },
    onSuccess: (_, tripId) => {
      void discardForTrip(tripId)
      void forgetDrafts(tripId)
      if (localStorage.getItem('lastSelectedTrip') === tripId) localStorage.removeItem('lastSelectedTrip')
      queryClient.setQueryData<Trip[]>(['trips'], trips => trips?.filter(trip => trip.id !== tripId))
      queryClient.setQueryData(['trips', tripId], null)
      queryClient.invalidateQueries({ queryKey: ['trips'], exact: true })
    }
  })
}
