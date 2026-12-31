import { format } from 'date-fns'
import { NO_MONEY, personWallets } from './cash'
import { fromDateOnly } from './dates'
import { activeExpenses, buyersOf, isEstimated } from './expense-list'
import { formatMoney } from './money'
import type { TripDetails, TripMember } from '@/types/trip'

/** ADD and REMOVE: in and out of the shared wallet. GIVE and RETURN: wallet money for this person. BUY: an expense they paid for. */
export type MoneyKind = 'ADD' | 'REMOVE' | 'GIVE' | 'RETURN' | 'BUY'
export interface MoneyEntry { id: string; kind: MoneyKind; day: Date; amount: number; /** The note, or the name of the expense. */ text: string; pending?: boolean; expenseId?: string }

type Event = Pick<TripDetails, 'expenses' | 'fund_transactions' | 'cash_handovers'>

/** Everything that happened between one person and the event's money, oldest first. */
export function moneyHistory(event: Event, memberId: string): MoneyEntry[] {
  const startOfDay = (time: string) => { const date = new Date(time); return new Date(date.getFullYear(), date.getMonth(), date.getDate()) }
  const entries: (MoneyEntry & { recorded: string })[] = [
    ...event.fund_transactions.filter(fund => fund.member_id === memberId && fund.status !== 'VOIDED').map(fund => ({
      id: fund.id, kind: fund.transaction_type === 'ADD' ? 'ADD' as const : 'REMOVE' as const, day: startOfDay(fund.occurred_at), amount: fund.amount_paise,
      text: fund.note || '', pending: fund.pending, recorded: fund.occurred_at,
    })),
    ...(event.cash_handovers || []).filter(handover => handover.member_id === memberId).map(handover => ({
      id: handover.id, kind: handover.type, day: startOfDay(handover.occurred_at), amount: handover.amount_paise,
      text: handover.note || '', pending: handover.pending, recorded: handover.occurred_at,
    })),
    ...activeExpenses(event.expenses).filter(expense => !isEstimated(expense)).flatMap(expense => buyersOf(expense).filter(payer => payer.member_id === memberId).map(payer => ({
      id: expense.id, kind: 'BUY' as const, day: fromDateOnly(expense.expense_date), amount: payer.amount_paise,
      text: expense.title, pending: expense.pending, expenseId: expense.id, recorded: expense.created_at,
    }))),
  ]
  // An expense has a date but no time, so within one day the order is when each was added.
  return entries.sort((a, b) => a.day.getTime() - b.day.getTime() || new Date(a.recorded).getTime() - new Date(b.recorded).getTime())
    .map(({ recorded: _recorded, ...entry }) => entry)
}

const LINE = '-----------------------------'

/** What one person was given and bought, as a message for a chat. Stars make it bold in WhatsApp. */
export function givenMoneyMessage(event: Event & Pick<TripDetails, 'currency' | 'trip_members'>, member: Pick<TripMember, 'id' | 'name'>): string {
  const money = (amount: number) => formatMoney(amount, event.currency)
  const { given, bought, returned, inHand, own } = personWallets(event)[member.id] || NO_MONEY
  const lines = moneyHistory(event, member.id).filter(({ kind }) => kind !== 'ADD' && kind !== 'REMOVE').map(({ kind, day, amount, text }) => {
    const what = kind === 'BUY' ? `for ${text}` : `${kind === 'GIVE' ? 'given' : 'taken back'}${text ? ` (${text})` : ''}`
    return `• ${format(day, 'd MMM')}: ${money(amount)} ${what}`
  })
  return [
    `*💵 Money with ${member.name}*`, LINE, ...lines, LINE,
    `Given: ${money(given)}`, `Paid for expenses: ${money(bought)}`, ...(returned > 0 ? [`Taken back: ${money(returned)}`] : []),
    inHand > 0 ? `*Left with ${member.name}: ${money(inHand)}*` : own > 0 ? `*Own money used: ${money(own)}*` : '*All used ✅*',
  ].join('\n')
}
