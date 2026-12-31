import { format } from 'date-fns'
import { fromDateOnly, toDateOnly } from './dates'
import type { Category, Expense, ExpenseShare, PayerShare, TripDetails } from '@/types/trip'

export type ExpenseStatus = 'ALL' | 'PAID' | 'ESTIMATED'
/** An empty text means the filter is not used. */
export interface ExpenseFilters {
  search: string
  status: ExpenseStatus
  /** A category id, or NO_CATEGORY. */
  category: string
  /** A member id, or WALLET. */
  paidBy: string
  /** A member who has a share in the expense. */
  includes: string
  from: string
  to: string
}
export const NO_CATEGORY = 'NONE'
export const WALLET = 'WALLET'
export const NO_FILTERS: ExpenseFilters = { search: '', status: 'ALL', category: '', paidBy: '', includes: '', from: '', to: '' }

export const SORTS = [
  { id: 'DATE_DESC', label: 'Newest day first' },
  { id: 'DATE_ASC', label: 'Oldest day first' },
  { id: 'ADDED_DESC', label: 'Last added first' },
  { id: 'AMOUNT_DESC', label: 'Highest amount first' },
  { id: 'AMOUNT_ASC', label: 'Lowest amount first' },
] as const
export type ExpenseSort = typeof SORTS[number]['id']

type Event = Pick<TripDetails, 'trip_members' | 'expense_categories'>

export const isEstimated = (expense: Pick<Expense, 'is_paid'>) => expense.is_paid === false
export const totalOf = (expenses: Pick<Expense, 'amount_paise'>[]) => expenses.reduce((sum, expense) => sum + expense.amount_paise, 0)

/** Every expense that counts. Older versions could void one instead of deleting it. */
export const activeExpenses = (expenses: Expense[]) => expenses.filter(expense => expense.status !== 'VOIDED')

/** The people who are saved as payers, or nobody when the shared wallet paid. To show or count who paid, use `buyersOf`. Older expenses name one payer on the expense itself. */
export function payersOf(expense: Pick<Expense, 'payment_source' | 'expense_payers' | 'paid_by_member_id' | 'amount_paise'>): PayerShare[] {
  if (expense.payment_source === 'TRIP_WALLET') return []
  if (expense.expense_payers?.length) return expense.expense_payers
  return expense.paid_by_member_id ? [{ member_id: expense.paid_by_member_id, amount_paise: expense.amount_paise }] : []
}

/** The person whose given money paid for all of a wallet expense. */
export const holderOf = (expense: Pick<Expense, 'payment_source' | 'cash_member_id'>): string | undefined =>
  (expense.payment_source === 'TRIP_WALLET' && expense.cash_member_id) || undefined

/** What one person paid: with wallet money they were given, and from their own pocket. */
export interface Payment extends ExpenseShare { given: number; own: number }

/** Everyone who paid, also with wallet money they were given. Nobody when it came straight from the shared wallet. */
export function buyersOf(expense: Pick<Expense, 'payment_source' | 'expense_payers' | 'paid_by_member_id' | 'amount_paise' | 'cash_member_id'>): Payment[] {
  const holder = holderOf(expense)
  if (holder) return [{ member_id: holder, amount_paise: expense.amount_paise, given: expense.amount_paise, own: 0 }]
  return payersOf(expense).map(({ member_id, amount_paise, given_paise: given = 0 }) => ({ member_id, amount_paise, given, own: amount_paise - given }))
}

export function filterExpenses(expenses: Expense[], filters: ExpenseFilters, event: Event): Expense[] {
  const search = filters.search.trim().toLowerCase()
  return expenses.filter(expense => {
    const day = expense.expense_date.slice(0, 10)
    const payers = buyersOf(expense)
    const byWallet = !payers.length
    if (filters.status !== 'ALL' && isEstimated(expense) !== (filters.status === 'ESTIMATED')) return false
    if (filters.category && (expense.category_id || NO_CATEGORY) !== filters.category) return false
    if (filters.paidBy && !(filters.paidBy === WALLET ? byWallet : payers.some(payer => payer.member_id === filters.paidBy))) return false
    if (filters.includes && !expense.expense_splits?.some(split => split.member_id === filters.includes)) return false
    if ((filters.from && day < filters.from) || (filters.to && day > filters.to)) return false
    if (!search) return true
    return [
      expense.title, expense.note, byWallet && 'Shared wallet', expense.amount_paise / 100,
      event.expense_categories.find(category => category.id === expense.category_id)?.name,
      ...payers.map(payer => event.trip_members.find(member => member.id === payer.member_id)?.name),
    ].filter(Boolean).join(' ').toLowerCase().includes(search)
  })
}

export function sortExpenses(expenses: Expense[], sort: ExpenseSort): Expense[] {
  const day = (a: Expense, b: Expense) => a.expense_date.slice(0, 10).localeCompare(b.expense_date.slice(0, 10))
  const added = (a: Expense, b: Expense) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  // Equal days and amounts are decided by when the expense was added, so the order never jumps.
  const compare: Record<ExpenseSort, (a: Expense, b: Expense) => number> = {
    DATE_DESC: (a, b) => day(b, a) || added(b, a),
    DATE_ASC: (a, b) => day(a, b) || added(a, b),
    ADDED_DESC: (a, b) => added(b, a),
    AMOUNT_DESC: (a, b) => b.amount_paise - a.amount_paise || added(b, a),
    AMOUNT_ASC: (a, b) => a.amount_paise - b.amount_paise || added(b, a),
  }
  return [...expenses].sort(compare[sort])
}

export interface ExpenseGroup { day: string | null; expenses: Expense[] }

