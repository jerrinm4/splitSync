import { beforeEach, describe, expect, it } from 'vitest'
import { calculateMemberBalances } from '../lib/balances'
import { copySummary, lastCopyChoice, saveCopyChoice, type CopyWho } from '../lib/copy-summary'
import type { TripDetails } from '../types/trip'

const people = [{ id: 'a', name: 'Asha' }, { id: 'b', name: 'Ben' }, { id: 'c', name: 'Chitra' }, { id: 'd', name: 'Dev' }]
const share = (member_id: string, amount_paise: number) => ({ member_id, amount_paise })
const fund = (member_id: string, transaction_type: string, amount_paise: number, day: number, status = 'ACTIVE') => ({ member_id, transaction_type, amount_paise, occurred_at: `2026-12-${day}T10:00:00Z`, status })
const event = {
  name: 'New Year party', trip_members: people, trip_member_groups: [], currency: 'INR', rounding_mode: 'PAISE', expense_categories: [{ id: 'food', name: 'Food' }],
  expenses: [
    { title: 'Dinner', amount_paise: 160000, expense_date: '2026-12-20', category_id: 'food', is_paid: true, status: 'ACTIVE', payment_source: 'MEMBER', expense_payers: [share('a', 100000), share('c', 60000)], expense_splits: people.map(({ id }) => share(id, 40000)) },
    { title: 'Cancelled', amount_paise: 99900, expense_date: '2026-12-20', category_id: null, is_paid: true, status: 'VOIDED', payment_source: 'MEMBER', paid_by_member_id: 'b', expense_payers: [] },
    { title: 'Only planned', amount_paise: 50000, expense_date: '2026-12-20', category_id: null, is_paid: false, status: 'ACTIVE', payment_source: 'MEMBER', paid_by_member_id: 'b', expense_payers: [] },
  ],
  fund_transactions: [fund('c', 'REMOVE', 5000, 25), fund('c', 'ADD', 25000, 12), fund('b', 'ADD', 9900, 12, 'VOIDED')],
} as unknown as TripDetails
const balances = calculateMemberBalances(people, event.expenses, event.fund_transactions)
// Money is written with a space that looks normal but is not in some locales.
const text = (who: CopyWho, detailed = false, values: Partial<TripDetails> = {}) => copySummary({ event: { ...event, ...values }, people, balances, who, detailed }).replace(/\u00a0/g, ' ')
const LINE = '-----------------------------'

describe('the message about who has paid', () => {
  beforeEach(() => localStorage.clear())

  it('keeps the usual text for everyone', () => {
    expect(text('EVERYONE')).toBe(['*💰 Fund Overview ✨*', LINE, '1. Asha - ₹1,000✅', '2. Ben 🚨', '3. Chitra - ₹800✅', '4. Dev 🚨', LINE, '*Total: ₹1,800*', '*Total Used: ₹1,600*', LINE].join('\n'))
  })

  it('uses the same layout for only the people who have paid', () => {
    expect(text('PAID')).toBe(['*💰 Fund Overview ✨*', LINE, '1. Asha - ₹1,000✅', '2. Chitra - ₹800✅', LINE, '*Total: ₹1,800*', '*Total Used: ₹1,600*', LINE].join('\n'))
  })

  it('reminds the people who have not paid', () => {
    expect(text('NOT_PAID')).toBe(['*🚨 Not Paid Yet 🚨*', LINE, '1. Ben 🚨', '2. Dev 🚨', LINE, '*Paid so far: 2 of 4*', LINE].join('\n'))
  })

  it('adds each payment with its date, oldest first, and leaves out cancelled and planned ones', () => {
    expect(text('EVERYONE', true)).toBe(['*🧾 Detailed Ledger 📊*', LINE,
      '1. Asha - ₹1,000✅', '    • 20 Dec: ₹1,000 for Dinner', '2. Ben 🚨',
      '3. Chitra - ₹800✅', '    • 12 Dec: ₹250 to wallet', '    • 20 Dec: ₹600 for Dinner', '    • 25 Dec: ₹50 taken back', '4. Dev 🚨',
      LINE, '*Total Paid: ₹1,800*', '*Total Used: ₹1,600*', LINE, '', '*Expenses*', LINE, 'Dinner (Food) - ₹1,600', LINE, '*Remaining Balance: ₹200*', LINE].join('\n'))
  })

  it('says how much is left when people have an amount to pay', () => {
    const amounts = { per_head_paise: 90000, trip_member_groups: [{ id: 'g', name: 'Veg', amount_paise: 50000, member_ids: ['d'], created_at: '2026-12-01T10:00:00Z' }] } as unknown as Partial<TripDetails>
    expect(text('NOT_PAID', false, amounts)).toBe(['*🚨 Not Paid Yet 🚨*', LINE, '1. Ben - ₹900 left 🚨', '2. Chitra - ₹800, ₹100 left 🚨', '3. Dev - ₹500 left 🚨', LINE, '*Paid so far: 1 of 4*', LINE].join('\n'))
    expect(text('PAID', false, amounts)).toContain(['1. Asha - ₹1,000✅', '2. Chitra - ₹800, ₹100 left 🚨', LINE, '*Total: ₹1,800*'].join('\n'))
  })

  it('never writes about owing or getting money back', () => {
    for (const who of ['EVERYONE', 'PAID', 'NOT_PAID'] as const) for (const detailed of [false, true]) expect(text(who, detailed)).not.toMatch(/owe|gets|needs to pay|share/i)
  })

  it('remembers the last choice and ignores one that no longer exists', () => {
    expect(lastCopyChoice()).toBe('EVERYONE')
    saveCopyChoice('NOT_PAID')
    expect(lastCopyChoice()).toBe('NOT_PAID')
    localStorage.setItem('copy-who', 'OWES')
    expect(lastCopyChoice()).toBe('EVERYONE')
  })
})
