import { describe, expect, it } from 'vitest'
import { describeActivity, type ActivityLog } from '../lib/activity'
import { addsUp, closingSheet } from '../lib/closing'
import { closingMessage } from '../lib/closing-message'
import { hasPerHead, moneyBoard } from '../lib/expected'
import { tripAccess } from '../lib/permissions'
import type { CashHandover, TripDetails } from '../types/trip'
import { added, bought, drinks, everyone, party, rupees } from './closing-event'

const sheet = closingSheet(party)
const change = (values: object) => closingSheet({ ...party, ...values } as TripDetails)
const handed = (member_id: string, type: string, amount: number) => ({ id: `${member_id}-${type}-${amount}`, member_id, type, amount_paise: rupees(amount), occurred_at: '2026-12-31T10:00:00Z' }) as CashHandover
const whole = (amount: number) => Math.round(amount / 100)
/** What is in the wallet, comes in and goes out is exactly what is left. Nothing is lost on the way. */
const expectSums = ({ result, give, collect, board }: typeof sheet) => {
  expect(result.wallet + result.collect.exact + result.hold.exact - result.give.exact).toBe(result.left.exact)
  expect(result.wallet + result.collect.amount + result.hold.amount - result.give.amount).toBe(result.left.amount)
  expect(collect.reduce((sum, { amount, people }) => sum + amount * people.length, 0)).toBe(result.collect.amount)
  expect(give.reduce((sum, { amount }) => sum + amount, 0)).toBe(result.give.amount)
  expect(board.leftAfter).toBe(result.left.amount)
}

describe('the closing sheet', () => {
  it('shows what it cost, for each group, and how much of it sponsors pay', () => {
    expect([sheet.expenses, whole(sheet.spent), sheet.people, sheet.settled, whole(sheet.sponsorMoney), whole(sheet.sponsorUsed)]).toEqual([4, 42218, 16, 0, 1000, 1000])
    expect(sheet.costs.map(({ name, people, costs, sponsored, share }) => [name, people.length, costs, sponsored, share])).toEqual([['Drinks', 13, 273888, 6250, 267638], ['Dry', 3, 220418, 6250, 214168]])
  })

  it('says who has to pay, people with the same reason together', () => {
    expect(sheet.collect.map(({ name, people, putIn, amount }) => [name, people.length, whole(putIn), whole(amount)])).toEqual([['Drinks', 7, 2500, 177], ['Drinks', 1, 2000, 677], ['Dry', 3, 2000, 142]])
    expect(sheet.collect[0]!.exact).toBe(17639)
  })

  it('says who gets money back, the most first', () => {
    expect(sheet.give.map(({ member, putIn, amount }) => [member.name, whole(putIn), whole(amount)])).toEqual([['Kiran', 7050, 4373], ['Anil', 4902, 2225], ['Latha', 3000, 323], ['Bala', 2950, 273], ['Mohan', 2900, 223]])
  })

  it('adds up, exact and rounded, and says what has to come in first', () => {
    expect([whole(sheet.result.wallet), whole(sheet.result.collect.amount), whole(sheet.result.give.amount), whole(sheet.result.left.amount), sheet.result.left.exact]).toEqual([5084, 2342, 7417, 9, 0])
    expect(whole(sheet.missing)).toBe(2333)
    expect(addsUp(sheet)).toBe(true)
    expectSums(sheet)
  })

  it('shows how the costs grew day by day', () => {
    expect(sheet.columns).toEqual(['Drinks', 'Dry'])
    expect(sheet.days.map(({ day, spent, shares }) => [day, whole(spent), ...shares.map(whole)])).toEqual([['2026-12-30', 25951, 1722, 1188], ['2026-12-31', 8817, 2273, 1739], ['2027-01-01', 7450, 2739, 2204]])
  })

  it('needs no groups', () => {
    const plain = change({ trip_member_groups: [], expenses: [bought('Food', 1600, '2026-12-30', everyone)] })
    expect(plain.costs.map(({ name, people }) => [name, people.length])).toEqual([['Everyone', 16]])
    expect(plain.columns).toEqual(['Everyone'])
    const two = change({ trip_member_groups: [], expenses: party.expenses })
    expect(two.costs.map(({ name, people }) => [name, people.length])).toEqual([['', 13], ['', 3]])
    expect(two.collect.map(({ name }) => name)).toEqual(['', '', ''])
  })

  it('shows a range when people in a group have many different shares', () => {
    const mixed = change({ expenses: [1, 2, 3, 4, 5].map(size => bought(`Part ${size}`, 100 * size, '2026-12-30', drinks.slice(0, size))) })
    expect(mixed.costs).toHaveLength(1)
    expect(mixed.costs[0]!.lowest).toBeLessThan(mixed.costs[0]!.highest)
    expectSums(mixed)
  })

  it('counts wallet money that people still have, without what is theirs to keep', () => {
    const held = change({ cash_handovers: [handed('Chand', 'GIVE', 800), handed('Kiran', 'GIVE', 1000)] })
    expect(held.hold.map(({ member, given, inHand, toReturn }) => [member.name, whole(given), whole(inHand), whole(toReturn)])).toEqual([['Chand', 800, 800, 800]])
    // Bala paid more than the share, and keeps that. The lines give exactly the amount above them.
    const more = change({ cash_handovers: [handed('Chand', 'GIVE', 800), handed('Bala', 'GIVE', 800)] })
    expect(more.hold.map(({ member, amount }) => [member.name, amount])).toEqual([['Bala', 52700], ['Chand', 80000]])
    expect(more.result.hold.amount).toBe(132700)
    // Kiran keeps the ₹1,000 as a part of what they get back.
    expect(held.give[0]).toMatchObject({ kept: rupees(1000), amount: rupees(3373) })
    expect(addsUp(held)).toBe(true)
    expectSums(held)
  })

  it('leaves sponsor money that nobody needed in the wallet', () => {
    const rich = change({ fund_transactions: [...party.fund_transactions.filter(({ member_id }) => member_id !== 'Shop'), added('Shop', 50000)] })
    expect([whole(rich.sponsorUsed), whole(rich.result.left.exact), rich.result.collect.people]).toEqual([42218, 50000 - 42218, 0])
    expect(addsUp(rich)).toBe(true)
    expectSums(rich)
  })

  it('finds a planned expense and one that is in nobody\'s share', () => {
    const wrong = change({ expenses: [...party.expenses, bought('Later', 500, '2027-01-01', everyone, { is_paid: false }), bought('Nobody', 90, '2027-01-01', everyone, { expense_splits: [] })] })
    expect(wrong.checks).toEqual({ planned: { count: 1, amount: rupees(500) }, unshared: rupees(90) })
    expect(addsUp(wrong)).toBe(false)
    expectSums(wrong)
  })

  it('keeps the settled people and the ones who did not come apart', () => {
    const done = change({
      trip_members: [...party.trip_members, { id: 'Zoya', name: 'Zoya', status: 'INACTIVE', sponsor_label: null }], cash_handovers: [],
      fund_transactions: [...party.fund_transactions, { ...added('Jaya', 677), id: 'more' }],
    })
    expect([done.settled, done.done.map(({ member }) => member.name), done.absent.map(({ name }) => name)]).toEqual([2, ['Jaya'], ['Zoya']])
  })

  it('is empty before anything was spent', () => {
    const empty = change({ expenses: [], fund_transactions: [] })
    expect([empty.spent, empty.costs, empty.collect, empty.give, empty.days, empty.result.left.amount]).toEqual([0, [], [], [], [], 0])
    expect(addsUp(empty)).toBe(true)
  })
})

