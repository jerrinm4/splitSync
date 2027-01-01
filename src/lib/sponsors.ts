import type { PersonWallet } from './cash'
import type { TripDetails, TripMember } from '@/types/trip'

/** What a sponsor is called when nothing else is chosen. */
export const SPONSOR = 'Sponsor'
export const SPONSOR_LABEL_LENGTH = 30

type Members = Pick<TripDetails, 'trip_members'>

/** Someone who gives money to the event wallet and is in no expense: they pay for nothing and have no share. */
export const isSponsor = (member: Pick<TripMember, 'sponsor_label'> | undefined) => !!member?.sponsor_label

/** Everyone who can be in an expense. Use this wherever people are counted or chosen, and `trip_members` only to find a name. */
export const peopleOf = <T extends Members>(event: T) => event.trip_members.filter(member => !isSponsor(member))
export const sponsorsOf = <T extends Members>(event: T) => event.trip_members.filter(isSponsor)

/** What a sponsor gave in total. Wallet money they were given is their own money back, because they buy nothing. */
export const sponsorGave = ({ putIn, inHand }: Pick<PersonWallet, 'putIn' | 'inHand'>) => putIn - inHand

/** What these costs are for one person on average. Sponsors pay their part first. */
export function averageShare(event: Members, wallets: Record<string, PersonWallet>, costs: number) {
  const sponsors = sponsorsOf(event).reduce((sum, { id }) => sum + Math.max(sponsorGave(wallets[id]!), 0), 0)
  return Math.round(Math.max(costs - sponsors, 0) / Math.max(peopleOf(event).length, 1))
}
