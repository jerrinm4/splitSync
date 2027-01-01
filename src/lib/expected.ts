import { describeAmount, type BalanceText } from './balance-text'
import { inWallet, NO_MONEY, personWallets, type PersonWallet } from './cash'
import { applyRounding } from './money'
import { isSponsor } from './sponsors'
import type { Category, Expense, MemberGroup, TripDetails } from '@/types/trip'

/** What one person should pay, and how far they are. A target only: it never changes a balance. */
export interface Expected {
  group?: MemberGroup
  expected: number
  paid: number
  left: number
  /** Paid above the expected amount and their share of the costs. */
  extra: number
}

type Event = Pick<TripDetails, 'trip_members' | 'trip_member_groups'> & { per_head_paise?: number | null; closed_at?: string | null }

export const hasAmount = (group: Pick<MemberGroup, 'amount_paise'>) => (group.amount_paise || 0) > 0

/** Oldest first. Two co-admins can put one person in two groups at the same time, and then the older group counts. */
export const groupsWithAmount = (groups: MemberGroup[] | undefined) =>
  (groups || []).filter(hasAmount).sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))

/** The one group whose amount this person pays. */
export const amountGroupOf = (groups: MemberGroup[] | undefined, memberId: string) =>
  groupsWithAmount(groups).find(group => group.member_ids.includes(memberId))

/** True when people have an amount to pay that was set, for everyone or for a group. In a closed event only the actual cost counts. */
export const hasPerHead = (event: Pick<Event, 'trip_member_groups' | 'per_head_paise' | 'closed_at'>) => !event.closed_at && (!!event.per_head_paise || groupsWithAmount(event.trip_member_groups).length > 0)

/** Only people who have an amount to pay are listed. Disabled members and sponsors are not asked to pay. */
export function expectedByMember(event: Event, wallets: Record<string, PersonWallet>): Record<string, Expected> {
  const result: Record<string, Expected> = {}
  if (!hasPerHead(event)) return result
  const groups = groupsWithAmount(event.trip_member_groups)
  for (const member of event.trip_members) {
    const { id, status } = member
    if (status === 'INACTIVE' || isSponsor(member)) continue
    const group = groups.find(item => item.member_ids.includes(id))
    const expected = group?.amount_paise || event.per_head_paise || 0
    if (expected <= 0) continue
    const { putIn: paid, share } = wallets[id] || NO_MONEY
    result[id] = { group, expected, paid, left: Math.max(expected - paid, 0), extra: Math.max(paid - Math.max(expected, share), 0) }
  }
  return result
}

export interface CollectionLine { id: string; name: string; amount: number; people: number; expected: number; left: number }

/** Totals for the event. Money above the expected amount does not cover for someone else. */
export function collectionTotals(event: Event, wallets: Record<string, PersonWallet>) {
  const all = Object.values(expectedByMember(event, wallets))
  const line = (id: string, name: string, amount: number, list: Expected[]): CollectionLine => ({
    id, name, amount, people: list.length, expected: list.reduce((sum, item) => sum + item.expected, 0), left: list.reduce((sum, item) => sum + item.left, 0),
  })
  const groups = event.closed_at ? [] : groupsWithAmount(event.trip_member_groups)
  const lines = groups.map(group => line(group.id, group.name, group.amount_paise || 0, all.filter(item => item.group?.id === group.id)))
  if (event.per_head_paise && !event.closed_at) lines.push(line('others', groups.length ? 'Everyone else' : 'Everyone', event.per_head_paise, all.filter(item => !item.group)))
  const { expected, left } = line('', '', 0, all)
  return { expected, left, collected: expected - left, lines }
}

/**
 * What each person should have put in by now.
 * PER_HEAD: the amount that was set for them, or their share when the costs are higher. For during the event, so money paid in advance is not money to give back.
 * ACTUAL: only their share of what was really spent. For the end, to give back what is left over.
 */
export type MoneyView = 'PER_HEAD' | 'ACTUAL'

export interface Position extends BalanceText {
  /** What they should have put in. */
  needed: number
  toPay: number
  /** Still to give them. Money they already have in hand is not given twice. */
  toGive: number
  /** Of the money in hand, what is not theirs to keep: to spend for the event, or to return. */
  toReturn: number
  /** Everything in hand of someone who still has money to spend or return. Zero for someone who only got their own money back. */
  holding: number
  settle: Settlement
}

/** What clears one person completely: all given money that is left comes back, and their own money is evened out. */
export interface Settlement {
  given: number
  /** Own money they still have to put in. */
  pay: number
  /** Own money they paid extra. */
  back: number
  /** What they hand over after all of that. Below zero for what they get. */
  net: number
}

/** Nothing to pay, nothing to get, and no money of the event in their hands. */
export const isSettled = ({ label, toReturn }: Position) => label === 'Settled' && toReturn === 0

