import { format } from 'date-fns'
import { describeBalance } from './balance-text'
import type { Balance } from './balances'
import { fromDateOnly } from './dates'
import { expectedByMember, paidBy, type Expected } from './expected'
import { applyRounding, formatMoney } from './money'
import type { TripDetails, TripMember } from '@/types/trip'

type CopyBalances = 'OWES' | 'GETS_BACK' | 'BALANCES'
type CopyPayments = 'EVERYONE' | 'PAID' | 'NOT_PAID'
export type CopyWho = CopyBalances | CopyPayments

interface CopyTopic { id: 'BALANCES' | 'PAYMENTS'; label: string; choices: { id: CopyWho; label: string; about: string; nobody: string }[] }
/** Balances say what is left now. Payments say what each person has put in. */
export const COPY_TOPICS: CopyTopic[] = [
  { id: 'BALANCES', label: 'Balances', choices: [
    { id: 'OWES', label: 'Left to pay', about: 'What people still have to pay after all expenses.', nobody: 'Nobody has anything left to pay' },
    { id: 'GETS_BACK', label: 'Gets back', about: 'Who gets money back, and how much.', nobody: 'Nobody gets money back' },
    { id: 'BALANCES', label: 'Everyone', about: 'What each person has left to pay or gets back.', nobody: 'No members yet' },
  ] },
  { id: 'PAYMENTS', label: 'Payments', choices: [
    { id: 'EVERYONE', label: 'Everyone', about: 'What each person has put in so far.', nobody: 'No members yet' },
    { id: 'PAID', label: 'Paid', about: 'Only the people who have put money in.', nobody: 'Nobody has paid yet' },
    { id: 'NOT_PAID', label: 'Not paid yet', about: 'A reminder for people who have not paid, or not all of the expected amount.', nobody: 'Everyone has paid' },
  ] },
]
export const copyTopicOf = (who: CopyWho) => COPY_TOPICS.find(({ choices }) => choices.some(({ id }) => id === who))!

const LINE = '-----------------------------'
const LAST_USED = 'copy-who'

/** Remembered on this device. */
export function lastCopyChoice(): CopyWho {
  const saved = localStorage.getItem(LAST_USED)
  return COPY_TOPICS.flatMap(({ choices }) => choices).find(({ id }) => id === saved)?.id || 'OWES'
}
export const saveCopyChoice = (who: CopyWho) => localStorage.setItem(LAST_USED, who)

type Event = Pick<TripDetails, 'currency' | 'rounding_mode' | 'expenses' | 'expense_categories' | 'fund_transactions' | 'trip_members' | 'trip_member_groups' | 'per_head_paise'>
type Person = Pick<TripMember, 'id' | 'name'>

/** What each person has put in so far. Someone who paid only part of an expected amount is in both lists. */
export function groupByPaid(people: Person[], balances: Record<string, Balance>, expected: Record<string, Expected>): Record<CopyPayments, (Person & { paid: number; left: number })[]> {
  const list = people.map(({ id, name }) => ({ id, name, paid: paidBy(balances[id]), left: expected[id]?.left || 0 }))
  return { EVERYONE: list, PAID: list.filter(person => person.paid > 0), NOT_PAID: list.filter(person => expected[person.id] ? person.left > 0 : person.paid <= 0) }
}

const paidExpenses = (event: Event) => event.expenses.filter(expense => expense.is_paid !== false && expense.status !== 'VOIDED')

/** One line for each time this person gave or took back money, oldest first. They add up to the amount beside the name. */
function paymentLines(event: Event, personId: string, money: (amount: number) => string): string[] {
  const payments = [
    ...event.fund_transactions.filter(fund => fund.member_id === personId && fund.status !== 'VOIDED').map(fund => ({
      date: new Date(fund.occurred_at), text: `${money(fund.amount_paise)} ${fund.transaction_type === 'ADD' ? 'to wallet' : 'taken back'}`,
    })),
    ...paidExpenses(event).filter(expense => expense.payment_source === 'MEMBER').flatMap(expense => {
      const payers = expense.expense_payers?.length ? expense.expense_payers : [{ member_id: expense.paid_by_member_id, amount_paise: expense.amount_paise }]
      return payers.filter(payer => payer.member_id === personId).map(payer => ({ date: fromDateOnly(expense.expense_date), text: `${money(payer.amount_paise)} for ${expense.title}` }))
    }),
  ]
  return payments.sort((a, b) => a.date.getTime() - b.date.getTime()).map(({ date, text }) => `    • ${format(date, 'd MMM')}: ${text}`)
}

