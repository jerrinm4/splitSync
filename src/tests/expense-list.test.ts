import { beforeEach, describe, expect, it } from 'vitest'
import { sampleTrip } from '../../e2e/fixtures'
import { currentFields } from '../features/expenses/hooks/useExpenses'
import {
  clearPlace, dayLabel, filterChips, filterExpenses, groupExpenses, NO_CATEGORY, NO_FILTERS, payersOf, savedFilters, savedPlace, savedSort,
  saveFilters, savePlace, saveSort, sortExpenses, summarizeExpenses, validFilters, WALLET, type ExpenseFilters,
} from '../lib/expense-list'
import type { Expense } from '../types/trip'

// Villa (21st, paid by Aarav and Maya), dinner (22nd, wallet), transfers (23rd, wallet), boat trip (24th, estimated).
const [villa, dinner, transfers, boat] = sampleTrip.expenses as [Expense, Expense, Expense, Expense]
const [aarav, maya, neha] = sampleTrip.trip_members.map(member => member.id) as [string, string, string]
const [stay, food, travel] = sampleTrip.expense_categories.map(category => category.id) as [string, string, string]
const names = (filters: Partial<ExpenseFilters>, expenses = sampleTrip.expenses) =>
  filterExpenses(expenses, { ...NO_FILTERS, ...filters }, sampleTrip).map(expense => expense.title)

describe('filtering expenses', () => {
  it('shows everything without filters', () => { expect(names({})).toHaveLength(4) })

  it.each<[string, Partial<ExpenseFilters>, string[]]>([
    ['paid', { status: 'PAID' }, ['Beachside villa', 'Sunset dinner', 'Airport transfers']],
    ['estimated', { status: 'ESTIMATED' }, ['Island boat trip']],
    ['category', { category: travel }, ['Airport transfers', 'Island boat trip']],
    ['paid by the wallet', { paidBy: WALLET }, ['Sunset dinner', 'Airport transfers', 'Island boat trip']],
    ['paid by one of several people', { paidBy: maya }, ['Beachside villa']],
    ['paid by someone who paid nothing', { paidBy: neha }, []],
    ['from a day', { from: '2026-09-23' }, ['Airport transfers', 'Island boat trip']],
    ['until a day, that day included', { to: '2026-09-22' }, ['Beachside villa', 'Sunset dinner']],
    ['a range of days', { from: '2026-09-22', to: '2026-09-23' }, ['Sunset dinner', 'Airport transfers']],
    ['search in the note', { search: ' WATERFRONT ' }, ['Sunset dinner']],
    ['search by payer', { search: 'aarav' }, ['Beachside villa']],
    ['search by category', { search: 'food' }, ['Sunset dinner']],
    ['search by amount', { search: '2400' }, ['Sunset dinner']],
    ['several together', { category: travel, status: 'PAID', search: 'taxi' }, ['Airport transfers']],
  ])('%s', (_name, filters, expected) => { expect(names(filters)).toEqual(expected) })

  it('finds a person who has a share, and expenses without a category', () => {
    const partly = { ...dinner, expense_splits: dinner.expense_splits.filter(split => split.member_id !== neha), category_id: null }
    expect(names({ includes: neha }, [villa, partly])).toEqual(['Beachside villa'])
    expect(names({ category: NO_CATEGORY }, [villa, partly])).toEqual(['Sunset dinner'])
  })

  it('finds what someone bought with wallet money, as paid by that person', () => {
    const bought = { ...dinner, cash_member_id: maya }
    expect(names({ search: 'maya' }, [bought, transfers])).toEqual(['Sunset dinner'])
    expect(names({ paidBy: WALLET }, [bought, transfers])).toEqual(['Airport transfers'])
    expect(names({ paidBy: maya }, [bought, transfers])).toEqual(['Sunset dinner'])
  })

  it('reads the payer of an older expense from the expense itself', () => {
    const old = { ...villa, expense_payers: [], paid_by_member_id: maya }
    expect(payersOf(old)).toEqual([{ member_id: maya, amount_paise: 1200000 }])
    expect(names({ paidBy: maya }, [old])).toEqual(['Beachside villa'])
    expect(payersOf(dinner)).toEqual([])
  })

  it('names each filter in use', () => {
    const chips = filterChips({ search: 'x', status: 'ESTIMATED', category: food, paidBy: WALLET, includes: maya, from: '2026-09-01', to: '2026-09-30' }, sampleTrip)
    expect(chips.map(chip => chip.label)).toEqual(['Estimated', 'Food', 'Paid by shared wallet', 'Includes Maya', 'From 1 Sep 2026', 'Until 30 Sep 2026'])
    expect(filterChips(NO_FILTERS, sampleTrip)).toEqual([])
  })
})

