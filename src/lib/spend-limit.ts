import { moneyBoard, type Tile } from './expected'
import { activeExpenses, isEstimated, totalOf } from './expense-list'
import { isSponsor, sponsorGave } from './sponsors'
import type { TripDetails } from '@/types/trip'

export interface SpendLimit {
  /** The amounts per head of everyone who has one, whether they paid it already or not. */
  perHead: Tile
  /** People who have no amount per head. They are not in the limit. */
  without: number
  sponsors: number
  limit: number
  spent: number
  /** Below zero when more was spent than the limit. */
  left: number
  /** All money that is really there: in the wallet, and what people have of it. */
  moneyNow: number
  /** What people paid above their amount. It goes back to them, so it is not for spending. */
  extra: Tile
  /** The real money without that. Below zero when some of it is already spent. */
  canSpend: number
  toCollect: Tile
}

/** How much the event may cost: what people are asked to pay, plus what sponsors gave. Nothing for events without an amount per head. */
export function spendLimit(trip: TripDetails): SpendLimit | undefined {
  const { expected, positions, wallets, inWallet, toCollect } = moneyBoard(trip, 'PER_HEAD')
  const amounts = Object.values(expected)
  if (!amounts.length) return undefined
  const people = trip.trip_members.filter(member => !isSponsor(member))
  const sum = (list: typeof people, amountOf: (id: string) => number) => list.reduce((total, { id }) => total + amountOf(id), 0)
  const perHead = { people: amounts.length, amount: amounts.reduce((total, item) => total + item.expected, 0) }
  const given = trip.trip_members.filter(isSponsor)
  const sponsors = sum(given, id => sponsorGave(wallets[id]!))
  const spent = totalOf(activeExpenses(trip.expenses).filter(expense => !isEstimated(expense)))
  const limit = perHead.amount + sponsors
  const moneyNow = inWallet + sum(people, id => wallets[id]!.inHand) + sum(given, id => positions[id]!.toReturn)
  const paidExtra = people.filter(({ id }) => positions[id]!.settle.back > 0)
  const extra = { people: paidExtra.length, amount: sum(paidExtra, id => positions[id]!.settle.back) }
  return {
    perHead, sponsors, limit, spent, left: limit - spent, moneyNow, extra, canSpend: moneyNow - extra.amount, toCollect,
    without: people.filter(({ id, status }) => status !== 'INACTIVE' && !expected[id]).length,
  }
}
