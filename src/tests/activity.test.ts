import { describe, expect, it } from 'vitest'
import { activityActor, activityMatches, completeLogs, describeActivity, type ActivityLog } from '../lib/activity'
import type { TripDetails } from '../types/trip'

const trip = {
  currency: 'INR', trip_members: [{ id: 'a', name: 'Aarav' }, { id: 'm', name: 'Maya' }],
  expense_categories: [{ id: 'food', name: 'Food' }], fund_transactions: [{ id: 'f1', member_id: 'm' }],
  expenses: [{ id: 'e1', title: 'Dinner', amount_paise: 30000, expense_date: '2026-09-22', payment_source: 'MEMBER', paid_by_member_id: 'm', split_method: 'EQUAL', note: 'Late', is_paid: true, category_id: 'food',
    expense_splits: [{ member_id: 'a', amount_paise: 15000 }, { member_id: 'm', amount_paise: 15000 }], expense_payers: [{ member_id: 'm', amount_paise: 30000 }] }],
} as unknown as TripDetails
const log = (values: Partial<ActivityLog>): ActivityLog => ({
  id: 'l', trip_id: 't', actor_user_id: 'u1', actor_email: 'maya@example.test', actor_name: 'Maya Rao', entity_type: 'EXPENSE', entity_id: 'e1',
  action: 'UPDATE', before_data: null, after_data: null, created_at: '2026-09-25T10:00:00Z', ...values,
})
const snapshot = (values = {}) => ({
  title: 'Dinner', amount_paise: 20000, expense_date: '2026-09-22', payment_source: 'TRIP_WALLET', paid_by_member_id: null, split_method: 'EQUAL', note: '', is_paid: true,
  category_id: null, category_name: null, receipt_url: null, payers: [], splits: [{ member_id: 'a', name: 'Aarav', amount_paise: 10000 }, { member_id: 'm', name: 'Maya', amount_paise: 10000 }], ...values,
})

