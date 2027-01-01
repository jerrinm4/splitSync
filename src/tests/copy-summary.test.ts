import { beforeEach, describe, expect, it } from 'vitest'
import { copyCounts, copyMessage, lastCopyChoice, saveCopyChoice, type CopyWho } from '../lib/copy-summary'
import { moneyBoard, type MoneyView } from '../lib/expected'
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
// Money is written with a space that looks normal but is not in some locales.
const text = (who: CopyWho, detailed = false, values: Partial<TripDetails> = {}, view: MoneyView = 'ACTUAL') => copyMessage({ event: { ...event, ...values }, people, board: moneyBoard({ ...event, ...values }, view), who, detailed }).replace(/\u00a0/g, ' ')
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
    expect(lastCopyChoice()).toBe('OWES')
    saveCopyChoice('NOT_PAID')
    expect(lastCopyChoice()).toBe('NOT_PAID')
    localStorage.setItem('copy-who', 'SOMETHING_OLD')
    expect(lastCopyChoice()).toBe('OWES')
  })
})

describe('the message about what is left', () => {
  // Shares are ₹400 each. Asha paid ₹1,000 and Chitra ₹800, so Ben and Dev still have ₹400 to pay.
  it('says how much each person has left to pay, with the total', () => {
    expect(text('OWES')).toBe(['*🚨 Left To Pay 🚨*', LINE, '1. Ben - ₹400 🚨', '2. Dev - ₹400 🚨', LINE, '*Total left to pay: ₹800*', LINE].join('\n'))
  })

  it('says who gets money back', () => {
    expect(text('GETS_BACK')).toBe(['*💸 Gets Back 💸*', LINE, '1. Asha - ₹600 ✅', '2. Chitra - ₹400 ✅', LINE, '*Total to give back: ₹1,000*', LINE].join('\n'))
  })

  it('lists everyone, also who is settled', () => {
    const all = text('BALANCES', false, { fund_transactions: [...event.fund_transactions, fund('d', 'ADD', 40000, 20)] as never })
    expect(all).toBe(['*⚖️ Balances ⚖️*', LINE, '1. Asha - gets back ₹600 ✅', '2. Ben - ₹400 left to pay 🚨', '3. Chitra - gets back ₹400 ✅', '4. Dev - settled ✅', LINE, '*Total left to pay: ₹400*', '*Total to give back: ₹1,000*', LINE].join('\n'))
  })

  it('explains each amount with what was paid and the share', () => {
    expect(text('OWES', true)).toContain('1. Ben - ₹400 🚨\n    • Paid ₹0, share ₹400\n2. Dev')
    expect(text('GETS_BACK', true)).toContain('2. Chitra - ₹400 ✅\n    • Paid ₹850, got back ₹50, share ₹400\n')
  })

  it('rounds like the Members page, and the total is the sum of what is shown', () => {
    const fund_transactions = [...event.fund_transactions, fund('b', 'REMOVE', 50, 20), fund('d', 'REMOVE', 50, 20)] as never
    const rounded = (rounding_mode: 'CEIL' | 'FLOOR') => text('OWES', false, { rounding_mode, fund_transactions })
    expect(rounded('FLOOR')).toContain('*Total left to pay: ₹802*')
    expect(rounded('CEIL')).toContain('*Total left to pay: ₹800*')
  })

  it('counts the people behind each choice', () => {
    expect(copyCounts({ event, people, board: moneyBoard(event, 'ACTUAL') })).toEqual({ OWES: 2, GETS_BACK: 2, GOT_BACK: 1, HOLDS: 0, BALANCES: 4, EVERYONE: 4, PAID: 2, NOT_PAID: 2 })
  })

  it('follows the amount per head when the board does', () => {
    const amounts = { per_head_paise: 90000 }
    expect(text('OWES', true, amounts, 'PER_HEAD')).toBe(['*🚨 Left To Pay 🚨*', 'By amount per head: ₹900', LINE, '1. Ben - ₹900 🚨', '    • Paid ₹0, amount per head ₹900', '2. Chitra - ₹100 🚨', '    • Paid ₹850, got back ₹50, amount per head ₹900', '3. Dev - ₹900 🚨', '    • Paid ₹0, amount per head ₹900', LINE, '*Total left to pay: ₹1,900*', LINE].join('\n'))
    expect(text('GETS_BACK', false, amounts, 'PER_HEAD')).toContain('1. Asha - ₹100 ✅\n-')
    // The same amounts as without one, and it says so.
    expect(text('OWES', false, amounts, 'ACTUAL')).toBe(text('OWES').replace(LINE, `By actual cost: everyone pays only their share\n${LINE}`))
  })

  it('names each group with its amount per head', () => {
    const amounts = { per_head_paise: 90000, trip_member_groups: [{ id: 'g', name: 'Veg', amount_paise: 50000, member_ids: ['d'], created_at: '2026-12-01T10:00:00Z' }] } as unknown as Partial<TripDetails>
    expect(text('OWES', false, amounts, 'PER_HEAD')).toContain('\nBy amount per head: Veg ₹500, Everyone else ₹900\n')
  })

  it('says nothing about wallet money someone was given, and does not give money back twice', () => {
    const cash_handovers = [{ id: 'h', member_id: 'a', type: 'GIVE', amount_paise: 150000, note: null, occurred_at: '2026-12-21T10:00:00Z' }] as never
    expect(text('GETS_BACK', false, { cash_handovers })).toContain('1. Chitra - ₹400 ✅\n-')
    expect(text('BALANCES', true, { cash_handovers })).toContain('1. Asha - settled ✅\n    • Paid ₹1,000, share ₹400\n2.')
    for (const who of ['EVERYONE', 'PAID', 'NOT_PAID'] as const) expect(text(who, true, { cash_handovers })).toBe(text(who, true))
  })
})

