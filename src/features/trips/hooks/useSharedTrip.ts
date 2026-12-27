import type { TripDetails, UpiSettings } from '@/types/trip'
import { useQuery } from '@tanstack/react-query'
import { createClient } from '@supabase/supabase-js'

/** A client that never uses the visitor's own login; the headers carry the link's token and PIN. */
const sharedClient = (headers: Record<string, string> = {}) => createClient(
  import.meta.env.VITE_SUPABASE_URL,
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_KEY),
  {
    auth: { storageKey: `shared-${crypto.randomUUID()}`, persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers },
  }
)
const shareHeaders = (shareToken: string, sharePin?: string) => ({ 'x-share-token': shareToken, ...(sharePin ? { 'x-share-pin': sharePin } : {}) })

export function useCheckTripPin(shareToken: string) {
  return useQuery({
    queryKey: ['shared_trip_pin_check', shareToken],
    queryFn: async () => {
      const { data, error } = await sharedClient().rpc('check_trip_pin_required', { p_share_token: shareToken })
      if (error) throw error
      return data as boolean
    },
    enabled: !!shareToken
  })
}

export function useSharedTrip(shareToken: string, sharePin?: string) {
  return useQuery({
    queryKey: ['shared_trip', shareToken, sharePin],
    queryFn: async () => {
      const { data, error } = await sharedClient(shareHeaders(shareToken, sharePin))
        .from('trips')
        .select(`
          *,
          trip_members (*),
          expense_categories (*),
          expenses (
            *,
            expense_splits (*),
            expense_payers (*)
          ),
          fund_transactions (*)
        `)
        .eq('share_token', shareToken)
        .single()

      if (error) throw error
      return data as TripDetails
    },
    enabled: !!shareToken
  })
}

/** Loaded on its own, so a problem here never hides the trip. */
export function useSharedUpi(tripId: string | undefined, shareToken: string, sharePin?: string) {
  return useQuery({
    queryKey: ['shared_trip_upi', tripId, shareToken, sharePin],
    queryFn: async () => {
      const { data, error } = await sharedClient(shareHeaders(shareToken, sharePin))
        .from('trip_upi_settings').select('*').eq('trip_id', tripId!).maybeSingle()
      if (error) throw error
      return data as UpiSettings | null
    },
    enabled: !!tripId
  })
}

/** Finds the token behind a short payment address, or null when no shared event has it. */
export function usePayToken(payCode: string) {
  return useQuery({
    queryKey: ['shared_pay_token', payCode],
    queryFn: async () => {
      const { data, error } = await sharedClient().rpc('open_pay_link', { p_code: payCode })
      if (error) throw error
      return data as string | null
    },
    enabled: !!payCode
  })
}

/** For the payment page, which needs the name and UPI details but none of the expenses. */
export function useSharedPayment(shareToken: string, sharePin?: string) {
  return useQuery({
    queryKey: ['shared_payment', shareToken, sharePin],
    queryFn: async () => {
      const client = sharedClient(shareHeaders(shareToken, sharePin))
      const { data: trip, error } = await client.from('trips').select('id, name').eq('share_token', shareToken).single()
      if (error) throw error
      const { data: upi, error: upiError } = await client.from('trip_upi_settings').select('*').eq('trip_id', trip.id).maybeSingle()
      if (upiError) throw upiError
      return { name: trip.name as string, upi: upi as UpiSettings | null }
    },
    enabled: !!shareToken
  })
}