describe('activity descriptions', () => {
  it('lists every changed value of an expense, including payer and shares', () => {
    const result = describeActivity(log({ before_data: snapshot(), after_data: snapshot({
      amount_paise: 30000, payment_source: 'MEMBER', category_id: 'gone', category_name: 'Meals',
      payers: [{ member_id: 'a', name: 'Aarav', amount_paise: 30000 }], splits: [{ member_id: 'a', name: 'Aarav', amount_paise: 30000 }],
    }) }), trip)
    expect(result).toMatchObject({ kind: 'CHANGED', verb: 'changed expense', subject: 'Dinner', amount: '₹300' })
    expect(result.changes).toEqual([
      { label: 'Amount', from: '₹200', to: '₹300' }, { label: 'Category', from: 'None', to: 'Meals' }, { label: 'Paid by', from: 'Shared wallet', to: 'Aarav' },
      { label: "Aarav's share", from: '₹100', to: '₹300' }, { label: "Maya's share", from: '₹100', to: 'Not included' },
    ])
  })

  it('keeps the full details of a deleted expense', () => {
    const result = describeActivity(log({ action: 'DELETE', before_data: snapshot({ note: 'Beach' }) }), trip)
    expect(result).toMatchObject({ kind: 'DELETED', verb: 'deleted expense', subject: 'Dinner', amount: '₹200' })
    expect(result.details).toEqual(expect.arrayContaining([{ label: 'Note', value: 'Beach' }, { label: 'Split (equal)', value: 'Aarav ₹100, Maya ₹100' }]))
  })

  it('recovers what changed in older entries from the next edit and the current expense', () => {
    const before = (values = {}) => ({ title: 'Dinner', amount_paise: 20000, expense_date: '2026-09-22', payment_source: 'TRIP_WALLET', paid_by_member_id: null, split_method: 'EQUAL', note: '', is_paid: true, category_id: 'food', ...values })
    const logs = completeLogs([
      log({ id: 'new', created_at: '2026-09-26T10:00:00Z', before_data: before({ note: 'Late' }), after_data: { title: 'Dinner', amount_paise: 30000 } }),
      log({ id: 'old', before_data: before(), after_data: { title: 'Dinner', amount_paise: 20000 } }),
      log({ id: 'made', action: 'CREATE', created_at: '2026-09-24T10:00:00Z', after_data: { title: 'Dinner', amount_paise: 20000 } }),
    ], trip)
    expect(describeActivity(logs[0]!, trip).changes).toEqual([{ label: 'Amount', from: '₹200', to: '₹300' }, { label: 'Paid by', from: 'Shared wallet', to: 'Maya' }])
    expect(describeActivity(logs[1]!, trip).changes).toEqual([{ label: 'Note', from: 'None', to: 'Late' }])
    expect(describeActivity(logs[2]!, trip).details).toContainEqual({ label: 'Category', value: 'Food' })
  })

  it('does not invent a payer change when an older entry had several payers', () => {
    const several = { ...trip, expenses: [{ ...trip.expenses[0]!, expense_payers: [{ member_id: 'm', amount_paise: 100 }, { member_id: 'a', amount_paise: 200 }] }] } as TripDetails
    const { expense_splits: _splits, expense_payers: _payers, ...row } = several.expenses[0]!
    const [entry] = completeLogs([log({ before_data: row, after_data: { title: 'Supper', amount_paise: 30000 } })], several)
    expect(describeActivity(entry!, several).changes).toEqual([{ label: 'Title', from: 'Dinner', to: 'Supper' }])
  })

  it('says so when an old entry recorded nothing useful', () => {
    expect(describeActivity(log({ entity_id: 'removed', after_data: { title: 'Dinner', amount_paise: 1 } }), trip).note).toMatch(/not recorded/)
  })

  it('explains wallet, group, sharing and UPI changes', () => {
    expect(describeActivity(log({ entity_type: 'FUND_TRANSACTION', entity_id: 'f1', action: 'ADD_FUNDS', after_data: { amount_paise: 5000, note: 'Advance' } }), trip))
      .toMatchObject({ kind: 'ADDED', verb: 'added to the wallet', subject: 'for Maya', amount: '₹50', details: [{ label: 'Note', value: 'Advance' }] })
    expect(describeActivity(log({ entity_type: 'GROUP', before_data: { name: 'Pair', members: ['Aarav'] }, after_data: { name: 'Pair', members: ['Aarav', 'Maya'] } }), trip).changes)
      .toEqual([{ label: 'Members', from: 'Aarav', to: 'Aarav, Maya' }])
    expect(describeActivity(log({ entity_type: 'GROUP', before_data: { name: 'Pair', amount_paise: null }, after_data: { name: 'Pair', amount_paise: 120000 } }), trip).changes)
      .toEqual([{ label: 'Amount per head', from: 'None', to: '₹1,200' }])
    expect(describeActivity(log({ entity_type: 'TRIP', before_data: { name: 'Goa', per_head_paise: 50000 }, after_data: { name: 'Goa', per_head_paise: null } }), trip).changes)
      .toEqual([{ label: 'Amount per person', from: '₹500', to: 'None' }])
    expect(describeActivity(log({ entity_type: 'TRIP', before_data: { name: 'Goa', has_pin: true }, after_data: { name: 'Goa', has_pin: true, share_pin_changed: true } }), trip).changes)
      .toEqual([{ label: 'Sharing PIN', from: 'Old PIN', to: 'New PIN' }])
    expect(describeActivity(log({ entity_type: 'UPI', before_data: { upi_id: 'a@bank' }, after_data: { upi_id: 'b@bank' } }), trip).changes).toEqual([{ label: 'UPI ID', from: 'a@bank', to: 'b@bank' }])
  })

  it('explains wallet money given to people, and whose money paid', () => {
    const cash = (action: string, note = '') => describeActivity(log({ entity_type: 'CASH', entity_id: 'c1', action, after_data: { amount_paise: 700000, note, member_id: 'm', member_name: 'Maya' } }), trip)
    expect(cash('GIVE_CASH', 'Groceries')).toMatchObject({ kind: 'ADDED', verb: 'gave wallet money', subject: 'to Maya', amount: '₹7,000', details: [{ label: 'Note', value: 'Groceries' }] })
    expect(cash('RETURN_CASH')).toMatchObject({ kind: 'CHANGED', verb: 'took back wallet money', subject: 'from Maya', details: [] })
    expect(describeActivity(log({ before_data: snapshot(), after_data: snapshot({ cash_member_id: 'm', cash_member_name: 'Maya' }) }), trip).changes)
      .toEqual([{ label: 'Paid by', from: 'Shared wallet', to: 'Maya (given money)' }])
    const paid = (given_paise?: number) => snapshot({ payment_source: 'MEMBER', payers: [{ member_id: 'm', name: 'Maya', amount_paise: 120000, given_paise }] })
    expect(describeActivity(log({ before_data: paid(), after_data: paid(70000) }), trip).changes).toEqual([{ label: 'Paid by', from: 'Maya', to: 'Maya (₹700 given money)' }])
  })

  it('says when own money is given back', () => {
    expect(describeActivity(log({ entity_type: 'FUND_TRANSACTION', entity_id: 'f1', action: 'REMOVE_FUNDS', after_data: { amount_paise: 105000, member_id: 'm', member_name: 'Maya' } }), trip))
      .toMatchObject({ verb: 'gave money back', subject: 'to Maya', amount: '₹1,050' })
  })

  it('says when someone becomes a sponsor, or is called something else', () => {
    const member = (before: string | null, after: string | null) => describeActivity(log({ entity_type: 'MEMBER', entity_id: 'm', before_data: { name: 'Maya', sponsor_label: before }, after_data: { name: 'Maya', sponsor_label: after } }), trip).changes
    expect(member(null, 'Sponsor')).toEqual([{ label: 'Sponsor', from: 'None', to: 'Sponsor' }])
    expect(member('Sponsor', 'Food partner')).toEqual([{ label: 'Sponsor', from: 'Sponsor', to: 'Food partner' }])
  })

  it('names the person and finds entries by changed values', () => {
    const entry = log({ before_data: snapshot(), after_data: snapshot({ amount_paise: 45000 }) })
    expect(activityActor(entry, 'u1')).toBe('You')
    expect(activityActor(entry, 'u2')).toBe('Maya Rao')
    expect(activityMatches(entry, describeActivity(entry, trip), '₹450')).toBe(true)
    expect(activityMatches(entry, describeActivity(entry, trip), 'hotel')).toBe(false)
  })
})
