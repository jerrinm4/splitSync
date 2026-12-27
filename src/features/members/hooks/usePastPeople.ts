import { useCallback, useMemo } from 'react'
import { useQueries, type UseQueryResult } from '@tanstack/react-query'
import { tripQuery } from '@/features/trips/hooks/useTrip'
import { useTrips } from '@/features/trips/hooks/useTrips'
import { pastPeople } from '@/lib/people'
import type { TripDetails, TripMember } from '@/types/trip'

/** People from this person's other events. Uses the copies saved on the device, so it works offline too. */
export function usePastPeople(tripId: string, members: TripMember[] | undefined, enabled: boolean): string[] {
  const { data: trips } = useTrips()
  const queries = useMemo(() => (trips || []).filter(trip => trip.id !== tripId).map(trip => ({ ...tripQuery(trip.id), enabled, staleTime: 5 * 60_000 })), [trips, tripId, enabled])
  const combine = useCallback((results: UseQueryResult<TripDetails | null>[]) => pastPeople(results.map(result => result.data), members?.map(member => member.name)), [members])
  return useQueries({ queries, combine })
}