/** The same words and amounts as on the Members page. */
function groupByBalance(event: Event, people: Person[], balances: Record<string, Balance>) {
  const list = people.map(({ id, name }) => ({ id, name, ...describeBalance(balances[id]?.finalBalance || 0, event.rounding_mode) }))
  return { OWES: list.filter(({ label }) => label === 'Owes'), GETS_BACK: list.filter(({ label }) => label === 'Gets back'), BALANCES: list }
}

interface Message { event: Event; people: Person[]; balances: Record<string, Balance>; who: CopyWho; detailed: boolean }

/** How many people each choice is about. */
export function copyCounts({ event, people, balances }: Pick<Message, 'event' | 'people' | 'balances'>): Record<CopyWho, number> {
  const { OWES, GETS_BACK, BALANCES } = groupByBalance(event, people, balances)
  const { EVERYONE, PAID, NOT_PAID } = groupByPaid(people, balances, expectedByMember(event, balances))
  return { OWES: OWES.length, GETS_BACK: GETS_BACK.length, BALANCES: BALANCES.length, EVERYONE: EVERYONE.length, PAID: PAID.length, NOT_PAID: NOT_PAID.length }
}

/** A message for a group chat. Stars make it bold in WhatsApp. */
export function copyMessage({ who, ...message }: Message): string {
  return who === 'OWES' || who === 'GETS_BACK' || who === 'BALANCES' ? balanceMessage({ who, ...message }) : paymentMessage({ who, ...message })
}

const BALANCE_TITLE: Record<CopyBalances, string> = { OWES: '*🚨 Left To Pay 🚨*', GETS_BACK: '*💸 Gets Back 💸*', BALANCES: '*⚖️ Balances ⚖️*' }

function balanceMessage({ event, people, balances, who, detailed }: Message & { who: CopyBalances }): string {
  const money = (amount: number) => formatMoney(amount, event.currency)
  const rounded = (amount: number) => money(applyRounding(amount, event.rounding_mode, 'COLLECT'))
  const groups = groupByBalance(event, people, balances)
  const total = (list: { amount: number }[]) => money(list.reduce((sum, { amount }) => sum + amount, 0))
  const words = { Owes: (amount: string) => who === 'OWES' ? `${amount} 🚨` : `${amount} left to pay 🚨`, 'Gets back': (amount: string) => who === 'GETS_BACK' ? `${amount} ✅` : `gets back ${amount} ✅`, Settled: () => 'settled ✅' }
  return [
    BALANCE_TITLE[who], LINE,
    ...groups[who].flatMap(({ id, name, label, amount }, index) => [
      `${index + 1}. ${name} - ${words[label](money(amount))}`,
      ...(detailed ? [`    • Paid ${rounded(paidBy(balances[id]))}, share ${rounded(balances[id]?.totalOwed || 0)}`] : []),
    ]),
    LINE,
    ...(who === 'GETS_BACK' ? [] : [`*Total left to pay: ${total(groups.OWES)}*`]),
    ...(who === 'OWES' ? [] : [`*Total to give back: ${total(groups.GETS_BACK)}*`]),
    LINE,
  ].join('\n')
}

function paymentMessage({ event, people, balances, who, detailed }: Message & { who: CopyPayments }): string {
  const money = (amount: number) => formatMoney(amount, event.currency)
  const groups = groupByPaid(people, balances, expectedByMember(event, balances))
  const status = (paid: number, left: number) => left > 0 ? ` - ${paid > 0 ? `${money(paid)}, ` : ''}${money(left)} left 🚨` : paid > 0 ? ` - ${money(paid)}✅` : ' 🚨'
  const names = groups[who].flatMap(({ id, name, paid, left }, index) => [
    `${index + 1}. ${name}${status(paid, left)}`,
    ...(detailed ? paymentLines(event, id, money) : []),
  ])
  if (who === 'NOT_PAID') return ['*🚨 Not Paid Yet 🚨*', LINE, ...names, LINE, `*Paid so far: ${people.length - groups.NOT_PAID.length} of ${people.length}*`, LINE].join('\n')

  const billed = paidExpenses(event)
  const total = groups.PAID.reduce((sum, person) => sum + person.paid, 0)
  const used = billed.reduce((sum, expense) => sum + expense.amount_paise, 0)
  return [
    detailed ? '*🧾 Detailed Ledger 📊*' : '*💰 Fund Overview ✨*', LINE,
    ...names,
    LINE, `*${detailed ? 'Total Paid' : 'Total'}: ${money(total)}*`, `*Total Used: ${money(used)}*`, LINE,
    ...(detailed && billed.length ? ['', '*Expenses*', LINE, ...billed.map(expense =>
      `${expense.title} (${event.expense_categories?.find(category => category.id === expense.category_id)?.name || 'General'}) - ${money(expense.amount_paise)}`), LINE] : []),
    ...(detailed ? [`*Remaining Balance: ${money(total - used)}*`, LINE] : []),
  ].join('\n')
}