/** One group for each day when sorted by day. Other orders mix the days, so they stay one plain list. */
export function groupExpenses(sorted: Expense[], sort: ExpenseSort): ExpenseGroup[] {
  if (sort !== 'DATE_DESC' && sort !== 'DATE_ASC') return [{ day: null, expenses: sorted }]
  const groups = new Map<string, Expense[]>()
  for (const expense of sorted) {
    const day = expense.expense_date.slice(0, 10)
    groups.set(day, [...(groups.get(day) || []), expense])
  }
  return [...groups].map(([day, expenses]) => ({ day, expenses }))
}

export function dayLabel(day: string, now = new Date()): string {
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (day === toDateOnly(now)) return 'Today'
  if (day === toDateOnly(yesterday)) return 'Yesterday'
  const date = fromDateOnly(day)
  return format(date, date.getFullYear() === now.getFullYear() ? 'EEE, d MMM' : 'EEE, d MMM yyyy')
}

export interface CategorySummary { id: string; name: string; color: string | null; spent: number; estimated: number; budget: number }

/** What was spent and planned. The budget counts only the categories that have one. */
export function summarizeExpenses(expenses: Expense[], categories: Category[]) {
  const paid = expenses.filter(expense => !isEstimated(expense))
  const known = new Set(categories.map(category => category.id))
  const summary = (id: string, name: string, color: string | null, budget: number, matches: (expense: Expense) => boolean): CategorySummary =>
    ({ id, name, color, budget, spent: totalOf(paid.filter(matches)), estimated: totalOf(expenses.filter(expense => isEstimated(expense) && matches(expense))) })
  const list = [
    ...categories.map(category => summary(category.id, category.name, category.color, category.estimated_amount_paise || 0, expense => expense.category_id === category.id)),
    summary(NO_CATEGORY, 'No category', null, 0, expense => !expense.category_id || !known.has(expense.category_id)),
  ].filter(category => category.spent || category.estimated || category.budget)
  const budgeted = list.filter(category => category.budget > 0)
  return {
    spent: totalOf(paid),
    estimated: totalOf(expenses) - totalOf(paid),
    budget: budgeted.reduce((sum, category) => sum + category.budget, 0),
    budgetSpent: budgeted.reduce((sum, category) => sum + category.spent, 0),
    categories: list,
  }
}

export interface FilterChip { key: keyof ExpenseFilters; label: string }

/** The filters in use, in words. Searching is not one of them: its text is already in the search box. */
export function filterChips(filters: ExpenseFilters, event: Event): FilterChip[] {
  const person = (id: string) => event.trip_members.find(member => member.id === id)?.name || ''
  const date = (day: string) => format(fromDateOnly(day), 'd MMM yyyy')
  const chips: (FilterChip | false)[] = [
    filters.status !== 'ALL' && { key: 'status', label: filters.status === 'PAID' ? 'Paid' : 'Estimated' },
    !!filters.category && { key: 'category', label: event.expense_categories.find(category => category.id === filters.category)?.name || 'No category' },
    !!filters.paidBy && { key: 'paidBy', label: filters.paidBy === WALLET ? 'Paid by shared wallet' : `Paid by ${person(filters.paidBy)}` },
    !!filters.includes && { key: 'includes', label: `Includes ${person(filters.includes)}` },
    !!filters.from && { key: 'from', label: `From ${date(filters.from)}` },
    !!filters.to && { key: 'to', label: `Until ${date(filters.to)}` },
  ]
  return chips.filter(chip => chip !== false)
}

/** Drops a filter for a category or person that is no longer in the event, because it would hide everything. */
export function validFilters(filters: ExpenseFilters, event: Event): ExpenseFilters {
  const category = filters.category === NO_CATEGORY || event.expense_categories.some(item => item.id === filters.category)
  const isMember = (id: string) => event.trip_members.some(member => member.id === id)
  return {
    ...filters,
    category: category ? filters.category : '',
    paidBy: filters.paidBy === WALLET || isMember(filters.paidBy) ? filters.paidBy : '',
    includes: isMember(filters.includes) ? filters.includes : '',
  }
}

const FILTERS = 'expense-filters:'
const PLACE = 'expense-place:'
const SORT = 'expense-sort'
const isDay = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(fromDateOnly(value).getTime())

/** Filters last until the app is closed, so they are still there after editing an expense. */
export function savedFilters(tripId: string): ExpenseFilters {
  let saved: Partial<Record<keyof ExpenseFilters, unknown>> | null = null
  try { saved = JSON.parse(sessionStorage.getItem(FILTERS + tripId) || 'null') } catch { /* Not readable: start without filters. */ }
  const text = (value: unknown) => typeof value === 'string' ? value : ''
  return {
    search: text(saved?.search),
    status: saved?.status === 'PAID' || saved?.status === 'ESTIMATED' ? saved.status : 'ALL',
    category: text(saved?.category), paidBy: text(saved?.paidBy), includes: text(saved?.includes),
    from: isDay(saved?.from) ? text(saved?.from) : '', to: isDay(saved?.to) ? text(saved?.to) : '',
  }
}
export const saveFilters = (tripId: string, filters: ExpenseFilters) => sessionStorage.setItem(FILTERS + tripId, JSON.stringify(filters))

export const savedSort = (): ExpenseSort => SORTS.find(sort => sort.id === localStorage.getItem(SORT))?.id || 'DATE_DESC'
export const saveSort = (sort: ExpenseSort) => localStorage.setItem(SORT, sort)

/** The expense that was open when the person left to edit it or read its history. */
export const savedPlace = (tripId: string) => sessionStorage.getItem(PLACE + tripId)
export const savePlace = (tripId: string, expenseId: string) => sessionStorage.setItem(PLACE + tripId, expenseId)
export const clearPlace = (tripId: string) => sessionStorage.removeItem(PLACE + tripId)
