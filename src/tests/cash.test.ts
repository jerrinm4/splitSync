import { describe, expect, it } from 'vitest'
import { expenseFields, currentFields, type ExpenseInput } from '../features/expenses/hooks/useExpenses'
import { withCashHolders } from '../features/trips/hooks/useTrip'
import { calculateMemberBalances, calculateWalletBalance } from '../lib/balances'
import { cashByMember, cashHistory, cashHolderOf, cashMessage, walletLabel, walletSplit } from '../lib/cash'
import { expensesToCsv } from '../lib/export'
import type { CashHandover, Expense, TripDetails } from '../types/trip'

const give = (member_id: string, amount_paise: number, values: object = {}) => ({ id: `h-${amount_paise}`, member_id, type: 'GIVE', amount_paise, note: '', occurred_at: '2026-12-29T05:00:00Z', ...values }) as CashHandover
const takeBack = (member_id: string, amount_paise: number, values: object = {}) => give(member_id, amount_paise, { id: `r-${amount_paise}`, type: 'RETURN', occurred_at: '2026-12-29T12:00:00Z', ...values })
const buy = (title: string, amount_paise: number, cash_member_id: string | null, values: object = {}) => ({
  id: title, title, amount_paise, cash_member_id, payment_source: 'TRIP_WALLET', is_paid: true, status: 'ACTIVE', expense_date: '2026-12-29', created_at: '2026-12-29T08:00:00Z',
  expense_splits: [{ member_id: 'asha', amount_paise: amount_paise / 2 }, { member_id: 'rahul', amount_paise: amount_paise / 2 }], expense_payers: [], ...values,
}) as unknown as Expense
/** Asha put ₹10,000 in the wallet. */
const event = (cash_handovers: CashHandover[] | undefined, expenses: Expense[] = []) => ({
  currency: 'INR', trip_members: [{ id: 'asha', name: 'Asha' }, { id: 'rahul', name: 'Rahul' }], expense_categories: [], expenses, cash_handovers,
  fund_transactions: [{ member_id: 'asha', transaction_type: 'ADD', amount_paise: 1000000, status: 'ACTIVE' }],
}) as unknown as TripDetails
const where = (trip: TripDetails) => { const { total, inWallet, withPeople, toPayBack } = walletSplit(trip); return [total, inWallet, withPeople, toPayBack] }
const snacks = buy('Snacks', 32000, 'rahul')

describe('wallet money with people', () => {
  it('follows money that is given, spent and taken back', () => {
    expect(where(event([]))).toEqual([1000000, 1000000, 0, 0])
    expect(where(event([give('rahul', 700000)]))).toEqual([1000000, 300000, 700000, 0])
    expect(where(event([give('rahul', 700000)], [snacks]))).toEqual([968000, 300000, 668000, 0])
    const done = event([give('rahul', 700000), takeBack('rahul', 668000)], [snacks])
    expect(where(done)).toEqual([968000, 968000, 0, 0])
    expect(cashByMember(done)).toEqual({ rahul: { given: 700000, spent: 32000, returned: 668000, left: 0 } })
  })

  it('never changes a balance, only the purchase does', () => {
    const balances = (trip: TripDetails) => calculateMemberBalances(trip.trip_members, trip.expenses, trip.fund_transactions)
    expect(balances(event([give('rahul', 700000)], [snacks]))).toEqual(balances(event([], [{ ...snacks, cash_member_id: null }])))
    expect(balances(event([give('rahul', 700000)], [snacks])).rahul).toMatchObject({ totalPaid: 0, walletContribution: 0, finalBalance: -16000 })
  })

  it('shows what to pay back when someone spends more than they had, and settles when it is given', () => {
    const large = buy('Cake', 720000, 'rahul')
    expect(where(event([give('rahul', 700000)], [large]))).toEqual([280000, 300000, 0, 20000])
    expect(where(event([give('rahul', 700000), give('rahul', 20000)], [large]))).toEqual([280000, 280000, 0, 0])
  })

  it('keeps people apart, so money one has left does not hide what another should get', () => {
    const trip = event([give('rahul', 700000), give('asha', 10000)], [snacks, buy('Ice', 15000, 'asha'), buy('Hall', 50000, null)])
    expect(Object.fromEntries(Object.entries(cashByMember(trip)).map(([id, held]) => [id, held.left]))).toEqual({ rahul: 668000, asha: -5000 })
    const [total, inWallet, withPeople, toPayBack] = where(trip)
    expect([total, inWallet, withPeople, toPayBack]).toEqual([903000, 240000, 668000, 5000])
    expect(inWallet! + withPeople! - toPayBack!).toBe(total)
    expect(total).toBe(calculateWalletBalance(trip.expenses, trip.fund_transactions))
  })

  it('leaves out estimates, voided expenses and expenses a member paid', () => {
    const ignored = [buy('Plan', 100, 'rahul', { is_paid: false }), buy('Void', 100, 'rahul', { status: 'VOIDED' }), buy('Own', 100, 'rahul', { payment_source: 'MEMBER' })]
    expect(cashByMember(event([], ignored))).toEqual({})
    expect(cashHolderOf(ignored[2]!)).toBeUndefined()
  })

  it('works on copies saved before money could be given to people', () => {
    const old = event(undefined, [buy('Snacks', 32000, null)])
    delete old.expenses[0]!.cash_member_id
    expect(where(old)).toEqual([968000, 968000, 0, 0])
    expect(walletLabel(old.expenses[0]!, old.trip_members)).toBe('Shared wallet')
  })

  it('names the buyer in the app, but not in a file for others', () => {
    const trip = event([], [snacks])
    expect(walletLabel(snacks, trip.trip_members)).toBe('Shared wallet (Rahul)')
    expect(expensesToCsv(trip, [snacks])).toContain('"Shared wallet"')
  })

  it('lists one person\'s money in order and as a message', () => {
    const earlier = buy('Ice', 8000, 'rahul', { expense_date: '2026-12-28', created_at: '2026-12-29T09:00:00Z' })
    const trip = event([give('rahul', 700000, { note: 'Groceries' }), takeBack('rahul', 600000), give('asha', 100)], [snacks, earlier])
    expect(cashHistory(trip, 'rahul').map(({ kind, amount, text }) => [kind, amount, text])).toEqual([
      ['BUY', 8000, 'Ice'], ['GIVE', 700000, 'Groceries'], ['BUY', 32000, 'Snacks'], ['RETURN', 600000, ''],
    ])
    expect(cashMessage(trip, trip.trip_members[1]!).split('\n')).toEqual([
      '*💵 Money with Rahul*', '-----------------------------',
      '• 28 Dec: ₹80 for Ice', '• 29 Dec: ₹7,000 given (Groceries)', '• 29 Dec: ₹320 for Snacks', '• 29 Dec: ₹6,000 taken back',
      '-----------------------------', 'Given: ₹7,000', 'Spent: ₹400', 'Taken back: ₹6,000', '*Left with Rahul: ₹600*',
    ])
    expect(cashMessage(event([give('rahul', 100)], [buy('Ice', 300, 'rahul')]), trip.trip_members[1]!)).toContain('*To pay back to Rahul: ₹2*')
    expect(cashMessage(event([give('rahul', 300)], [buy('Ice', 300, 'rahul')]), trip.trip_members[1]!)).toContain('*All settled ✅*')
  })
})

describe('saving whose money paid', () => {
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