describe('the message of the closing sheet', () => {
  const text = (names: boolean, trip = party) => closingMessage(trip, closingSheet(trip), names).replace(/\u00a0/g, ' ')

  it('is about groups and names nobody', () => {
    const message = text(false)
    expect(message).toContain('4 expenses: ₹42,218\nPaid by sponsors: ₹1,000\n')
    expect(message).toContain("*Each person's share*\nDrinks, 13 people: ₹2,677\nDry, 3 people: ₹2,142\n")
    expect(message).toContain('*🚨 Left to pay 🚨*\nDrinks, paid ₹2,500: ₹177 each (7 people)\nDrinks, paid ₹2,000: ₹677 (1 person)\nDry, paid ₹2,000: ₹142 each (3 people)\n*Total left to pay: ₹2,342*\n')
    expect(message).toContain('*✅ Gets back ✅*\n5 people\n*Total to give back: ₹7,417*\n')
    for (const name of [...everyone, 'Shop']) expect(message).not.toContain(name)
  })

  it('has the names when they are asked for', () => {
    expect(text(true)).toContain('Dry, paid ₹2,000: ₹142 each (3 people)\n    • Nila, Omar, Priya\n')
    expect(text(true)).toContain('1. Kiran - ₹4,373\n    • Paid ₹7,050, share ₹2,677\n')
  })

  it('says that all is settled', () => {
    const even = { ...party, trip_members: party.trip_members.filter(({ id }) => id !== 'Shop'), expenses: [bought('Food', 3200, '2026-12-30', everyone)], fund_transactions: everyone.map(name => added(name, 200)) }
    expect(text(false, even)).toContain('*Everyone is settled ✅*')
  })
})

describe('a closed event', () => {
  const closed = { ...party, closed_at: '2027-01-01T18:00:00Z' }

  it('cannot get new or other expenses, also from the owner', () => {
    const [open, shut] = [tripAccess(party, 'owner'), tripAccess(closed, 'owner')]
    expect([open.closed, open.can('expenses.add'), open.canEditExpense(party.expenses[0]!), open.canDeleteExpense(party.expenses[0]!)]).toEqual([false, true, true, true])
    expect([shut.closed, shut.can('expenses.add'), shut.canEditExpense(party.expenses[0]!), shut.canDeleteExpense(party.expenses[0]!)]).toEqual([true, false, false, false])
    expect([shut.can('wallet.add'), shut.can('settings')]).toEqual([true, true])
  })

  it('shows the actual cost on every page', () => {
    expect([hasPerHead(party), hasPerHead(closed)]).toEqual([true, false])
    expect(moneyBoard(closed, 'PER_HEAD').positions).toEqual(moneyBoard(party, 'ACTUAL').positions)
  })

  it('is named in the activity log', () => {
    const log = (before: unknown, after: unknown) => describeActivity({ id: 'l', action: 'TRIP_UPDATED', entity_type: 'TRIP', entity_id: 't', before_data: { name: 'Party', closed_at: before }, after_data: { name: 'Party', closed_at: after }, created_at: '2027-01-01T18:00:00Z' } as unknown as ActivityLog, party as never)
    expect(log(null, closed.closed_at).verb).toBe('closed event')
    expect(log(closed.closed_at, null).verb).toBe('opened again event')
  })
})
