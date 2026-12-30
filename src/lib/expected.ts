import type { Balance } from './balances'
import type { Category, Expense, MemberGroup, TripDetails } from '@/types/trip'

/** What one person should pay, and how far they are. A target only: it never changes a balance. */
export interface Expected { group?: MemberGroup; expected: number; paid: number; left: number }

type Event = Pick<TripDetails, 'trip_members' | 'trip_member_groups'> & { per_head_paise?: number | null }

export const hasAmount = (group: Pick<MemberGroup, 'amount_paise'>) => (group.amount_paise || 0) > 0

/** Oldest first. Two co-admins can put one person in two groups at the same time, and then the older group counts. */
export const groupsWithAmount = (groups: MemberGroup[] | undefined) =>
  (groups || []).filter(hasAmount).sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))

/** The one group whose amount this person pays. */
export const amountGroupOf = (groups: MemberGroup[] | undefined, memberId: string) =>
  groupsWithAmount(groups).find(group => group.member_ids.includes(memberId))

/** Money this person has put in, through the wallet or by paying an expense. */
export const paidBy = (balance: Balance | undefined) => (balance?.totalPaid || 0) + (balance?.walletContribution || 0)

/** Only people who have an amount to pay are listed. Disabled members are not asked to pay. */
export function expectedByMember(event: Event, balances: Record<string, Balance>): Record<string, Expected> {
  const groups = groupsWithAmount(event.trip_member_groups)
  const result: Record<string, Expected> = {}
  for (const { id, status } of event.trip_members) {
    if (status === 'INACTIVE') continue
    const group = groups.find(item => item.member_ids.includes(id))
    const expected = group?.amount_paise || event.per_head_paise || 0
    if (expected <= 0) continue
    const paid = paidBy(balances[id])
    result[id] = { group, expected, paid, left: Math.max(expected - paid, 0) }
  }
  return result
}

export interface CollectionLine { id: string; name: string; amount: number; people: number; expected: number; left: number }

/** Totals for the event. Money above the expected amount does not cover for someone else. */
export function collectionTotals(event: Event, balances: Record<string, Balance>) {
  const all = Object.values(expectedByMember(event, balances))
  const line = (id: string, name: string, amount: number, list: Expected[]): CollectionLine => ({
    id, name, amount, people: list.length, expected: list.reduce((sum, item) => sum + item.expected, 0), left: list.reduce((sum, item) => sum + item.left, 0),
  })
  const groups = groupsWithAmount(event.trip_member_groups)
  const lines = groups.map(group => line(group.id, group.name, group.amount_paise || 0, all.filter(item => item.group?.id === group.id)))
  if (event.per_head_paise) lines.push(line('others', groups.length ? 'Everyone else' : 'Everyone', event.per_head_paise, all.filter(item => !item.group)))
  const { expected, left } = line('', '', 0, all)
  return { expected, left, collected: expected - left, lines }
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