/** SETTLE: given money and own money in one step. COLLECT and GIVE_BACK: only own money, so one entry is enough. */
export type SettleStep = 'SETTLE' | 'COLLECT' | 'GIVE_BACK'
export function settleStep({ settle: { given, pay, back } }: Position, can: { add: boolean; withdraw: boolean }): SettleStep | undefined {
  if (given > 0) return can.add && (back === 0 || can.withdraw) ? 'SETTLE' : undefined
  if (pay > 0) return can.add ? 'COLLECT' : undefined
  return back > 0 && can.withdraw ? 'GIVE_BACK' : undefined
}

/** Which people a tile of the board is about. */
export type BoardFilter = 'COLLECT' | 'GIVE' | 'HOLDING'
export const FILTERS: Record<BoardFilter, (position: Position) => boolean> = {
  COLLECT: ({ label }) => label === 'Owes', GIVE: ({ label }) => label === 'Gets back', HOLDING: ({ holding }) => holding > 0,
}

export interface Tile { people: number; amount: number }
export interface MoneyBoard {
  view: MoneyView
  wallets: Record<string, PersonWallet>
  expected: Record<string, Expected>
  /** Also for sponsors, who can have wallet money in hand like anyone else. */
  positions: Record<string, Position>
  toCollect: Tile
  toGive: Tile
  settled: number
  inWallet: number
  withPeople: Tile
  /** What the event has when everyone has settled. */
  leftAfter: number
}

/** Who still has to pay, who gets money, and where the money is. The amounts are rounded like they are shown, so the totals add up on the screen. */
export function moneyBoard(event: Event & Pick<TripDetails, 'expenses' | 'fund_transactions' | 'cash_handovers' | 'person_money' | 'rounding_mode'>, view: MoneyView): MoneyBoard {
  const wallets = personWallets(event)
  const expected = expectedByMember(event, wallets)
  const now = inWallet(event)
  const board: MoneyBoard = {
    view, wallets, expected, positions: {}, settled: 0, inWallet: now, leftAfter: now,
    toCollect: { people: 0, amount: 0 }, toGive: { people: 0, amount: 0 }, withPeople: { people: 0, amount: 0 },
  }
  const count = (tile: Tile, amount: number) => { tile.people += 1; tile.amount += amount }
  for (const member of event.trip_members) {
    const { putIn, share, inHand } = wallets[member.id]!
    const needed = Math.max(share, view === 'PER_HEAD' ? expected[member.id]?.expected || 0 : 0)
    const above = Math.max(putIn - needed, 0)
    const [toPay, toGive, toReturn] = [Math.max(needed - putIn, 0), Math.max(above - inHand, 0), Math.max(inHand - above, 0)]
    const text = describeAmount(toPay, toGive, event.rounding_mode)
    const holding = toReturn > 0 ? inHand : 0
    const [pay, back] = [applyRounding(toPay, event.rounding_mode, 'COLLECT'), applyRounding(above, event.rounding_mode, 'RETURN')]
    const position = board.positions[member.id] = { needed, toPay, toGive, toReturn, holding, settle: { given: inHand, pay, back, net: inHand + pay - back }, ...text }
    if (holding > 0) count(board.withPeople, holding)
    // What a sponsor gave stays with the event.
    board.leftAfter += isSponsor(member) ? toReturn : position.settle.net
    if (isSponsor(member)) continue
    if (isSettled(position)) board.settled += 1
    if (text.label !== 'Settled') count(text.label === 'Owes' ? board.toCollect : board.toGive, text.amount)
  }
  return board
}

/** What the event will probably cost: for each category its budget, or what is spent and planned when that is more, plus everything without a category. */
export function expectedCost(expenses: Pick<Expense, 'category_id' | 'amount_paise'>[], categories: Pick<Category, 'id' | 'estimated_amount_paise'>[]): number {
  const known = new Set(categories.map(category => category.id))
  const sum = (matches: (categoryId: string | null) => boolean) => expenses.reduce((total, expense) => total + (matches(expense.category_id) ? expense.amount_paise : 0), 0)
  return categories.reduce((total, { id, estimated_amount_paise: budget }) => total + Math.max(sum(categoryId => categoryId === id), budget || 0), sum(categoryId => !categoryId || !known.has(categoryId)))
}

/** The changes that take these people out of every other group with an amount, so each person has one amount. */
export function moveOutOfOtherGroups(groups: MemberGroup[], memberIds: string[], keepId?: string) {
  return groups.filter(group => group.id !== keepId && hasAmount(group) && group.member_ids.some(id => memberIds.includes(id)))
    .map(group => ({ groupId: group.id, memberIds: group.member_ids.filter(id => !memberIds.includes(id)) }))
}
