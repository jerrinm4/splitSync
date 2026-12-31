import { peopleOf } from './sponsors'
import type { TripDetails } from '@/types/trip'

/** "maya  p" and "Maya P" are the same person here. */
export const sameName = (name: string) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase()

/** Names from other events, newest event first and each name once, without the people already here. A sponsor of one event is not suggested for another. */
export function pastPeople(events: (Pick<TripDetails, 'trip_members'> | null | undefined)[], current: string[] = []): string[] {
  const seen = new Set(current.map(sameName))
  const names: string[] = []
  for (const event of events) {
    for (const member of event ? peopleOf(event) : []) {
      const key = sameName(member.name)
      if (!key || member.status === 'INACTIVE' || seen.has(key)) continue
      seen.add(key)
      names.push(member.name.trim())
    }
  }
  return names
}
