import { CalendarDays, Gift, Heart, House, PartyPopper, Plane, type LucideIcon } from 'lucide-react'

export type EventKind = 'TRIP' | 'PARTY' | 'WEDDING' | 'GIFT' | 'HOME' | 'OTHER'

/** Matches the check in the database. */
export const EVENT_KINDS: { id: EventKind; label: string; icon: LucideIcon; example: string }[] = [
  { id: 'TRIP', label: 'Trip', icon: Plane, example: 'Goa with friends' },
  { id: 'PARTY', label: 'Party', icon: PartyPopper, example: 'New Year party' },
  { id: 'WEDDING', label: 'Wedding', icon: Heart, example: 'Asha and Rohan’s wedding' },
  { id: 'GIFT', label: 'Gift', icon: Gift, example: 'Wedding gift for Asha' },
  { id: 'HOME', label: 'Home', icon: House, example: 'Flat 4B' },
  { id: 'OTHER', label: 'Other', icon: CalendarDays, example: 'Team lunch' },
]

export const eventKind = (id: string | null | undefined) => EVENT_KINDS.find(kind => kind.id === id) || EVENT_KINDS[0]!
