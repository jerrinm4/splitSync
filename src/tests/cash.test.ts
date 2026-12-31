import { describe, expect, it } from 'vitest'
import { expenseFields, currentFields, type ExpenseInput } from '../features/expenses/hooks/useExpenses'
import { withCashHolders } from '../features/trips/hooks/useTrip'
import { inWallet, moneyLeft, personWallets } from '../lib/cash'
import { moneyBoard } from '../lib/expected'
import { buyersOf, filterExpenses, NO_FILTERS, WALLET } from '../lib/expense-list'
import { givenMoneyMessage, moneyHistory } from '../lib/member-money'
import type { CashHandover, Expense, TripDetails } from '../types/trip'

const give = (member_id: string, amount_paise: number, values: object = {}) => ({ id: `h-${amount_paise}`, member_id, type: 'GIVE', amount_paise, note: '', occurred_at: '2026-12-29T05:00:00Z', ...values }) as CashHandover
const takeBack = (member_id: string, amount_paise: number, values: object = {}) => give(member_id, amount_paise, { id: `r-${amount_paise}`, type: 'RETURN', occurred_at: '2026-12-29T12:00:00Z', ...values })
const shares = (total: number) => [{ member_id: 'asha', amount_paise: total / 2 }, { member_id: 'rahul', amount_paise: total / 2 }]
/** Straight from the shared wallet. */
const fromWallet = (title: string, amount_paise: number, values: object = {}) => ({
  id: title, title, amount_paise, cash_member_id: null, payment_source: 'TRIP_WALLET', is_paid: true, status: 'ACTIVE', expense_date: '2026-12-29', created_at: '2026-12-29T08:00:00Z',
  expense_splits: shares(amount_paise), expense_payers: [], ...values,
}) as unknown as Expense
/** The two ways an expense one person paid for can be saved: as the payer, or by older versions as wallet money they were holding. */
const asPayer = (title: string, amount_paise: number, member_id: string, values: object = {}) => fromWallet(title, amount_paise, { payment_source: 'MEMBER', paid_by_member_id: member_id, expense_payers: [{ member_id, amount_paise }], ...values })
const asHolder = (title: string, amount_paise: number, cash_member_id: string, values: object = {}) => fromWallet(title, amount_paise, { cash_member_id, ...values })
const WAYS = [asPayer, asHolder]
const add = (member_id: string, amount_paise: number, transaction_type = 'ADD') => ({ id: `f-${amount_paise}`, member_id, transaction_type, amount_paise, status: 'ACTIVE', note: '', occurred_at: '2026-12-28T05:00:00Z' })

/** Asha put ₹10,000 in the wallet. */
const event = (cash_handovers: CashHandover[] | undefined, expenses: Expense[] = [], values: object = {}) => ({
  currency: 'INR', trip_members: [{ id: 'asha', name: 'Asha', status: 'ACTIVE' }, { id: 'rahul', name: 'Rahul', status: 'ACTIVE' }], trip_member_groups: [], expense_categories: [], expenses, cash_handovers,
  fund_transactions: [add('asha', 1000000)], ...values,
}) as unknown as TripDetails
const rahul = (trip: TripDetails) => personWallets(trip).rahul!
const shown = (trip: TripDetails, view: 'PER_HEAD' | 'ACTUAL' = 'ACTUAL') => { const { label, amount, toReturn } = moneyBoard(trip, view).positions.rahul!; return [label, amount, toReturn] }
/** What everyone put in and did not use is either in the wallet or in somebody's hand. */
const expectNothingLost = (trip: TripDetails) => {
  const wallets = personWallets(trip)
  expect(moneyLeft(wallets)).toBe(inWallet(trip))
}

