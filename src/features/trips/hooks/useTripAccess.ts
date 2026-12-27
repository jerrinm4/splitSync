import { useMemo } from 'react'
import { lastUserId } from '@/lib/offline/session'
import { tripAccess } from '@/lib/permissions'
import type { TripDetails } from '@/types/trip'

/** What the signed-in person may change in this event. */
export function useTripAccess(trip: TripDetails | null | undefined) {
  return useMemo(() => tripAccess(trip, lastUserId()), [trip])
}
