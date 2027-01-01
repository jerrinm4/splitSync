import { activeExpenses, buyersOf, isEstimated, totalOf } from './expense-list'
import { isSponsor, sponsorGave } from './sponsors'
import type { TripDetails } from '@/types/trip'

/**
 * Everything between one person and the event. Two kinds of money stay apart:
 * their own money, which they put in the wallet or paid for expenses with, and wallet money they were given to spend for the event.
 * Each expense says which of the two paid for it.
 */
export interface PersonWallet {
  /** Put in the shared wallet. */
  added: number
  /** Their own money, given back to them from the shared wallet. */
  takenOut: number
  given: number
  returned: number
  /** Expenses that were paid with given money. */
  spent: number
  /** Given money that is left. */
  inHand: number
  /** Spent above what they were given. They paid that themselves, so it is part of `own`. */
  over: number
  /** Expenses that were paid from their own pocket. */
  own: number
  /** Their own money in the event, however it came in. */
  putIn: number
  /** Their part of every expense they are in. */
  costs: number
  /** How much of that is paid with sponsor money. */
  sponsored: number
  /** What is left of the costs for them to pay. */
  share: number
  /** Put in, without their share. Money in hand is not part of it. */
  balance: number
}

type Event = Pick<TripDetails, 'trip_members' | 'expenses' | 'fund_transactions' | 'cash_handovers' | 'person_money'>

export const NO_MONEY: PersonWallet = { added: 0, takenOut: 0, given: 0, returned: 0, spent: 0, inHand: 0, over: 0, own: 0, putIn: 0, costs: 0, sponsored: 0, share: 0, balance: 0 }

/** The one place where balances are worked out. Every page, file and message uses it. Keep it the same as shared_overview() and cash_left() in the database. */
export function personWallets(event: Event): Record<string, PersonWallet> {
  const wallets: Record<string, PersonWallet> = Object.fromEntries(event.trip_members.map(({ id }) => [id, { ...NO_MONEY }]))
  const add = (memberId: string, key: 'added' | 'takenOut' | 'given' | 'returned' | 'spent' | 'own' | 'costs', amount: number) => {
    const wallet = wallets[memberId]
    if (wallet) wallet[key] += amount
  }
  for (const fund of event.fund_transactions) if (fund.status !== 'VOIDED') add(fund.member_id, fund.transaction_type === 'ADD' ? 'added' : 'takenOut', fund.amount_paise)
  for (const handover of event.cash_handovers || []) add(handover.member_id, handover.type === 'GIVE' ? 'given' : 'returned', handover.amount_paise)
  for (const expense of activeExpenses(event.expenses)) {
    // Estimates do not use money yet.
    if (isEstimated(expense)) continue
    for (const { member_id, given, own } of buyersOf(expense)) { add(member_id, 'spent', given); add(member_id, 'own', own) }
    for (const share of expense.expense_splits || []) add(share.member_id, 'costs', share.amount_paise)
  }
  // The shared page may not see who was given money or how expenses are split, only what that means for a balance.
  const known = new Map((event.person_money || []).map(item => [item.member_id, item]))
  for (const [id, wallet] of Object.entries(wallets)) {
    const left = wallet.given - wallet.returned - wallet.spent
    wallet.over = Math.max(-left, 0)
    wallet.own = known.get(id)?.own_paid_paise ?? wallet.own + wallet.over
    wallet.inHand = known.get(id)?.kept_paise ?? Math.max(left, 0)
    wallet.putIn = wallet.own + wallet.added - wallet.takenOut
    wallet.costs = known.get(id)?.costs_paise ?? wallet.costs
  }
  spreadSponsorMoney(event.trip_members, wallets)
  for (const wallet of Object.values(wallets)) {
    wallet.share = wallet.costs - wallet.sponsored
    wallet.balance = wallet.putIn - wallet.share
  }
  return wallets
}

/** Sponsor money pays the same part of everyone's costs, and never more than their costs. It goes from the smallest costs up, so what one person cannot use goes to the others. Keep it the same as sponsored_parts() in the database. */
function spreadSponsorMoney(members: Event['trip_members'], wallets: Record<string, PersonWallet>) {
  let money = members.filter(isSponsor).reduce((sum, { id }) => sum + Math.max(sponsorGave(wallets[id]!), 0), 0)
  const people = members.filter(member => !isSponsor(member) && wallets[member.id]!.costs > 0).map(({ id }) => ({ id, wallet: wallets[id]! }))
    .sort((a, b) => a.wallet.costs - b.wallet.costs || (a.id < b.id ? -1 : 1))
  people.forEach(({ wallet }, index) => {
    wallet.sponsored = Math.min(wallet.costs, Math.floor(money / (people.length - index)))
    money -= wallet.sponsored
  })
}

/** What is really in the shared wallet, without what people have in hand. Keep it the same as wallet_in_hand() in the database. */
export function inWallet(event: Omit<Event, 'trip_members'>): number {
  const added = event.fund_transactions.reduce((sum, fund) => fund.status === 'VOIDED' ? sum : sum + (fund.transaction_type === 'ADD' ? fund.amount_paise : -fund.amount_paise), 0)
  const given = (event.cash_handovers || []).reduce((sum, handover) => sum + (handover.type === 'GIVE' ? handover.amount_paise : -handover.amount_paise), 0)
  const spent = totalOf(activeExpenses(event.expenses).filter(expense => !isEstimated(expense) && !buyersOf(expense).length))
  return added - given - spent
}

/** All money of the event that is not used yet, wherever it is. For the shared page, which may not see how much of it people have in hand. */
export const moneyLeft = (event: Event) => Object.values(personWallets(event)).reduce((sum, wallet) => sum + wallet.putIn - wallet.inHand, 0) - totalOf(activeExpenses(event.expenses).filter(expense => !isEstimated(expense)))
