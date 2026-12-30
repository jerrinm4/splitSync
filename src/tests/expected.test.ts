import { describe, expect, it } from 'vitest'
import { describeBalance } from '../lib/balance-text'
import { calculateMemberBalances } from '../lib/balances'
import { collectionTotals, expectedByMember, expectedCost, moveOutOfOtherGroups } from '../lib/expected'
import { amountText, parseOptionalAmount } from '../lib/money'
import { createTripSchema } from '../lib/validation'
import type { TripDetails } from '../types/trip'

const group = (id: string, name: string, amount_paise: number | null, member_ids: string[], day = 1) => ({ id, name, amount_paise, member_ids, created_at: `2026-12-0${day}T10:00:00Z` })
const fund = (member_id: string, transaction_type: string, amount_paise: number) => ({ member_id, transaction_type, amount_paise, status: 'ACTIVE' })
const drinks = group('g1', 'With alcohol', 120000, ['asha', 'ben'])
const dry = group('g2', 'Without alcohol', 50000, ['chitra'], 2)
const make = (values: object = {}) => ({
  trip_members: ['asha', 'ben', 'chitra', 'dev'].map(id => ({ id, status: 'ACTIVE' })), trip_member_groups: [drinks, dry], per_head_paise: 30000, expenses: [], fund_transactions: [], ...values,
}) as unknown as TripDetails
const balancesOf = (event: TripDetails) => calculateMemberBalances(event.trip_members, event.expenses, event.fund_transactions)
const people = (event: TripDetails) => Object.fromEntries(Object.entries(expectedByMember(event, balancesOf(event))).map(([id, { group: own, expected, paid, left }]) => [id, [own?.name, expected, paid, left]]))
const totals = (event: TripDetails) => collectionTotals(event, balancesOf(event))

describe('what each person should pay', () => {
  it('uses the group amount, and the event amount for everyone else', () => {
    expect(people(make())).toEqual({
      asha: ['With alcohol', 120000, 0, 120000], ben: ['With alcohol', 120000, 0, 120000], chitra: ['Without alcohol', 50000, 0, 50000], dev: [undefined, 30000, 0, 30000],
    })
  })

  it('asks for nothing when no amount is set, also on copies saved before amounts existed', () => {
    for (const event of [make({ per_head_paise: null, trip_member_groups: [group('g3', 'Car', null, ['asha'])] }), make({ per_head_paise: undefined, trip_member_groups: [{ ...drinks, amount_paise: undefined }] })]) {
      expect(people(event)).toEqual({})
      expect(totals(event).lines).toEqual([])
    }
  })

  it('counts wallet money, withdrawals and expenses paid for others, and never goes below zero left', () => {
    const event = make({
      fund_transactions: [fund('asha', 'ADD', 50000), fund('asha', 'REMOVE', 10000), fund('chitra', 'ADD', 80000)],
      expenses: [{ amount_paise: 120000, is_paid: true, status: 'ACTIVE', payment_source: 'MEMBER', expense_payers: [{ member_id: 'ben', amount_paise: 120000 }], expense_splits: [] }],
    })
    expect(people(event)).toMatchObject({ asha: ['With alcohol', 120000, 40000, 80000], ben: ['With alcohol', 120000, 120000, 0], chitra: ['Without alcohol', 50000, 80000, 0] })
    // The extra money from Chitra does not hide what Asha and Dev still have to pay.
    expect(totals(event)).toMatchObject({ expected: 320000, left: 110000, collected: 210000 })
  })

  it('leaves out disabled members, and shows a group before anyone is in it', () => {
    const event = make({ trip_members: [{ id: 'asha', status: 'INACTIVE' }, { id: 'dev', status: 'ACTIVE' }] })
    expect(Object.keys(people(event))).toEqual(['dev'])
    expect(totals(event).lines.map(line => [line.name, line.people, line.expected])).toEqual([['With alcohol', 0, 0], ['Without alcohol', 0, 0], ['Everyone else', 1, 30000]])
    expect(totals(make({ trip_member_groups: [] })).lines.map(line => [line.name, line.people])).toEqual([['Everyone', 4]])
  })

  it('counts the older group when someone ended up in two', () => {
    expect(people(make({ trip_member_groups: [{ ...dry, member_ids: ['asha', 'chitra'] }, drinks] })).asha).toEqual(['With alcohol', 120000, 0, 120000])
  })

  it('moves people out of other groups with an amount only', () => {
    const groups = make({ trip_member_groups: [drinks, dry, group('g3', 'Car', null, ['asha', 'chitra'])] }).trip_member_groups
    expect(moveOutOfOtherGroups(groups, ['asha', 'chitra'], 'g2')).toEqual([{ groupId: 'g1', memberIds: ['ben'] }])
    expect(moveOutOfOtherGroups(groups, ['dev'])).toEqual([])
  })
})

describe('typing amounts', () => {
  it('accepts an empty amount and refuses a wrong one', () => {
    expect(['', '  ', '500', '99.5', '0', '-5', 'abc', '1.234'].map(parseOptionalAmount)).toEqual([null, null, 50000, 9950, undefined, undefined, undefined, undefined])
    expect([null, undefined, 50000, 9950, 1999].map(amountText)).toEqual(['', '', '500', '99.50', '19.99'])
  })

  it('checks the groups of a new event', () => {
    const check = (groups: { name: string; amount: string }[], perHead = '') => {
      const result = createTripSchema.safeParse({ name: 'Party', kind: 'PARTY', currency: 'INR', perHead, groups })
      return result.success ? [] : result.error.issues.map(issue => issue.path.join('.'))
    }
    expect(check([])).toEqual([])
    expect(check([{ name: 'With alcohol', amount: '1200' }, { name: 'Car', amount: '' }, { name: '', amount: '' }], '500')).toEqual([])
    expect(check([{ name: '', amount: '1200' }])).toEqual(['groups.0.name'])
    expect(check([{ name: 'Veg', amount: '' }, { name: 'veg', amount: '' }, { name: 'All', amount: '' }])).toEqual(['groups.1.name', 'groups.2.name'])
    expect(check([{ name: 'Veg', amount: '0' }], '-1')).toEqual(['perHead', 'groups.0.amount'])
  })
})

describe('what the event will cost', () => {
  const spent = (category_id: string | null, amount_paise: number) => ({ category_id, amount_paise })
  const categories = [{ id: 'stay', estimated_amount_paise: 100000 }, { id: 'food', estimated_amount_paise: 50000 }, { id: 'fuel', estimated_amount_paise: 0 }]

  it('uses the budget, or what is spent and planned when that is more', () => {
    expect(expectedCost([], categories)).toBe(150000)
    expect(expectedCost([spent('stay', 40000), spent('food', 70000), spent('fuel', 9000)], categories)).toBe(100000 + 70000 + 9000)
  })

  it('adds expenses without a category, also when their category was deleted', () => {
    expect(expectedCost([spent(null, 500), spent('deleted', 700)], categories)).toBe(151200)
    expect(expectedCost([spent(null, 500)], [])).toBe(500)
  })
})

describe('a balance in words', () => {
  it('says who owes and who gets back, never with a minus', () => {
    expect(describeBalance(-12550)).toMatchObject({ label: 'Owes', amount: 12550 })
    expect(describeBalance(12550)).toMatchObject({ label: 'Gets back', amount: 12550 })
    expect(describeBalance(0)).toMatchObject({ label: 'Settled', amount: 0 })
  })
})
