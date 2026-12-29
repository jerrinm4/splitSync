import { format } from 'date-fns'
import { calculateWalletBalance } from './balances'
import { fromDateOnly } from './dates'
import { formatMoney } from './money'
import type { CashHandover, Expense, TripDetails, TripMember } from '@/types/trip'

/** Shared wallet money one person was given to buy things. `left` is below zero when they spent more than they had. */
export interface HeldCash { given: number; spent: number; returned: number; left: number }

type Event = Pick<TripDetails, 'expenses' | 'cash_handovers'>
type HeldExpense = Pick<Expense, 'payment_source' | 'cash_member_id'>

/** The person whose held money pays this expense. Nobody when it comes straight from the wallet or from a member. */
export const cashHolderOf = (expense: HeldExpense): string | undefined =>
  (expense.payment_source === 'TRIP_WALLET' && expense.cash_member_id) || undefined

/** "Shared wallet", or "Shared wallet (Rahul)" when Rahul was holding the money. */
export function walletLabel(expense: HeldExpense, members: Pick<TripMember, 'id' | 'name'>[]): string {
  const name = members.find(member => member.id === cashHolderOf(expense))?.name
  return name ? `Shared wallet (${name})` : 'Shared wallet'
}

/** Estimates do not use money yet. */
const isBought = (expense: Expense) => expense.is_paid !== false && expense.status !== 'VOIDED'

/** Only people who were given money or bought something with it are listed. */
export function cashByMember(event: Event): Record<string, HeldCash> {
  const result: Record<string, HeldCash> = {}
  const add = (memberId: string, key: 'given' | 'spent' | 'returned', amount: number) => {
    const held = result[memberId] ??= { given: 0, spent: 0, returned: 0, left: 0 }
    held[key] += amount
    held.left += key === 'given' ? amount : -amount
  }
  for (const handover of event.cash_handovers || []) add(handover.member_id, handover.type === 'GIVE' ? 'given' : 'returned', handover.amount_paise)
  for (const expense of event.expenses) {
    const holder = cashHolderOf(expense)
    if (holder && isBought(expense)) add(holder, 'spent', expense.amount_paise)
  }
  return result
}

/**
 * Where the shared money is. `total` is the wallet balance shown everywhere else; giving money to someone never changes it.
 * `inWallet` is what can still be given or withdrawn. Keep it the same as wallet_in_hand() in the database.
 */
export function walletSplit(event: Event & Pick<TripDetails, 'fund_transactions'>) {
  const total = calculateWalletBalance(event.expenses, event.fund_transactions)
  const lefts = Object.values(cashByMember(event)).map(held => held.left)
  const withPeople = lefts.reduce((sum, left) => sum + Math.max(left, 0), 0)
  const toPayBack = lefts.reduce((sum, left) => sum + Math.max(-left, 0), 0)
  return { total, inWallet: total - withPeople + toPayBack, withPeople, toPayBack }
}

export interface CashEntry { id: string; kind: CashHandover['type'] | 'BUY'; day: Date; amount: number; text: string; pending?: boolean; expenseId?: string }

/** Everything that happened to the money one person was holding, oldest first. The amounts add up to what is left. */
export function cashHistory(event: Event, memberId: string): CashEntry[] {
  const startOfDay = (time: Date) => new Date(time.getFullYear(), time.getMonth(), time.getDate())
  const entries: (CashEntry & { recorded: string })[] = [
    ...(event.cash_handovers || []).filter(handover => handover.member_id === memberId).map(handover => ({
      id: handover.id, kind: handover.type, day: startOfDay(new Date(handover.occurred_at)), amount: handover.amount_paise,
      text: handover.note || '', pending: handover.pending, recorded: handover.occurred_at,
    })),
    ...event.expenses.filter(expense => cashHolderOf(expense) === memberId && isBought(expense)).map(expense => ({
      id: expense.id, kind: 'BUY' as const, day: fromDateOnly(expense.expense_date), amount: expense.amount_paise,
      text: expense.title, pending: expense.pending, expenseId: expense.id, recorded: expense.created_at,
    })),
  ]
  // A purchase has a date but no time, so within one day the order is when each was added.
  return entries.sort((a, b) => a.day.getTime() - b.day.getTime() || new Date(a.recorded).getTime() - new Date(b.recorded).getTime())
    .map(({ recorded: _recorded, ...entry }) => entry)
}

const LINE = '-----------------------------'

/** The same list as a message for a chat. Stars make it bold in WhatsApp. */
export function cashMessage(event: Event & Pick<TripDetails, 'currency'>, member: Pick<TripMember, 'id' | 'name'>): string {
  const money = (amount: number) => formatMoney(amount, event.currency)
  const { given, spent, returned, left } = cashByMember(event)[member.id] || { given: 0, spent: 0, returned: 0, left: 0 }
  const lines = cashHistory(event, member.id).map(({ kind, day, amount, text }) => {
    const what = kind === 'BUY' ? `for ${text}` : `${kind === 'GIVE' ? 'given' : 'taken back'}${text ? ` (${text})` : ''}`
    return `• ${format(day, 'd MMM')}: ${money(amount)} ${what}`
  })
  return [
    `*💵 Money with ${member.name}*`, LINE, ...lines, LINE,
    `Given: ${money(given)}`, `Spent: ${money(spent)}`, ...(returned > 0 ? [`Taken back: ${money(returned)}`] : []),
    left < 0 ? `*To pay back to ${member.name}: ${money(-left)}*` : left > 0 ? `*Left with ${member.name}: ${money(left)}*` : '*All settled ✅*',
  ].join('\n')
}