describe('sponsors in the message', () => {
  const abc = { id: 's', name: 'ABC Traders', sponsor_label: 'Sponsor' }
  // The sponsor gave ₹10,000 to the event wallet.
  const sponsored = {
    trip_members: [...people, abc],
    fund_transactions: [...event.fund_transactions, { ...fund('s', 'ADD', 1000000, 21), note: 'Stage banner' }],
  } as never
  const named = (who: CopyWho, detailed = false, sponsors = true) => copyMessage({ event: { ...event, ...(sponsored as object) }, people, board: moneyBoard({ ...event, ...(sponsored as object) }, 'ACTUAL'), who, detailed, sponsors }).replace(/\u00a0/g, ' ')

  it('names them with what they gave, and with each note when there are details', () => {
    expect(named('EVERYONE')).toContain([LINE, '*Sponsors*', '🤝 ABC Traders (Sponsor) - ₹10,000✅', LINE, '*Total: ₹11,800*', '*Total Used: ₹1,600*'].join('\n'))
    expect(named('EVERYONE', true)).toContain('🤝 ABC Traders (Sponsor) - ₹10,000✅\n    • 21 Dec: ₹10,000 (Stage banner)\n')
    expect(named('BALANCES')).toContain('🤝 ABC Traders (Sponsor) - ₹10,000✅')
  })

  it('leaves out their money when they are hidden', () => {
    expect(named('EVERYONE', false, false)).not.toMatch(/Sponsor|ABC/)
    expect(named('EVERYONE', true, false)).toContain('*Total Paid: ₹1,800*\n*Total Used: ₹1,600*')
  })

  it('never asks them for a share or counts them as a person', () => {
    for (const who of ['OWES', 'GETS_BACK', 'NOT_PAID'] as const) expect(named(who)).not.toMatch(/Sponsor|ABC/)
    expect(named('NOT_PAID')).toContain('*Paid so far: 2 of 4*')
  })

  it('takes their money off what each person has to pay', () => {
    // ₹10,000 is more than the ₹1,600 that everything cost.
    expect(named('GETS_BACK', true)).toContain('1. Asha - ₹1,000 ✅\n    • Paid ₹1,000, share ₹0\n2. Chitra - ₹800 ✅')
    const part = { ...(sponsored as object), fund_transactions: [...event.fund_transactions, fund('s', 'ADD', 40000, 21)] } as Partial<TripDetails>
    expect(text('OWES', true, part)).toContain('1. Ben - ₹300 🚨\n    • Paid ₹0, share ₹300\n2. Dev - ₹300 🚨')
    expect(text('OWES', true, { ...part, per_head_paise: 90000 }, 'ACTUAL')).toContain('\nBy actual cost: everyone pays only their share, and sponsors pay ₹400\n')
  })
})