describe('one wallet per person', () => {
  // Rahul's group pays ₹2,500 each, and his share is ₹2,500.
  const group = { trip_member_groups: [{ id: 'g', name: 'Group', amount_paise: 250000, member_ids: ['rahul'], created_at: '' }] }
  const share = { expense_splits: [{ member_id: 'rahul', amount_paise: 250000 }, { member_id: 'asha', amount_paise: 105000 }] }

  it.each(WAYS)('settles someone who paid first and was given the extra back', way => {
    const before = event([], [way('Food', 355000, 'rahul', share)], group)
    expect(rahul(before)).toMatchObject({ bought: 355000, own: 355000, putIn: 355000, inHand: 0, balance: 105000 })
    expect(shown(before)).toEqual(['Gets back', 105000, 0])
    const after = event([give('rahul', 105000)], [way('Food', 355000, 'rahul', share)], group)
    expect(rahul(after)).toMatchObject({ bought: 355000, own: 250000, putIn: 250000, inHand: 0, balance: 0 })
    for (const view of ['PER_HEAD', 'ACTUAL'] as const) expect(shown(after, view)).toEqual(['Settled', 0, 0])
    expectNothingLost(after)
  })

  it.each(WAYS)('counts only what is above the given money as paid by the person', way => {
    for (const day of ['2026-12-20T05:00:00Z', '2026-12-30T05:00:00Z']) {
      const trip = event([give('rahul', 300000, { occurred_at: day })], [way('Food', 355000, 'rahul', share)], group)
      expect(rahul(trip)).toMatchObject({ own: 55000, putIn: 55000, inHand: 0, balance: -195000 })
      expect(shown(trip)).toEqual(['Owes', 195000, 0])
      expectNothingLost(trip)
    }
  })

  it('follows money that is given, spent and taken back', () => {
    const snacks = asPayer('Snacks', 32000, 'rahul')
    expect([rahul(event([give('rahul', 700000)])).inHand, inWallet(event([give('rahul', 700000)]))]).toEqual([700000, 300000])
    const spent = event([give('rahul', 700000)], [snacks])
    expect([rahul(spent).inHand, inWallet(spent)]).toEqual([668000, 300000])
    const done = event([give('rahul', 700000), takeBack('rahul', 668000)], [snacks])
    expect(rahul(done)).toMatchObject({ given: 700000, returned: 668000, bought: 32000, inHand: 0, own: 0, balance: -16000 })
    expect(inWallet(done)).toBe(968000)
    for (const trip of [spent, done]) expectNothingLost(trip)
  })

  it('does not say that a buyer owes the money that is still to be spent', () => {
    const trip = event([give('rahul', 500000)], [fromWallet('Hall', 100000)], { fund_transactions: [add('asha', 1000000), add('rahul', 250000)], per_head_paise: 250000 })
    expect(rahul(trip)).toMatchObject({ putIn: 250000, inHand: 500000, balance: 200000 })
    expect(shown(trip, 'PER_HEAD')).toEqual(['Settled', 0, 500000])
    // Of the ₹5,000 in hand, ₹2,000 would be Rahul's if the event ended now.
    expect(shown(trip, 'ACTUAL')).toEqual(['Settled', 0, 300000])
  })

  it('settles someone who gets what is left over at the end', () => {
    const leftOver = { fund_transactions: [add('asha', 250000), add('rahul', 250000)], per_head_paise: 250000 }
    const trip = event([], [fromWallet('Hall', 420000)], leftOver)
    expect(shown(trip, 'PER_HEAD')).toEqual(['Settled', 0, 0])
    expect(shown(trip, 'ACTUAL')).toEqual(['Gets back', 40000, 0])
    const after = event([give('rahul', 40000)], [fromWallet('Hall', 420000)], leftOver)
    expect(shown(after, 'ACTUAL')).toEqual(['Settled', 0, 0])
    expect(inWallet(after)).toBe(40000)
  })

  it('keeps people apart, and money taken out in older versions still counts', () => {
    const trip = event([give('rahul', 700000), give('asha', 10000)], [asPayer('Snacks', 32000, 'rahul'), asHolder('Ice', 15000, 'asha'), fromWallet('Hall', 50000)], { fund_transactions: [add('asha', 1000000), add('asha', 20000, 'REMOVE')] })
    const { asha } = personWallets(trip)
    expect(asha).toMatchObject({ added: 1000000, takenOut: 20000, own: 5000, putIn: 985000, inHand: 0 })
    expect([rahul(trip).inHand, inWallet(trip)]).toEqual([668000, 220000])
    expectNothingLost(trip)
  })

  it('counts each person\'s part when several people paid', () => {
    const trip = event([give('rahul', 10000)], [asPayer('Food', 60000, 'rahul', { expense_payers: [{ member_id: 'rahul', amount_paise: 40000 }, { member_id: 'asha', amount_paise: 20000 }] })])
    expect([rahul(trip).own, personWallets(trip).asha!.own]).toEqual([30000, 20000])
    expectNothingLost(trip)
  })

  it('leaves out estimates and voided expenses', () => {
    const trip = event([give('rahul', 100)], WAYS.flatMap(way => [way('Plan', 100, 'rahul', { is_paid: false }), way('Void', 100, 'rahul', { status: 'VOIDED' })]))
    expect(rahul(trip)).toMatchObject({ bought: 0, inHand: 100, share: 0 })
  })

  it('works on copies saved before money could be given to people', () => {
    const old = event(undefined, [fromWallet('Snacks', 32000)])
    delete old.expenses[0]!.cash_member_id
    expect(inWallet(old)).toBe(968000)
    expect(rahul(old)).toMatchObject({ inHand: 0, balance: -16000 })
  })

  it('gives the shared page the same balances without saying who still has money', () => {
    const full = event([give('rahul', 300000)], [asPayer('Food', 355000, 'rahul', share)])
    const page = event(undefined, full.expenses, { person_money: [{ member_id: 'rahul', own_paid_paise: 55000, kept_paise: 0 }] })
    expect(rahul(page).balance).toBe(rahul(full).balance)
    expect(moneyLeft(personWallets(page))).toBe(inWallet(full))
  })
})

