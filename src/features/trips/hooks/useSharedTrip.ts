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
      const client = sharedClient(shareHeaders(shareToken, sharePin))
      // The function answers with nothing for a wrong link or PIN, and then the event itself is refused.
      const [{ data, error }, { data: overview, error: overviewError }] = await Promise.all([client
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
        .single(), client.rpc('shared_overview')])

      if (error) throw error
      if (!overviewError) return { ...data, overview, person_money: overview?.people || [] } as TripDetails
      // A database without the last update does not have it yet. The page then shows only the expenses and their totals.
      if (overviewError.code !== 'PGRST202') throw overviewError
      const { data: person_money, error: moneyError } = await client.rpc('shared_person_money')
      if (moneyError) throw moneyError
      return { ...data, person_money: person_money || [] } as TripDetails
    },
    enabled: !!shareToken
  })
}

/** Opens a standalone UPI payment link using trip_upi_settings.pay_token, independent of shared expenses access or PIN. */
export function useOpenPayLink(payCode: string) {
  return useQuery({
    queryKey: ['shared_pay_link', payCode],
    queryFn: async () => {
      const { data, error } = await sharedClient().rpc('open_shared_payment', { p_code: payCode })
      if (error) throw error
      return data as { name: string; upi: UpiSettings | null } | null
    },
    enabled: !!payCode
  })
}

/** Finds the token behind a legacy short payment address derived from share_token. */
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
