import { format } from 'date-fns'
import { NO_MONEY, personWallets } from './cash'
import { fromDateOnly } from './dates'
import { activeExpenses, buyersOf, isEstimated } from './expense-list'
import { formatMoney } from './money'
import type { TripDetails, TripMember } from '@/types/trip'

/** Own money. ADD and REMOVE: put in the shared wallet, and given back to them. BUY: an expense from their own pocket. */
export type OwnKind = 'ADD' | 'REMOVE' | 'BUY'
/** Wallet money for this person. GIVE and RETURN: given to them, and taken back. SPEND: an expense paid with it. */
export type GivenKind = 'GIVE' | 'RETURN' | 'SPEND'
export type MoneyKind = OwnKind | GivenKind
export const MONEY_LABEL: Record<MoneyKind, string> = {
  ADD: 'Added to the wallet', REMOVE: 'Given back', BUY: 'From own pocket', GIVE: 'Got from the wallet', RETURN: 'Taken back to the wallet', SPEND: 'With given money',
}
/** What an entry does to the money it is about: their own, or what they were given. */
export const MONEY_SIGN: Record<MoneyKind, '+' | '−'> = { ADD: '+', REMOVE: '−', BUY: '+', GIVE: '+', RETURN: '−', SPEND: '−' }
export interface MoneyEntry { id: string; kind: MoneyKind; day: Date; amount: number; /** The note, or the name of the expense. */ text: string; pending?: boolean; expenseId?: string }

type Event = Pick<TripDetails, 'expenses' | 'fund_transactions' | 'cash_handovers'>

/** Everything that happened between one person and the event's money, oldest first. An expense that was paid with both kinds of money is in it twice, with each part. */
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
    ...activeExpenses(event.expenses).filter(expense => !isEstimated(expense)).flatMap(expense => buyersOf(expense).filter(payer => payer.member_id === memberId).flatMap(({ given, own }) =>
      ([['SPEND', given], ['BUY', own]] as const).filter(([, amount]) => amount > 0).map(([kind, amount]) => ({
        id: `${expense.id}-${kind}`, kind, day: fromDateOnly(expense.expense_date), amount, text: expense.title, pending: expense.pending, expenseId: expense.id, recorded: expense.created_at,
      })))),
  ]
  // An expense has a date but no time. So on one day the given money comes first, and what was paid from their own pocket.
  const early = ({ kind }: MoneyEntry) => kind === 'GIVE' || kind === 'BUY' ? 0 : 1
  entries.sort((a, b) => a.day.getTime() - b.day.getTime() || early(a) - early(b) || new Date(a.recorded).getTime() - new Date(b.recorded).getTime())
  return ownPartOfLast(entries).map(({ recorded: _recorded, ...entry }) => entry)
}

/** Someone who spent more than they were given paid the rest themselves. That is the end of what they bought. */
function ownPartOfLast<Entry extends MoneyEntry>(entries: Entry[]): Entry[] {
  let over = Math.max(entries.reduce((sum, { kind, amount }) => sum + (kind === 'SPEND' || kind === 'RETURN' ? amount : kind === 'GIVE' ? -amount : 0), 0), 0)
  return entries.reduceRight<Entry[]>((result, entry) => {
    const own = entry.kind === 'SPEND' ? Math.min(over, entry.amount) : 0
    if (!own) return [entry, ...result]
    over -= own
    return [...(own < entry.amount ? [{ ...entry, amount: entry.amount - own }] : []), { ...entry, id: `${entry.id}-own`, kind: 'BUY', amount: own }, ...result]
  }, [])
}

export const isOwn = <Entry extends MoneyEntry>(entry: Entry): entry is Entry & { kind: OwnKind } => entry.kind === 'ADD' || entry.kind === 'REMOVE' || entry.kind === 'BUY'

/** The given money of one person like a bank passbook: every entry with what was left after it. */
export function passbook(event: Event, memberId: string): (MoneyEntry & { left: number })[] {
  let left = 0
  return moneyHistory(event, memberId).filter(entry => !isOwn(entry)).map(entry => ({ ...entry, left: left += entry.kind === 'GIVE' ? entry.amount : -entry.amount }))
}

const LINE = '-----------------------------'

/** What one person was given and bought with it, as a message for a chat. Stars make it bold in WhatsApp. */
export function givenMoneyMessage(event: Event & Pick<TripDetails, 'currency' | 'trip_members'>, member: Pick<TripMember, 'id' | 'name'>): string {
  const money = (amount: number) => formatMoney(amount, event.currency)
  const { given, spent, over, returned, inHand } = personWallets(event)[member.id] || NO_MONEY
  const lines = passbook(event, member.id).map(({ kind, day, amount, text }) => {
    const what = kind === 'SPEND' ? `for ${text}` : `${kind === 'GIVE' ? 'given' : 'taken back'}${text ? ` (${text})` : ''}`
    return `• ${format(day, 'd MMM')}: ${money(amount)} ${what}`
  })
  return [
    `*💵 Money with ${member.name}*`, LINE, ...lines, LINE,
    `Given: ${money(given)}`, `Paid for expenses: ${money(spent - over)}`, ...(returned > 0 ? [`Taken back: ${money(returned)}`] : []),
    inHand > 0 ? `*Left with ${member.name}: ${money(inHand)}*` : over > 0 ? `*Own money used: ${money(over)}*` : '*All used ✅*',
  ].join('\n')
}