describe('showing who paid', () => {
  it('names the buyer, however it was saved', () => {
    for (const way of WAYS) expect(buyersOf(way('Food', 100, 'rahul'))).toEqual([{ member_id: 'rahul', amount_paise: 100 }])
    expect(buyersOf(fromWallet('Hall', 100))).toEqual([])
    const trip = event([], [asPayer('Food', 100, 'rahul'), asHolder('Ice', 100, 'rahul'), fromWallet('Hall', 100)])
    const titles = (filters: object) => filterExpenses(trip.expenses, { ...NO_FILTERS, ...filters }, trip).map(expense => expense.title)
    expect(titles({ paidBy: 'rahul' })).toEqual(['Food', 'Ice'])
    expect(titles({ paidBy: WALLET })).toEqual(['Hall'])
    expect(titles({ search: 'rahul' })).toEqual(['Food', 'Ice'])
  })

  it('lists one person\'s money in order and as a message', () => {
    const earlier = asHolder('Ice', 8000, 'rahul', { expense_date: '2026-12-28', created_at: '2026-12-29T09:00:00Z' })
    const trip = event([give('rahul', 700000, { note: 'Groceries' }), takeBack('rahul', 600000), give('asha', 100)], [asPayer('Snacks', 32000, 'rahul'), earlier], { fund_transactions: [add('rahul', 5000)] })
    expect(moneyHistory(trip, 'rahul').map(({ kind, amount, text }) => [kind, amount, text])).toEqual([
      ['ADD', 5000, ''], ['BUY', 8000, 'Ice'], ['GIVE', 700000, 'Groceries'], ['BUY', 32000, 'Snacks'], ['RETURN', 600000, ''],
    ])
    const [asha, person] = trip.trip_members
    expect(givenMoneyMessage(trip, person!).split('\n')).toEqual([
      '*💵 Money with Rahul*', '-----------------------------',
      '• 28 Dec: ₹80 for Ice', '• 29 Dec: ₹7,000 given (Groceries)', '• 29 Dec: ₹320 for Snacks', '• 29 Dec: ₹6,000 taken back',
      '-----------------------------', 'Given: ₹7,000', 'Paid for expenses: ₹400', 'Taken back: ₹6,000', '*Left with Rahul: ₹600*',
    ])
    expect(givenMoneyMessage(event([give('rahul', 100)], [asPayer('Ice', 300, 'rahul')]), person!)).toContain('*Own money used: ₹2*')
    expect(givenMoneyMessage(event([give('asha', 300)], [asPayer('Ice', 300, 'asha')]), asha!)).toContain('*All used ✅*')
  })
})

describe('saving whose money paid', () => {
  const snacks = asHolder('Snacks', 32000, 'rahul')
  const input = { tripId: 't', title: 'Snacks', amountPaise: 32000, expenseDate: new Date(2026, 11, 29), paymentSource: 'TRIP_WALLET', splitMethod: 'EQUAL', splits: [] } as ExpenseInput

  it('says nothing when it is not known, so the saved person is kept', () => {
    expect(expenseFields(input)).not.toHaveProperty('cash_member_id')
    const { cash_member_id: _unknown, ...old } = snacks
    expect(currentFields(old as Expense)).not.toHaveProperty('cash_member_id')
  })

  it('sends the person, nobody, or nobody because a member paid', () => {
    expect(expenseFields({ ...input, cashMemberId: 'rahul' }).cash_member_id).toBe('rahul')
    expect(expenseFields({ ...input, cashMemberId: null }).cash_member_id).toBeNull()
    expect(expenseFields({ ...input, cashMemberId: 'rahul', paymentSource: 'MEMBER', paidByMemberId: 'asha' }).cash_member_id).toBeNull()
    expect(currentFields(snacks).cash_member_id).toBe('rahul')
  })

  it('reads the person from the server, given as one row or as a list', () => {
    const row = (expense_cash: unknown) => withCashHolders({ expenses: [{ id: 'e', expense_cash }] } as never).expenses[0]
    expect([row({ member_id: 'rahul' }), row([{ member_id: 'rahul' }]), row(null), row([]), row(undefined)].map(expense => expense?.cash_member_id)).toEqual(['rahul', 'rahul', null, null, null])
    expect(row({ member_id: 'rahul' })).not.toHaveProperty('expense_cash')
  })
})
