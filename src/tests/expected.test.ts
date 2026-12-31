import { describe, expect, it } from 'vitest'
import { describeAmount } from '../lib/balance-text'
import { personWallets } from '../lib/cash'
import { collectionTotals, expectedByMember, expectedCost, hasPerHead, moneyBoard, moveOutOfOtherGroups } from '../lib/expected'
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
const people = (event: TripDetails) => Object.fromEntries(Object.entries(expectedByMember(event, personWallets(event))).map(([id, { group: own, expected, paid, left }]) => [id, [own?.name, expected, paid, left]]))
const totals = (event: TripDetails) => collectionTotals(event, personWallets(event))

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

describe('the number board', () => {
  const give = (member_id: string, amount_paise: number) => ({ id: `h${amount_paise}`, member_id, type: 'GIVE', amount_paise, note: null, occurred_at: '2026-12-02T10:00:00Z' })
  const wallet = (title: string, amount_paise: number, shares: Record<string, number>) => ({
    id: title, title, amount_paise, is_paid: true, status: 'ACTIVE', payment_source: 'TRIP_WALLET', expense_payers: [], expense_splits: Object.entries(shares).map(([member_id, share]) => ({ member_id, amount_paise: share })),
  })
  const tiles = (event: TripDetails, view: 'PER_HEAD' | 'ACTUAL') => { const { toCollect, toGive, settled, inWallet, withPeople } = moneyBoard(event, view); return { toCollect, toGive, settled, inWallet, withPeople } }

  it('gives back what is above the amount per head, or above the real cost at the end', () => {
    // The group amount is ₹2,500, the share so far ₹1,800, and Asha put in ₹3,550.
    const event = make({ trip_members: [{ id: 'asha', status: 'ACTIVE' }], trip_member_groups: [group('g', 'All', 250000, ['asha'])], fund_transactions: [fund('asha', 'ADD', 355000)], expenses: [wallet('Hall', 180000, { asha: 180000 })] })
    expect(tiles(event, 'PER_HEAD')).toEqual({ toCollect: { people: 0, amount: 0 }, toGive: { people: 1, amount: 105000 }, settled: 0, inWallet: 175000, withPeople: { people: 0, amount: 0 } })
    expect(tiles(event, 'ACTUAL').toGive).toEqual({ people: 1, amount: 175000 })
  })

  it('asks for the share when the costs are higher than the amount per head', () => {
    const event = make({ trip_member_groups: [], fund_transactions: [fund('dev', 'ADD', 30000)], expenses: [wallet('Hall', 45000, { dev: 45000 })] })
    for (const view of ['PER_HEAD', 'ACTUAL'] as const) expect(moneyBoard(event, view).positions.dev).toMatchObject({ needed: 45000, toPay: 15000, label: 'Owes' })
  })

  it('keeps apart what is given back and what is only with people to spend', () => {
    const event = make({
      per_head_paise: null, trip_member_groups: [], fund_transactions: [fund('asha', 'ADD', 100000), fund('ben', 'ADD', 100000)],
      cash_handovers: [give('ben', 30000), give('chitra', 50000)], expenses: [wallet('Hall', 80000, { asha: 20000, ben: 20000, chitra: 20000, dev: 20000 })],
    })
    // Ben would get back ₹800 and has ₹300 of it in hand already. Chitra owes a share and has ₹500 that has to come back.
    expect(tiles(event, 'ACTUAL')).toEqual({ toCollect: { people: 2, amount: 40000 }, toGive: { people: 2, amount: 80000 + 50000 }, settled: 0, inWallet: 40000, withPeople: { people: 1, amount: 50000 } })
    const { toCollect, toGive, inWallet, withPeople } = moneyBoard(event, 'ACTUAL')
    expect(inWallet + toCollect.amount + withPeople.amount).toBe(toGive.amount)
  })

  it('shows all money a buyer has, also when a part of it is what they would get back', () => {
    const event = make({ per_head_paise: null, trip_member_groups: [], fund_transactions: [fund('asha', 'ADD', 100000), fund('ben', 'ADD', 20000)], cash_handovers: [give('ben', 50000)] })
    expect(moneyBoard(event, 'ACTUAL').positions.ben).toMatchObject({ label: 'Settled', holding: 50000, toReturn: 30000 })
    expect(tiles(event, 'ACTUAL').withPeople).toEqual({ people: 1, amount: 50000 })
  })

  it('knows whether there is an amount per head to choose', () => {
    expect([make(), make({ trip_member_groups: [] }), make({ per_head_paise: null }), make({ per_head_paise: null, trip_member_groups: [group('g3', 'Car', null, [])] })].map(hasPerHead)).toEqual([true, true, true, false])
  })

  it('does not count sponsors as people', () => {
    const event = make({
      trip_members: [{ id: 'asha', status: 'ACTIVE' }, { id: 'abc', status: 'ACTIVE', sponsor_label: 'Sponsor' }], trip_member_groups: [], fund_transactions: [fund('asha', 'ADD', 30000), fund('abc', 'ADD', 500000)],
      expenses: [wallet('Dinner', 20000, { asha: 20000 })],
    })
    expect(tiles(event, 'PER_HEAD')).toMatchObject({ toCollect: { people: 0 }, toGive: { people: 0 }, settled: 1 })
    expect(Object.keys(people(event))).toEqual(['asha'])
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
    expect(describeAmount(12550, 0)).toMatchObject({ label: 'Owes', amount: 12550 })
    expect(describeAmount(0, 12550)).toMatchObject({ label: 'Gets back', amount: 12550 })
    expect(describeAmount(0, 0)).toMatchObject({ label: 'Settled', amount: 0 })
  })
})
