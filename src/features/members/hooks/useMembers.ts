import { useMemo } from 'react'
import { useTrip } from '@/features/trips/hooks/useTrip'
import { useQueuedMutation } from '@/lib/offline/useQueuedMutation'

/** Members come from the trip itself, so waiting changes show here as well. */
export function useMembers(tripId: string) {
  const { data: trip, isLoading } = useTrip(tripId)
  const data = useMemo(() => trip && [...trip.trip_members].sort((a, b) => a.created_at.localeCompare(b.created_at)), [trip])
  return { data, isLoading }
}

export function useAddMember() {
  return useQueuedMutation(({ name, note, sponsorLabel }: { tripId: string, name: string, note?: string, sponsorLabel?: string }) => ({ kind: 'member.create', id: crypto.randomUUID(), name, note, sponsorLabel }))
}

export function useUpdateMember() {
  return useQueuedMutation(({ memberId, name, note, status, sponsorLabel }: { tripId: string, memberId: string, name: string, note?: string, status?: 'ACTIVE' | 'INACTIVE', /** Null makes a sponsor a normal member. */ sponsorLabel?: string | null }) => ({
    kind: 'member.update', id: memberId, changes: { name, note, status, sponsor_label: sponsorLabel },
  }))
}

export function useDeleteMember() {
  return useQueuedMutation(({ memberId }: { memberId: string, tripId: string }) => ({ kind: 'member.delete', id: memberId }))
}