describe('order and days', () => {
  const at = (expense: Expense, day: string, added: string) => ({ ...expense, expense_date: day, created_at: added })
  const list = [at(villa, '2026-09-22', '2026-09-25T10:00:00Z'), at(dinner, '2026-09-22', '2026-09-25T12:00:00Z'), at(transfers, '2026-09-23', '2026-09-20T10:00:00Z')]
  const order = (sort: Parameters<typeof sortExpenses>[1]) => sortExpenses(list, sort).map(expense => expense.title)

  it('sorts, and decides equal days by when they were added', () => {
    expect(order('DATE_DESC')).toEqual(['Airport transfers', 'Sunset dinner', 'Beachside villa'])
    expect(order('DATE_ASC')).toEqual(['Beachside villa', 'Sunset dinner', 'Airport transfers'])
    expect(order('ADDED_DESC')).toEqual(['Sunset dinner', 'Beachside villa', 'Airport transfers'])
    expect(order('AMOUNT_DESC')).toEqual(['Beachside villa', 'Sunset dinner', 'Airport transfers'])
    expect(order('AMOUNT_ASC')).toEqual(['Airport transfers', 'Sunset dinner', 'Beachside villa'])
    expect(list[0]!.title).toBe('Beachside villa')
  })

  it('groups by day only when sorted by day', () => {
    expect(groupExpenses(sortExpenses(list, 'DATE_DESC'), 'DATE_DESC').map(group => [group.day, group.expenses.length])).toEqual([['2026-09-23', 1], ['2026-09-22', 2]])
    expect(groupExpenses(sortExpenses(list, 'AMOUNT_DESC'), 'AMOUNT_DESC').map(group => [group.day, group.expenses.length])).toEqual([[null, 3]])
  })

  it('names the days', () => {
    const now = new Date(2027, 0, 1, 0, 5)
    expect(dayLabel('2027-01-01', now)).toBe('Today')
    expect(dayLabel('2026-12-31', now)).toBe('Yesterday')
    expect(dayLabel('2027-01-03', now)).toBe('Sun, 3 Jan')
    expect(dayLabel('2026-09-23', now)).toBe('Wed, 23 Sep 2026')
  })
})

describe('summary', () => {
  it('adds up spent, estimated and each category', () => {
    const summary = summarizeExpenses(sampleTrip.expenses, sampleTrip.expense_categories)
    expect(summary).toMatchObject({ spent: 1560000, estimated: 320000, budget: 2900000, budgetSpent: 1560000 })
    expect(summary.categories.map(({ name, spent, estimated, budget }) => [name, spent, estimated, budget])).toEqual([['Stay', 1200000, 0, 1500000], ['Food', 240000, 0, 600000], ['Travel', 120000, 320000, 800000]])
  })

  it('counts only categories with a budget against the budget, and keeps the rest visible', () => {
    const categories = sampleTrip.expense_categories.map(category => ({ ...category, estimated_amount_paise: category.id === stay ? 1000000 : 0 }))
    const summary = summarizeExpenses([villa, { ...dinner, category_id: null }, { ...transfers, category_id: 'gone' }], categories)
    expect(summary).toMatchObject({ spent: 1560000, estimated: 0, budget: 1000000, budgetSpent: 1200000 })
    expect(summary.categories.map(({ id, spent }) => [id, spent])).toEqual([[stay, 1200000], [NO_CATEGORY, 360000]])
  })
})

describe('what is remembered', () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear() })

  it('keeps filters for each event, and the sort order for all', () => {
    saveFilters('one', { ...NO_FILTERS, category: food, from: '2026-09-01' })
    saveSort('AMOUNT_DESC')
    expect(savedFilters('one')).toEqual({ ...NO_FILTERS, category: food, from: '2026-09-01' })
    expect(savedFilters('two')).toEqual(NO_FILTERS)
    expect(savedSort()).toBe('AMOUNT_DESC')
  })

  it.each(['{broken', '5', 'null', '[]', '{"status":"X","category":7,"from":"yesterday","to":"2026-99-99"}'])('ignores a damaged saved view: %s', saved => {
    sessionStorage.setItem('expense-filters:one', saved)
    localStorage.setItem('expense-sort', 'SIDEWAYS')
    expect(savedFilters('one')).toEqual(NO_FILTERS)
    expect(savedSort()).toBe('DATE_DESC')
  })

  it('drops filters for a deleted category or person', () => {
    const saved = { ...NO_FILTERS, status: 'PAID' as const, category: 'gone', paidBy: 'gone', includes: aarav }
    expect(validFilters(saved, sampleTrip)).toEqual({ ...NO_FILTERS, status: 'PAID', includes: aarav })
    expect(validFilters({ ...NO_FILTERS, category: NO_CATEGORY, paidBy: WALLET }, sampleTrip)).toMatchObject({ category: NO_CATEGORY, paidBy: WALLET })
  })

  it('remembers the open expense until it is cleared', () => {
    savePlace('one', villa.id)
    expect(savedPlace('one')).toBe(villa.id)
    clearPlace('one')
    expect(savedPlace('one')).toBeNull()
  })
})

describe('changing one thing about an expense', () => {
  it('sends everything else as it was', () => {
    const custom = { ...villa, note: null, receipt_url: 'event/bill.png', split_method: 'CUSTOM', expense_splits: [{ member_id: aarav, amount_paise: 1000000 }, { member_id: maya, amount_paise: 200000 }] }
    expect({ ...currentFields(custom), is_paid: false }).toEqual({
      title: 'Beachside villa', amount_paise: 1200000, expense_date: '2026-09-21', payment_source: 'MEMBER', paid_by_member_id: aarav, split_method: 'CUSTOM',
      note: '', receipt_url: 'event/bill.png', is_paid: false, category_id: stay, expense_splits: custom.expense_splits,
      expense_payers: [{ member_id: aarav, amount_paise: 600000 }, { member_id: maya, amount_paise: 600000 }],
    })
  })

  it('keeps a wallet expense without payers, and an estimate an estimate', () => {
    expect(currentFields(boat)).toMatchObject({ payment_source: 'TRIP_WALLET', paid_by_member_id: null, expense_payers: [], is_paid: false, note: 'Planned for the last morning' })
  })
})
