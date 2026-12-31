import { activeExpenses, buyersOf, holderOf, isEstimated, totalOf } from './expense-list'
import type { TripDetails } from '@/types/trip'

/**
 * One wallet per person: everything between them and the event, in one place.
 * What they pay for uses the money they were given first, whichever came first. Only what is above that is their own money.
 */
export interface PersonWallet {
  /** Put in the shared wallet. */
  added: number
  /** Taken out of the shared wallet again. Only older versions of the app recorded this apart from money that is given. */
  takenOut: number
  given: number
  returned: number
  /** Every expense they paid for, with whatever money. */
  bought: number
  /** Given money that is not spent. */
  inHand: number
  /** What they paid for with their own money. */
  own: number
  /** Their own money in the event, however it came in. */
  putIn: number
  share: number
  /** Put in, without their share. Money in hand is not part of it. */
  balance: number
}

type Event = Pick<TripDetails, 'trip_members' | 'expenses' | 'fund_transactions' | 'cash_handovers' | 'person_money'>

export const NO_MONEY: PersonWallet = { added: 0, takenOut: 0, given: 0, returned: 0, bought: 0, inHand: 0, own: 0, putIn: 0, share: 0, balance: 0 }

/** The one place where balances are worked out. Every page, file and message uses it. Keep it the same as shared_person_money() in the database. */
export function personWallets(event: Event): Record<string, PersonWallet> {
  const wallets: Record<string, PersonWallet> = Object.fromEntries(event.trip_members.map(({ id }) => [id, { ...NO_MONEY }]))
  const add = (memberId: string, key: 'added' | 'takenOut' | 'given' | 'returned' | 'bought' | 'share', amount: number) => {
    const wallet = wallets[memberId]
    if (wallet) wallet[key] += amount
  }
  for (const fund of event.fund_transactions) if (fund.status !== 'VOIDED') add(fund.member_id, fund.transaction_type === 'ADD' ? 'added' : 'takenOut', fund.amount_paise)
  for (const handover of event.cash_handovers || []) add(handover.member_id, handover.type === 'GIVE' ? 'given' : 'returned', handover.amount_paise)
  for (const expense of activeExpenses(event.expenses)) {
    // Estimates do not use money yet.
    if (isEstimated(expense)) continue
    for (const payer of buyersOf(expense)) add(payer.member_id, 'bought', payer.amount_paise)
    for (const share of expense.expense_splits || []) add(share.member_id, 'share', share.amount_paise)
  }
  // The shared page may not see who was given money, only what that means for a balance.
  const known = new Map((event.person_money || []).map(item => [item.member_id, item]))
  for (const [id, wallet] of Object.entries(wallets)) {
    const given = wallet.given - wallet.returned
    wallet.own = known.get(id)?.own_paid_paise ?? Math.max(wallet.bought - given, 0)
    wallet.inHand = known.get(id)?.kept_paise ?? Math.max(given - wallet.bought, 0)
    wallet.putIn = wallet.own + wallet.added - wallet.takenOut
    wallet.balance = wallet.putIn - wallet.share
  }
  return wallets
}

/** What is really in the shared wallet, without what people have in hand. Keep it the same as wallet_in_hand() in the database. */
export function inWallet(event: Omit<Event, 'trip_members'>): number {
  const added = event.fund_transactions.reduce((sum, fund) => fund.status === 'VOIDED' ? sum : sum + (fund.transaction_type === 'ADD' ? fund.amount_paise : -fund.amount_paise), 0)
  const given = (event.cash_handovers || []).reduce((sum, handover) => sum + (handover.type === 'GIVE' ? handover.amount_paise : -handover.amount_paise), 0)
  const spent = totalOf(activeExpenses(event.expenses).filter(expense => !isEstimated(expense) && !buyersOf(expense).length))
  return added - given - spent
}

/** All money of the event that is not used yet, wherever it is. For the shared page, which may not see how much of it people have in hand. */
export const moneyLeft = (wallets: Record<string, PersonWallet>) => Object.values(wallets).reduce((sum, wallet) => sum + wallet.balance - wallet.inHand, 0)

/** The most that can be taken back from someone. Keep it the same as cash_left() in the database. */
export const returnable = (event: Pick<Event, 'expenses' | 'cash_handovers'>, memberId: string) =>
  (event.cash_handovers || []).reduce((sum, handover) => handover.member_id !== memberId ? sum : sum + (handover.type === 'GIVE' ? handover.amount_paise : -handover.amount_paise), 0)
  - totalOf(activeExpenses(event.expenses).filter(expense => !isEstimated(expense) && holderOf(expense) === memberId))
