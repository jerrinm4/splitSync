import { format } from 'date-fns'
import { NO_MONEY } from './cash'
import { collectionTotals, hasPerHead, type MoneyBoard } from './expected'
import { isOwn, moneyHistory, type MoneyEntry } from './member-money'
import { applyRounding, formatMoney } from './money'
import { sponsorGave, sponsorsOf } from './sponsors'
import type { TripDetails, TripMember } from '@/types/trip'

type CopyBalances = 'OWES' | 'GETS_BACK' | 'GOT_BACK' | 'HOLDS' | 'BALANCES'
type CopyPayments = 'EVERYONE' | 'PAID' | 'NOT_PAID'
export type CopyWho = CopyBalances | CopyPayments

interface CopyTopic { id: 'BALANCES' | 'PAYMENTS'; label: string; choices: { id: CopyWho; label: string; about: string; nobody: string }[] }
/** Balances say what is left now. Payments say what each person has put in. */
export const COPY_TOPICS: CopyTopic[] = [
  { id: 'BALANCES', label: 'Balances', choices: [
    { id: 'OWES', label: 'Left to pay', about: 'What people still have to pay.', nobody: 'Nobody has anything left to pay' },
    { id: 'GETS_BACK', label: 'Gets back', about: 'Who gets money back, and how much.', nobody: 'Nobody gets money back' },
    { id: 'GOT_BACK', label: 'Got back', about: 'Who already got money back, and what they still get.', nobody: 'Nobody got money back yet' },
    { id: 'HOLDS', label: 'Has event money', about: 'Who was given money for the event and has to return what is left.', nobody: 'Nobody has event money to return' },
    { id: 'BALANCES', label: 'Everyone', about: 'What each person has left to pay, gets back or already got back.', nobody: 'No members yet' },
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
const SHOW_GIVEN = 'copy-show-given'
/** Remembered on this device. */
export const lastGivenChoice = () => localStorage.getItem(SHOW_GIVEN) === 'yes'
export const saveGivenChoice = (shown: boolean) => shown ? localStorage.setItem(SHOW_GIVEN, 'yes') : localStorage.removeItem(SHOW_GIVEN)

type Event = Pick<TripDetails, 'currency' | 'rounding_mode' | 'closed_at' | 'expenses' | 'expense_categories' | 'fund_transactions' | 'cash_handovers' | 'trip_members' | 'trip_member_groups' | 'per_head_paise'>
type Person = Pick<TripMember, 'id' | 'name'>

/** What each person has put in so far. Someone who paid only part of an expected amount is in both lists. */
function groupByPaid(people: Person[], { wallets, expected }: MoneyBoard): Record<CopyPayments, (Person & { paid: number; left: number })[]> {
  const list = people.map(({ id, name }) => ({ id, name, paid: wallets[id]?.putIn || 0, left: expected[id]?.left || 0 }))
  return { EVERYONE: list, PAID: list.filter(person => person.paid > 0), NOT_PAID: list.filter(person => expected[person.id] ? person.left > 0 : person.paid <= 0) }
}

const paidExpenses = (event: Event) => event.expenses.filter(expense => expense.is_paid !== false && expense.status !== 'VOIDED')

const PAYMENT: Record<MoneyEntry['kind'], (text: string) => string> = {
  ADD: () => 'to wallet', REMOVE: () => 'taken back', GIVE: () => 'got from wallet', RETURN: () => 'returned to wallet', BUY: title => `for ${title}`, SPEND: title => `for ${title}`,
}
/** One line for each time this person gave or took back own money, oldest first. They add up to the amount beside the name. Wallet money they were given is only for the organisers. */
function paymentLines(event: Event, personId: string, money: (amount: number) => string): string[] {
  return moneyHistory(event, personId).filter(isOwn).map(({ kind, day, amount, text }) => `    • ${format(day, 'd MMM')}: ${money(amount)} ${PAYMENT[kind](text)}`)
}

/** Everything a message about balances can say about one person. The words and amounts are the same as on the Members page. */
function balanceOf({ id, name }: Person, { wallets, positions }: MoneyBoard) {
  const { putIn, takenOut, inHand, share, given, returned, spent } = wallets[id] || NO_MONEY
  const { label = 'Settled' as const, amount = 0, needed = 0, holding = 0, settle } = positions[id] || {}
  return {
    id, name, label, amount, needed, share, given, returned, spent, holding,
    paid: putIn + takenOut,
    /** Own money they already have again: taken from the wallet, or wallet money that is theirs to keep. */
    gotBack: takenOut + (holding > 0 ? 0 : inHand),
    /** Money of the event that they still have, without what they paid extra. */
    toReturn: holding > 0 && settle ? Math.max(settle.given - settle.back, 0) : 0,
  }
}
type Balance = ReturnType<typeof balanceOf>

function groupByBalance(event: Pick<Event, 'trip_members'>, people: Person[], board: MoneyBoard): Record<CopyBalances, Balance[]> {
  const list = people.map(person => balanceOf(person, board))
  return {
    OWES: list.filter(({ label }) => label === 'Owes'), GETS_BACK: list.filter(({ label }) => label === 'Gets back'), GOT_BACK: list.filter(({ gotBack }) => gotBack > 0),
    // A sponsor can have money of the event as well.
    HOLDS: [...list, ...sponsorsOf(event).map(sponsor => balanceOf(sponsor, board))].filter(({ toReturn }) => toReturn > 0),
    BALANCES: list,
  }
}

interface Message {
  event: Event
  /** Without the sponsors. */
  people: Person[]
  board: MoneyBoard
  who: CopyWho
  detailed: boolean
  /** Names the sponsors and what they gave. */
  sponsors?: boolean
  /** In the message about everyone: also says who still has money of the event. Off unless an admin wants it, because only admins see that. */
  given?: boolean
}

/** How many people each choice is about. */
export function copyCounts({ event, people, board }: Pick<Message, 'people' | 'board'> & { event: Pick<Event, 'trip_members'> }): Record<CopyWho, number> {
  const groups = { ...groupByBalance(event, people, board), ...groupByPaid(people, board) }
  return Object.fromEntries(Object.entries(groups).map(([who, list]) => [who, list.length])) as Record<CopyWho, number>
}

/** Who still has money of the event, and how much of it has to come back. */
export const moneyToReturn = ({ event, people, board }: Pick<Message, 'people' | 'board'> & { event: Pick<Event, 'trip_members'> }) => groupByBalance(event, people, board).HOLDS.map(({ name, toReturn }) => ({ name, amount: toReturn }))

/** A message for a group chat. Stars make it bold in WhatsApp. */
export function copyMessage({ who, ...message }: Message): string {
  return who === 'EVERYONE' || who === 'PAID' || who === 'NOT_PAID' ? paymentMessage({ who, ...message }) : balanceMessage({ who, ...message })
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

const BALANCE_TITLE: Record<CopyBalances, string> = { OWES: '*🚨 Left To Pay 🚨*', GETS_BACK: '*💸 Gets Back 💸*', GOT_BACK: '*✅ Got Back ✅*', HOLDS: '*💼 Event Money To Return 💼*', BALANCES: '*⚖️ Balances ⚖️*' }

/** With an amount per head there are two ways to look at a balance, so the message says which one it is. */
function basisLine(event: Event, { view, wallets }: MoneyBoard, money: (amount: number) => string): string[] {
  if (!hasPerHead(event)) return []
  const sponsored = Object.values(wallets).reduce((sum, wallet) => sum + wallet.sponsored, 0)
  if (view === 'ACTUAL') return [`By actual cost: everyone pays only their share${sponsored > 0 ? `, and sponsors pay ${money(sponsored)}` : ''}`]
  const lines = collectionTotals(event, wallets).lines.filter(({ people }) => people > 0)
  return [`By amount per head: ${lines.map(({ name, amount }) => lines.length > 1 || name !== 'Everyone' ? `${name} ${money(amount)}` : money(amount)).join(', ')}`]
}

function balanceMessage({ who, ...message }: Message & { who: CopyBalances }): string {
  const { event, people, board, detailed, given } = message
  const money = (amount: number) => formatMoney(amount, event.currency)
  const rounded = (amount: number) => money(applyRounding(amount, event.rounding_mode, 'COLLECT'))
  const groups = groupByBalance(event, people, board)
  const total = (list: Balance[], key: 'amount' | 'gotBack' | 'toReturn' = 'amount') => list.reduce((sum, person) => sum + person[key], 0)
  const list = (...parts: (string | false)[]) => parts.filter(Boolean).join(', ')

  const LINES: Record<CopyBalances, (person: Balance) => string> = {
    OWES: ({ amount }) => `${money(amount)} 🚨`,
    GETS_BACK: ({ amount }) => `${money(amount)} ✅`,
    GOT_BACK: ({ gotBack, label, amount }) => list(`${money(gotBack)} ✅`, label === 'Gets back' && `${money(amount)} more to give`, label === 'Owes' && `${money(amount)} left to pay 🚨`),
    HOLDS: ({ toReturn, label, amount }) => list(`${money(toReturn)} 💼`, label === 'Owes' && `${money(amount)} left to pay 🚨`),
    BALANCES: ({ label, amount, gotBack, toReturn }) => {
      const returns = !!given && toReturn > 0 && `${money(toReturn)} to return 💼`
      if (label === 'Owes') return list(`${money(amount)} left to pay 🚨`, returns)
      if (label === 'Gets back') return `gets back ${money(amount)} ✅`
      return returns || list(gotBack > 0 && `got back ${money(gotBack)}`, 'settled ✅')
    },
  }
  // Each line adds up to the amount beside the name.
  const own = ({ paid, gotBack, needed, share }: Balance) => list(`Paid ${rounded(paid)}`, gotBack > 0 && `got back ${money(gotBack)}`, needed > share ? `amount per head ${rounded(needed)}` : `share ${rounded(share)}`)
  const details = (person: Balance) => who === 'HOLDS'
    ? [`    • ${list(`Got ${money(person.given)}`, person.returned > 0 && `returned ${money(person.returned)}`, `spent ${money(person.spent)}`, `has ${money(person.holding)}`)}`,
      ...(person.holding > person.toReturn ? [`    • ${money(person.holding - person.toReturn)} of it is theirs, they paid that extra`] : [])]
    : [`    • ${list(own(person), !!given && who === 'BALANCES' && person.toReturn > 0 && `has ${money(person.holding)} of the event`)}`]

  const [toPay, toGive] = [`*Total left to pay: ${money(total(groups.OWES))}*`, `*Total to give back: ${money(total(groups.GETS_BACK))}*`]
  const holders = message.sponsors ? groups.HOLDS : groups.HOLDS.filter(({ id }) => people.some(person => person.id === id))
  const after = board.leftAfter
  const TOTALS: Record<CopyBalances, (string | false)[]> = {
    OWES: [toPay],
    GETS_BACK: [toGive],
    GOT_BACK: [`*Total given back: ${money(total(groups.GOT_BACK, 'gotBack'))}*`, groups.GETS_BACK.length > 0 && `*Still to give back: ${money(total(groups.GETS_BACK))}*`],
    HOLDS: [`*Total to return: ${money(total(groups.HOLDS, 'toReturn'))}*`],
    BALANCES: [
      toPay, toGive, !!given && holders.length > 0 && `*Total to return: ${money(total(holders, 'toReturn'))}*`,
      // Without the money people have, this would not add up for the reader.
      after !== 0 && (!!given || !groups.HOLDS.length) && (after > 0 ? `*Left for the event after that: ${money(after)}*` : `*Still missing after that: ${money(-after)}*`),
    ],
  }
  return [
    BALANCE_TITLE[who], ...basisLine(event, board, money), LINE,
    ...groups[who].flatMap((person, index) => [`${index + 1}. ${person.name} - ${LINES[who](person)}`, ...(detailed ? details(person) : [])]),
    LINE,
    ...(who === 'BALANCES' ? sponsorLines(message, money) : []),
    ...TOTALS[who].filter(line => !!line), LINE,
  ].join('\n')
}

function paymentMessage({ who, ...message }: Message & { who: CopyPayments }): string {
  const { event, people, board, detailed, sponsors } = message
  const money = (amount: number) => formatMoney(amount, event.currency)
  const groups = groupByPaid(people, board)
  const status = (paid: number, left: number) => left > 0 ? ` - ${paid > 0 ? `${money(paid)}, ` : ''}${money(left)} left 🚨` : paid > 0 ? ` - ${money(paid)}✅` : ' 🚨'
  const names = groups[who].flatMap(({ id, name, paid, left }, index) => [
    `${index + 1}. ${name}${status(paid, left)}`,
    ...(detailed ? paymentLines(event, id, money) : []),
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
