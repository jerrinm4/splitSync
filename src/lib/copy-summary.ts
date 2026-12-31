import { format } from 'date-fns'
import { NO_MONEY } from './cash'
import type { MoneyBoard } from './expected'
import { moneyHistory, type MoneyEntry } from './member-money'
import { applyRounding, formatMoney } from './money'
import { sponsorGave, sponsorsOf } from './sponsors'
import type { TripDetails, TripMember } from '@/types/trip'

type CopyBalances = 'OWES' | 'GETS_BACK' | 'BALANCES'
type CopyPayments = 'EVERYONE' | 'PAID' | 'NOT_PAID'
export type CopyWho = CopyBalances | CopyPayments

interface CopyTopic { id: 'BALANCES' | 'PAYMENTS'; label: string; choices: { id: CopyWho; label: string; about: string; nobody: string }[] }
/** Balances say what is left now. Payments say what each person has put in. */
export const COPY_TOPICS: CopyTopic[] = [
  { id: 'BALANCES', label: 'Balances', choices: [
    { id: 'OWES', label: 'Left to pay', about: 'What people still have to pay.', nobody: 'Nobody has anything left to pay' },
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

/** Messages that can name the sponsors. The others are only about people who have to pay or get money. */
export const namesSponsors = (who: CopyWho) => who === 'EVERYONE' || who === 'PAID' || who === 'BALANCES'
const HIDE_SPONSORS = 'copy-hide-sponsors'
/** Remembered on this device. */
export const lastSponsorChoice = () => localStorage.getItem(HIDE_SPONSORS) !== 'yes'
export const saveSponsorChoice = (shown: boolean) => shown ? localStorage.removeItem(HIDE_SPONSORS) : localStorage.setItem(HIDE_SPONSORS, 'yes')

type Event = Pick<TripDetails, 'currency' | 'rounding_mode' | 'expenses' | 'expense_categories' | 'fund_transactions' | 'cash_handovers' | 'trip_members'>
type Person = Pick<TripMember, 'id' | 'name'>

/** What each person has put in so far. Someone who paid only part of an expected amount is in both lists. */
function groupByPaid(people: Person[], { wallets, expected }: MoneyBoard): Record<CopyPayments, (Person & { paid: number; left: number })[]> {
  const list = people.map(({ id, name }) => ({ id, name, paid: wallets[id]?.putIn || 0, left: expected[id]?.left || 0 }))
  return { EVERYONE: list, PAID: list.filter(person => person.paid > 0), NOT_PAID: list.filter(person => expected[person.id] ? person.left > 0 : person.paid <= 0) }
}

const paidExpenses = (event: Event) => event.expenses.filter(expense => expense.is_paid !== false && expense.status !== 'VOIDED')

const PAYMENT: Record<MoneyEntry['kind'], (text: string) => string> = {
  ADD: () => 'to wallet', REMOVE: () => 'taken back', GIVE: () => 'got from wallet', RETURN: () => 'returned to wallet', BUY: title => `for ${title}`,
}
/** One line for each time this person gave or got money, oldest first. They explain the amount beside the name. */
function paymentLines(event: Event, personId: string, inHand: number, money: (amount: number) => string): string[] {
  return [
    ...moneyHistory(event, personId).map(({ kind, day, amount, text }) => `    • ${format(day, 'd MMM')}: ${money(amount)} ${PAYMENT[kind](text)}`),
    ...(inHand > 0 ? [`    • ${money(inHand)} of it not used yet`] : []),
  ]
}

/** The same words and amounts as on the Members page. */
function groupByBalance(people: Person[], { positions }: MoneyBoard) {
  const list = people.map(({ id, name }) => ({ id, name, label: positions[id]?.label || 'Settled' as const, amount: positions[id]?.amount || 0 }))
  return { OWES: list.filter(({ label }) => label === 'Owes'), GETS_BACK: list.filter(({ label }) => label === 'Gets back'), BALANCES: list }
}

interface Message { event: Event; /** Without the sponsors. */ people: Person[]; board: MoneyBoard; who: CopyWho; detailed: boolean; /** Names the sponsors and what they gave. */ sponsors?: boolean }

/** How many people each choice is about. */
export function copyCounts({ people, board }: Pick<Message, 'people' | 'board'>): Record<CopyWho, number> {
  const { OWES, GETS_BACK, BALANCES } = groupByBalance(people, board)
  const { EVERYONE, PAID, NOT_PAID } = groupByPaid(people, board)
  return { OWES: OWES.length, GETS_BACK: GETS_BACK.length, BALANCES: BALANCES.length, EVERYONE: EVERYONE.length, PAID: PAID.length, NOT_PAID: NOT_PAID.length }
}

/** A message for a group chat. Stars make it bold in WhatsApp. */
export function copyMessage({ who, ...message }: Message): string {
  return who === 'OWES' || who === 'GETS_BACK' || who === 'BALANCES' ? balanceMessage({ who, ...message }) : paymentMessage({ who, ...message })
}

/** "🤝 ABC Traders (Sponsor) - ₹10,000✅", and with details each amount with its note. Empty when there is no sponsor to name. */
function sponsorLines({ event, board, detailed, sponsors }: Omit<Message, 'who'>, money: (amount: number) => string): string[] {
  if (!sponsors) return []
  const lines = sponsorsOf(event).flatMap(({ id, name, sponsor_label }) => {
    const gave = sponsorGave(board.wallets[id] || NO_MONEY)
    return [
      `🤝 ${name} (${sponsor_label}) - ${gave > 0 ? `${money(gave)}✅` : 'nothing yet'}`,
      ...(detailed ? moneyHistory(event, id).map(({ kind, day, amount, text }) => `    • ${format(day, 'd MMM')}: ${money(amount)}${kind === 'ADD' ? text && ` (${text})` : ` ${PAYMENT[kind](text)}`}`) : []),
    ]
  })
  return lines.length ? ['*Sponsors*', ...lines, LINE] : []
}

const BALANCE_TITLE: Record<CopyBalances, string> = { OWES: '*🚨 Left To Pay 🚨*', GETS_BACK: '*💸 Gets Back 💸*', BALANCES: '*⚖️ Balances ⚖️*' }

function balanceMessage({ who, ...message }: Message & { who: CopyBalances }): string {
  const { event, people, board, detailed } = message
  const money = (amount: number) => formatMoney(amount, event.currency)
  const rounded = (amount: number) => money(applyRounding(amount, event.rounding_mode, 'COLLECT'))
  const groups = groupByBalance(people, board)
  const total = (list: { amount: number }[]) => money(list.reduce((sum, { amount }) => sum + amount, 0))
  const words = { Owes: (amount: string) => who === 'OWES' ? `${amount} 🚨` : `${amount} left to pay 🚨`, 'Gets back': (amount: string) => who === 'GETS_BACK' ? `${amount} ✅` : `gets back ${amount} ✅`, Settled: () => 'settled ✅' }
  const details = (id: string) => {
    const { putIn, share, inHand } = board.wallets[id] || NO_MONEY
    const needed = board.positions[id]?.needed || 0
    return `    • Paid ${rounded(putIn)}, ${needed > share ? `amount per head ${rounded(needed)}` : `share ${rounded(share)}`}${inHand > 0 ? `, has ${rounded(inHand)} in hand` : ''}`
  }
  return [
    BALANCE_TITLE[who], LINE,
    ...groups[who].flatMap(({ id, name, label, amount }, index) => [`${index + 1}. ${name} - ${words[label](money(amount))}`, ...(detailed ? [details(id)] : [])]),
    LINE,
    ...(who === 'BALANCES' ? sponsorLines(message, money) : []),
    ...(who === 'GETS_BACK' ? [] : [`*Total left to pay: ${total(groups.OWES)}*`]),
    ...(who === 'OWES' ? [] : [`*Total to give back: ${total(groups.GETS_BACK)}*`]),
    LINE,
  ].join('\n')
}

function paymentMessage({ who, ...message }: Message & { who: CopyPayments }): string {
  const { event, people, board, detailed, sponsors } = message
  const money = (amount: number) => formatMoney(amount, event.currency)
  const groups = groupByPaid(people, board)
  const status = (paid: number, left: number) => left > 0 ? ` - ${paid > 0 ? `${money(paid)}, ` : ''}${money(left)} left 🚨` : paid > 0 ? ` - ${money(paid)}✅` : ' 🚨'
  const names = groups[who].flatMap(({ id, name, paid, left }, index) => [
    `${index + 1}. ${name}${status(paid, left)}`,
    ...(detailed ? paymentLines(event, id, board.wallets[id]?.inHand || 0, money) : []),
  ])
  if (who === 'NOT_PAID') return ['*🚨 Not Paid Yet 🚨*', LINE, ...names, LINE, `*Paid so far: ${people.length - groups.NOT_PAID.length} of ${people.length}*`, LINE].join('\n')

  const billed = paidExpenses(event)
  const total = groups.PAID.reduce((sum, person) => sum + person.paid, 0) + (sponsors ? sponsorsOf(event).reduce((sum, { id }) => sum + sponsorGave(board.wallets[id] || NO_MONEY), 0) : 0)
  const used = billed.reduce((sum, expense) => sum + expense.amount_paise, 0)
  return [
    detailed ? '*🧾 Detailed Ledger 📊*' : '*💰 Fund Overview ✨*', LINE,
    ...names, LINE,
    ...sponsorLines(message, money),
    `*${detailed ? 'Total Paid' : 'Total'}: ${money(total)}*`, `*Total Used: ${money(used)}*`, LINE,
    ...(detailed && billed.length ? ['', '*Expenses*', LINE, ...billed.map(expense =>
      `${expense.title} (${event.expense_categories?.find(category => category.id === expense.category_id)?.name || 'General'}) - ${money(expense.amount_paise)}`), LINE] : []),
    ...(detailed ? [`*Remaining Balance: ${money(total - used)}*`, LINE] : []),
  ].join('\n')
}
