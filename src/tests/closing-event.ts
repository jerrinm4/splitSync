import { calculateEqualSplits } from '../lib/money'
import type { Expense, FundTransaction, TripDetails } from '../types/trip'

/** An event at its end, with made-up names and the same sums as a real one: 13 people with drinks, 3 without, and a sponsor who gave ₹1,000. */
export const rupees = (amount: number) => amount * 100
const same = ['Chand', 'Deepa', 'Esha', 'Farah', 'Gopal', 'Hari', 'Indu']
export const drinks = [...same, 'Jaya', 'Anil', 'Bala', 'Kiran', 'Latha', 'Mohan']
export const dry = ['Nila', 'Omar', 'Priya']
export const everyone = [...drinks, ...dry]

export const bought = (title: string, amount: number, day: string, people: string[], values: object = {}) => ({
  id: title, trip_id: 't', version: 1, title, amount_paise: rupees(amount), expense_date: day, created_at: `${day}T10:00:00Z`, created_by: 'owner', is_paid: true, status: 'ACTIVE', category_id: null, note: null,
  split_method: 'EQUAL', payment_source: 'TRIP_WALLET', paid_by_member_id: null, cash_member_id: null, expense_payers: [],
  expense_splits: calculateEqualSplits(rupees(amount), people).map(({ memberId, amountPaise }) => ({ member_id: memberId, amount_paise: amountPaise })), ...values,
}) as unknown as Expense
export const added = (member_id: string, amount: number) => ({ id: `add-${member_id}`, trip_id: 't', member_id, transaction_type: 'ADD', amount_paise: rupees(amount), status: 'ACTIVE', note: '', occurred_at: '2026-12-27T10:00:00Z' }) as FundTransaction

export const party = {
  id: 't', owner_id: 'owner', name: 'Party', currency: 'INR', rounding_mode: 'FLOOR', per_head_paise: null, expense_categories: [], trip_admins: [], closed_at: null,
  trip_members: [...everyone.map(name => ({ id: name, name, status: 'ACTIVE', sponsor_label: null })), { id: 'Shop', name: 'Shop', status: 'ACTIVE', sponsor_label: 'Sponsor' }],
  trip_member_groups: [{ id: 'a', name: 'Drinks', amount_paise: rupees(2500), member_ids: drinks, created_at: '2026-12-01T10:00:00Z' }, { id: 'b', name: 'Dry', amount_paise: rupees(2000), member_ids: dry, created_at: '2026-12-02T10:00:00Z' }],
  expenses: [
    bought('Garden', 19000, '2026-12-30', everyone), bought('Beer', 6951, '2026-12-30', drinks), bought('Lights', 8817, '2026-12-31', everyone), bought('Cake', 7450, '2027-01-01', everyone),
  ],
  fund_transactions: [...same.map(name => added(name, 2500)), added('Jaya', 2000), added('Anil', 4902), added('Bala', 2950), added('Kiran', 7050), added('Latha', 3000), added('Mohan', 2900), ...dry.map(name => added(name, 2000)), added('Shop', 1000)],
  cash_handovers: [],
} as unknown as TripDetails
