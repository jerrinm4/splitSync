import { format } from 'date-fns'
import { NO_MONEY, type PersonWallet } from './cash'
import { amountGroupOf, groupsWithAmount, isSettled, moneyBoard, type MoneyBoard } from './expected'
import { activeExpenses, isEstimated, totalOf } from './expense-list'
import { peopleOf, sponsorGave, sponsorsOf } from './sponsors'
import type { Expense, TripDetails, TripMember } from '@/types/trip'

export const closedText = (closedAt: string) => `Closed on ${format(new Date(closedAt), 'd MMM yyyy')}`

/** More different shares than this in one group are shown as one line with the lowest and the highest. */
const MOST_LINES = 3
/** More groups than this do not fit beside each other on a phone. */
const MOST_COLUMNS = 3

const sum = <T>(list: T[], amountOf: (item: T) => number) => list.reduce((total, item) => total + amountOf(item), 0)
const average = <T>(list: T[], amountOf: (item: T) => number) => Math.round(sum(list, amountOf) / list.length)
const byName = (a: TripMember, b: TripMember) => a.name.localeCompare(b.name)
const paidOf = (event: Pick<TripDetails, 'expenses'>) => activeExpenses(event.expenses).filter(expense => !isEstimated(expense))

/** People who have the same share, apart from the paise that an equal split leaves over. So each amount is the average of theirs. */
export interface CostLine { id: string; /** The group, or empty when there is no name for these people. */ name: string; people: TripMember[]; costs: number; sponsored: number; share: number; /** Only different from `share` when the line is about people with different shares. */ lowest: number; highest: number }

type Event = Pick<TripDetails, 'trip_members' | 'trip_member_groups' | 'expenses'>

/** What each person has to pay for, group by group. `without` leaves one person out. */
export function costLines(event: Event, wallets: Record<string, PersonWallet>, without?: string): CostLine[] {
  const walletOf = ({ id }: TripMember) => wallets[id] || NO_MONEY
  const people = peopleOf(event).filter(member => member.id !== without && walletOf(member).costs > 0)
  const groups = groupsWithAmount(event.trip_member_groups)
  const spare = paidOf(event).length + 1
  const lineOf = (id: string, name: string, list: TripMember[]): CostLine => {
    const shares = list.map(member => walletOf(member).share)
    return {
      id, name, people: [...list].sort(byName), costs: average(list, member => walletOf(member).costs), sponsored: average(list, member => walletOf(member).sponsored),
      share: average(list, member => walletOf(member).share), lowest: Math.min(...shares), highest: Math.max(...shares),
    }
  }
  return [...groups, undefined].flatMap(group => {
    const list = people.filter(member => amountGroupOf(groups, member.id)?.id === group?.id).sort((a, b) => walletOf(b).costs - walletOf(a).costs)
    if (!list.length) return []
    const equal: TripMember[][] = []
    for (const member of list) {
      const last = equal.at(-1)
      if (last && walletOf(last[0]!).costs - walletOf(member).costs <= spare) last.push(member)
      else equal.push([member])
    }
    const id = group?.id || 'others'
    const name = group?.name || (groups.length ? 'Everyone else' : equal.length === 1 && list.length === people.length ? 'Everyone' : '')
    if (equal.length > MOST_LINES) return [lineOf(id, name, list)]
    // The share most of them have comes first.
    return equal.sort((a, b) => b.length - a.length).map((part, index) => lineOf(index ? `${id}-${index}` : id, name, part))
  })
}

/** People who put in the same and have the same left to pay. */
export interface CollectLine { id: string; name: string; people: TripMember[]; putIn: number; share: number; /** Before rounding. */ exact: number; amount: number }
export interface GiveLine { member: TripMember; putIn: number; share: number; /** Money they already have in hand that is theirs to keep. */ kept: number; exact: number; amount: number }
export interface HoldLine { member: TripMember; given: number; spent: number; returned: number; inHand: number; /** Without what is theirs to keep. */ toReturn: number; /** What they really return when they are settled, with their own money rounded. */ amount: number }
export interface ResultRow { people: number; exact: number; amount: number }

export interface ClosingSheet {
  board: MoneyBoard
  expenses: number
  spent: number
  people: number
  settled: number
  /** What sponsors gave, and how much of it pays for costs. */
  sponsorMoney: number
  sponsorUsed: number
  result: { wallet: number; collect: ResultRow; hold: ResultRow; give: ResultRow; left: { exact: number; amount: number } }
  /** What the wallet misses to give everyone their money back now. */
  missing: number
  costs: CostLine[]
  collect: CollectLine[]
  give: GiveLine[]
  hold: HoldLine[]
  done: GiveLine[]
  sponsors: { member: TripMember; gave: number }[]
  /** People who did not take part: no costs, and maybe a sponsor now. */
  absent: TripMember[]
  /** How the costs grew. `shares` is what one person of each column had to pay for by the end of that day. */
  columns: string[]
  days: { day: string; spent: number; shares: number[] }[]
  checks: { planned: { count: number; amount: number }; /** Paid, but in nobody's share. */ unshared: number }
}

const shareIn = (expense: Expense, memberId: string) => expense.expense_splits?.find(split => split.member_id === memberId)?.amount_paise || 0

