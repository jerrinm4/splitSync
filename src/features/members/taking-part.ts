import { resplitOperation } from '@/features/expenses/hooks/useExpenses'
import { sharesWithout } from '@/lib/closing'
import { activeExpenses, buyersOf } from '@/lib/expense-list'
import { moneyBoard, type MoneyBoard } from '@/lib/expected'
import { applyOperation, type Operation } from '@/lib/offline/operations'
import type { TripAccess } from '@/lib/permissions'
import { isSponsor, SPONSOR } from '@/lib/sponsors'
import type { Expense, TripDetails, TripMember } from '@/types/trip'

/** What someone who stops still pays for. NONE: nothing, they did not come. UNTIL: everything up to a day. CHOSEN: all but the chosen expenses. */
export type TheirCosts = 'NONE' | 'UNTIL' | 'CHOSEN'
/** What happens with what they paid when they pay for nothing. SPONSOR: it stays and lowers the other shares. PART: only some of it stays. BACK: they get it back. */
export type TheirMoney = 'SPONSOR' | 'PART' | 'BACK'
export interface Leaving { costs: TheirCosts; /** For UNTIL: the last day they pay for. */ day: string; /** For CHOSEN: the expenses they are taken out of. */ out: string[]; money: TheirMoney; /** For PART: how much stays. */ keep: number }

/** What the menu of a person calls it. */
export const takingPartLabel = (member: TripMember) => member.status === 'INACTIVE' ? 'Takes part again' : isSponsor(member) ? 'Disable sponsor' : 'Not taking part'

const includes = (expense: Expense, memberId: string) => expense.expense_splits.some(share => share.member_id === memberId)

/** The expenses they can be taken out of here, and the ones somebody has to change by hand: split in another way, only for them, or not theirs to change. */
export function expensesOf({ expenses }: Pick<TripDetails, 'expenses'>, member: Pick<TripMember, 'id'>, access: Pick<TripAccess, 'canEditExpense'>) {
  const theirs = activeExpenses(expenses).filter(expense => includes(expense, member.id))
  const free = theirs.filter(expense => expense.split_method === 'EQUAL' && expense.expense_splits.length > 1 && access.canEditExpense(expense))
  return { free, byHand: theirs.filter(expense => !free.includes(expense)) }
}

export const takenOut = (free: Expense[], { costs, day, out }: Pick<Leaving, 'costs' | 'day' | 'out'>) =>
  free.filter(expense => costs === 'NONE' || (costs === 'UNTIL' ? expense.expense_date.slice(0, 10) > day : out.includes(expense.id)))

/** Why this person cannot become a sponsor, or nothing when they can. A sponsor only gives to the wallet: no share, nothing bought, no wallet money in hand. */
export function whyNotSponsor(trip: TripDetails, member: TripMember, { wallets }: MoneyBoard, byHand: Expense[]): string | undefined {
  if (byHand.length) return `${member.name} is still in ${byHand.length === 1 ? '1 expense' : `${byHand.length} expenses`}.`
  if (activeExpenses(trip.expenses).some(expense => buyersOf(expense).some(buyer => buyer.member_id === member.id))) return `${member.name} bought something for the event, and a sponsor only gives to the wallet.`
  return wallets[member.id]!.inHand > 0 ? `${member.name} has given money in hand. Take that back first.` : undefined
}

export interface LeavingSteps { expenses: Operation[]; person: Operation; money?: Operation }

/** Every change that takes someone out, in the order it has to be saved. */
export function leavingSteps(trip: TripDetails, member: TripMember, leaving: Leaving, free: Expense[]): LeavingSteps {
  const stays = leaving.costs === 'NONE' && leaving.money !== 'BACK'
  const back = moneyBoard(trip, 'ACTUAL').wallets[member.id]!.putIn - leaving.keep
  return {
    expenses: takenOut(free, leaving).map(expense => resplitOperation(expense, expense.expense_splits.map(share => share.member_id).filter(id => id !== member.id))),
    person: { kind: 'member.update', id: member.id, changes: { status: 'INACTIVE', ...(stays ? { sponsor_label: SPONSOR } : {}) } },
    ...(stays && leaving.money === 'PART' && back > 0 ? { money: { kind: 'fund', id: crypto.randomUUID(), action: 'REMOVE', memberId: member.id, amountPaise: back, note: 'Did not take part' } } : {}),
  }
}

/** Puts someone back: as a person who shares the costs, in these expenses too, or still as a sponsor. */
export const returningSteps = (member: TripMember, expenses: Expense[], asSponsor: boolean): LeavingSteps => ({
  person: { kind: 'member.update', id: member.id, changes: { status: 'ACTIVE', ...(member.sponsor_label && !asSponsor ? { sponsor_label: null } : {}) } },
  expenses: expenses.map(expense => resplitOperation(expense, [...expense.expense_splits.map(share => share.member_id), member.id])),
})

/** The event as it will be, worked out with the same changes that are saved. */
export const afterSteps = (trip: TripDetails, { expenses, person, money }: LeavingSteps): TripDetails => [...expenses, person, ...(money ? [money] : [])].reduce((result, operation, order) =>
  applyOperation(result, { id: `after-${order}`, order, userId: '', tripId: trip.id, operation, createdAt: new Date().toISOString(), status: 'pending', attempts: 0 }, false), trip)

/** What every other person pays before and after, one line for each group. */
export function otherShares(before: TripDetails, after: TripDetails, memberId: string) {
  const now = new Map(sharesWithout(before, memberId).map(({ id, share }) => [id, share]))
  return sharesWithout(after, memberId).map(({ id, name, share }) => ({ id, name: name === 'Everyone' || !name ? 'Each other person' : name, before: now.get(id) || 0, after: share }))
}
