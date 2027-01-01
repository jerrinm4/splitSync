import { groupsWithAmount } from './expected'
import { formatUpiAmount, UPI_NOTE_LENGTH, upiAmountError, type UpiAmount } from './upi'
import type { TripDetails, UpiSettings } from '@/types/trip'

/** One amount people can be asked for, with its own QR code and link. */
export interface UpiChoice { id: string; label: string; amountPaise: UpiAmount; note: string }

/** The group goes into the note, so the payment says what it is for, and two pictures in one chat are easy to tell apart. */
function noteWith(note: string, group: string): string {
  const own = note.trim().slice(0, Math.max(UPI_NOTE_LENGTH - group.length - 3, 0)).trim()
  return own ? `${own} - ${group}` : group.slice(0, UPI_NOTE_LENGTH)
}

/** The amount from the UPI settings, unless a group or everyone has the same one, then each group with an amount of its own, then the rest. The last one has no amount: people type it themselves. */
export function upiChoices(trip: Pick<TripDetails, 'trip_member_groups' | 'per_head_paise'>, settings: Pick<UpiSettings, 'amount_paise' | 'note'>): UpiChoice[] {
  const groups = groupsWithAmount(trip.trip_member_groups)
  const own = groups.map(({ id, name, amount_paise }) => ({ id, label: name, amountPaise: amount_paise || 0, note: noteWith(settings.note, name) }))
  if (trip.per_head_paise) own.push({ id: 'everyone', label: groups.length ? 'Everyone else' : 'Everyone', amountPaise: trip.per_head_paise, note: settings.note })
  // An amount that UPI does not allow has no QR code.
  const possible = own.filter(({ amountPaise }) => !upiAmountError(amountPaise))
  return [
    ...(possible.some(({ amountPaise }) => amountPaise === settings.amount_paise) ? [] : [{ id: 'saved', label: formatUpiAmount(settings.amount_paise), amountPaise: settings.amount_paise, note: settings.note }]),
    ...possible, { id: 'none', label: 'No amount', amountPaise: null, note: settings.note },
  ]
}