/** Everything for the end of an event: what it cost, who pays, who gets money, and that it adds up. Always by the actual cost. */
export function closingSheet(trip: TripDetails): ClosingSheet {
  const board = moneyBoard(trip, 'ACTUAL')
  const { wallets, positions } = board
  const paid = paidOf(trip)
  const planned = activeExpenses(trip.expenses).filter(isEstimated)
  const spent = totalOf(paid)
  const people = peopleOf(trip).sort(byName)
  const sponsors = sponsorsOf(trip).sort(byName).map(member => ({ member, gave: Math.max(sponsorGave(wallets[member.id]!), 0) }))
  const sponsorMoney = sum(sponsors, ({ gave }) => gave)
  const sponsorUsed = sum(people, ({ id }) => wallets[id]!.sponsored)

  const collectExact = sum(people, ({ id }) => positions[id]!.toPay)
  const giveExact = sum(people, ({ id }) => positions[id]!.toGive)
  const holders = trip.trip_members.filter(({ id }) => positions[id]!.toReturn > 0).sort(byName)
  const holdExact = sum(holders, ({ id }) => positions[id]!.toReturn)
  const result = {
    wallet: board.inWallet,
    collect: { people: board.toCollect.people, exact: collectExact, amount: board.toCollect.amount },
    // What is left of the rounded amounts, so this column always adds up.
    hold: { people: holders.length, exact: holdExact, amount: board.leftAfter - board.inWallet - board.toCollect.amount + board.toGive.amount },
    give: { people: board.toGive.people, exact: giveExact, amount: board.toGive.amount },
    left: { exact: board.inWallet + collectExact + holdExact - giveExact, amount: board.leftAfter },
  }

  const costs = costLines(trip, wallets)
  const groups = groupsWithAmount(trip.trip_member_groups)
  const same = new Map<string, TripMember[]>()
  for (const member of people) {
    if (positions[member.id]!.label !== 'Owes') continue
    const key = [amountGroupOf(groups, member.id)?.id || 'others', wallets[member.id]!.putIn, positions[member.id]!.amount].join()
    same.set(key, [...(same.get(key) || []), member])
  }
  const order = (member: TripMember) => { const at = groups.findIndex(({ id }) => id === amountGroupOf(groups, member.id)?.id); return at < 0 ? groups.length : at }
  const collect = [...same].map(([id, list]): CollectLine => ({
    id, people: list, name: amountGroupOf(groups, list[0]!.id)?.name || (groups.length ? 'Everyone else' : ''), putIn: wallets[list[0]!.id]!.putIn,
    share: average(list, member => wallets[member.id]!.share), exact: average(list, member => positions[member.id]!.toPay), amount: positions[list[0]!.id]!.amount,
  })).sort((a, b) => order(a.people[0]!) - order(b.people[0]!) || b.people.length - a.people.length || b.amount - a.amount)

  const giveLine = (member: TripMember): GiveLine => {
    const [{ putIn, share, inHand }, { toGive, toReturn, label, amount }] = [wallets[member.id]!, positions[member.id]!]
    return { member, putIn, share, kept: inHand - toReturn, exact: toGive, amount: label === 'Gets back' ? amount : 0 }
  }
  const isAbsent = (member: TripMember) => member.status === 'INACTIVE' && wallets[member.id]!.costs === 0

  // One person stands for each group: someone with the share most of the group has.
  const main = costs.filter(({ id }, index) => costs.findIndex(line => line.id.replace(/-\d$/, '') === id.replace(/-\d$/, '')) === index)
  const shown = main.length <= MOST_COLUMNS ? main : []
  const soFar = shown.map(() => 0)
  const days = [...new Set(paid.map(expense => expense.expense_date.slice(0, 10)))].sort().map(day => {
    const list = paid.filter(expense => expense.expense_date.slice(0, 10) === day)
    shown.forEach(({ people: [person] }, index) => { soFar[index]! += sum(list, expense => shareIn(expense, person!.id)) })
    return { day, spent: totalOf(list), shares: [...soFar] }
  })

  return {
    board, expenses: paid.length, spent, people: people.length, settled: board.settled, sponsorMoney, sponsorUsed, result, missing: Math.max(result.give.amount - Math.max(board.inWallet, 0), 0), costs, collect, sponsors,
    give: people.filter(({ id }) => positions[id]!.label === 'Gets back').map(giveLine).sort((a, b) => b.amount - a.amount),
    hold: holders.map(member => { const { given, spent, over, returned, inHand } = wallets[member.id]!; return { member, given, spent: spent - over, returned, inHand, toReturn: positions[member.id]!.toReturn, amount: positions[member.id]!.settle.given - positions[member.id]!.settle.back } }),
    done: people.filter(member => isSettled(positions[member.id]!) && !isAbsent(member)).map(giveLine),
    absent: trip.trip_members.filter(isAbsent).sort(byName),
    columns: shown.map(({ name }) => name || 'Each person'), days,
    checks: { planned: { count: planned.length, amount: totalOf(planned) }, unshared: spent - sum(people, ({ id }) => wallets[id]!.costs) },
  }
}

/** True when what is left at the end is only sponsor money that nobody needed. Anything else means that something is missing. */
export const addsUp = ({ result, sponsorMoney, sponsorUsed }: ClosingSheet) => result.left.exact === sponsorMoney - sponsorUsed

/** What each other person pays, one line for each group, to compare before and after a change. */
export const sharesWithout = (trip: TripDetails, memberId: string) =>
  costLines(trip, moneyBoard(trip, 'ACTUAL').wallets, memberId).filter(({ id }) => !/-\d$/.test(id)).map(({ id, name, share }) => ({ id, name, share }))
