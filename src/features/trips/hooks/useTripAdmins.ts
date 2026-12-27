import { queryOptions, useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { requireSession } from '@/lib/offline/session'
import { supabase } from '@/lib/supabase'

export interface TripAdmin {
  user_id: string
  email: string
  created_at: string
}

export interface TripOwner {
  owner_id: string
  email: string
}

export const tripAdminsQuery = (tripId: string) => queryOptions({
    queryKey: ['trip-admins', tripId],
    queryFn: async () => {
      await requireSession()
      const { data, error } = await supabase
        .rpc('get_trip_admins', { p_trip_id: tripId })

      if (error) throw error
      return data as TripAdmin[]
    },
    enabled: !!tripId
})
export const useTripAdmins = (tripId: string) => useQuery(tripAdminsQuery(tripId))

export const tripOwnerQuery = (tripId: string) => queryOptions({
    queryKey: ['trip-owner', tripId],
    queryFn: async () => {
      await requireSession()
      const { data, error } = await supabase
        .rpc('get_trip_owner', { p_trip_id: tripId })

      if (error) throw error
      return (data?.[0] ?? null) as TripOwner | null
    },
    enabled: !!tripId
})
export const useTripOwner = (tripId: string) => useQuery(tripOwnerQuery(tripId))

export function useAddTripAdmin() {
  const queryClient = useQueryClient()
  
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ tripId, email }: { tripId: string, email: string }) => {
      if (!navigator.onLine) throw new Error('Connect to the internet to manage co-admins.')
      const { data, error } = await supabase
        .rpc('add_trip_admin_by_email', { p_trip_id: tripId, p_email: email })
        
      if (error) throw error
      return data
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['trip-admins', variables.tripId] })
      queryClient.invalidateQueries({ queryKey: ['trips'] })
    }
  })
}

export function useRemoveTripAdmin() {
  const queryClient = useQueryClient()
  
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ tripId, userId }: { tripId: string, userId: string }) => {
      if (!navigator.onLine) throw new Error('Connect to the internet to manage co-admins.')
      // Direct delete since RLS restricts to owner
      const { error } = await supabase
        .from('trip_admins')
        .delete()
        .eq('trip_id', tripId)
        .eq('user_id', userId)
        
      if (error) throw error
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['trip-admins', variables.tripId] })
      queryClient.invalidateQueries({ queryKey: ['trips'] })
    }
  })
}
