import { describe, expect, it } from 'vitest'
import { afterSteps, expensesOf, leavingSteps, otherShares, returningSteps, takenOut, whyNotSponsor, type Leaving } from '../features/members/taking-part'
import { addsUp, closingSheet } from '../lib/closing'
import { moneyBoard } from '../lib/expected'
import { tripAccess } from '../lib/permissions'
import type { CashHandover, TripDetails } from '../types/trip'
import { bought, drinks, everyone, party, rupees } from './closing-event'

const access = tripAccess(party, 'owner')
const member = (trip: TripDetails, name = 'Chand') => trip.trip_members.find(({ id }) => id === name)!
const NOTHING: Leaving = { costs: 'NONE', day: '', out: [], money: 'SPONSOR', keep: 0 }
const leave = (values: Partial<Leaving>, trip = party) => {
  const leaving = { ...NOTHING, ...values }
  return afterSteps(trip, leavingSteps(trip, member(trip), leaving, expensesOf(trip, member(trip), access).free))
}
const result = (trip: TripDetails) => {
  const { label, amount } = moneyBoard(trip, 'ACTUAL').positions.Chand!
  // A sponsor pays nothing more and gets nothing back.
  return [...(member(trip).sponsor_label ? ['Sponsor', 0] : [label, Math.round(amount / 100)]), ...otherShares(party, trip, 'Chand').map(({ after }) => Math.round(after / 100))]
}

describe('someone who is not taking part', () => {
  it('is in every expense that can be changed here, and lists the others', () => {
    const own = bought('Only for Chand', 50, '2026-12-31', ['Chand'])
    const shares = bought('By shares', 90, '2026-12-31', ['Chand', 'Nila'], { split_method: 'CUSTOM' })
    const trip = { ...party, expenses: [...party.expenses, own, shares, bought('Without', 90, '2026-12-31', ['Nila'])] }
    const { free, byHand } = expensesOf(trip, member(trip), access)
    expect(free.map(({ id }) => id)).toEqual(['Garden', 'Beer', 'Lights', 'Cake'])
    expect(byHand.map(({ id }) => id)).toEqual(['Only for Chand', 'By shares'])
    expect(expensesOf(party, member(party), tripAccess({ ...party, closed_at: '2027-01-01' }, 'owner')).free).toEqual([])
  })

  // Every amount of the table in the plan: what this person pays or gets, and what the others pay.
  it('becomes a sponsor, so nobody owes anyone and the others pay almost the same', () => {
    expect(result(party)).toEqual(['Owes', 177, 2676, 2142])
    const after = leave({})
    expect(member(after)).toMatchObject({ status: 'INACTIVE', sponsor_label: 'Sponsor' })
    expect(after.expenses.every(({ expense_splits }) => expense_splits.every(({ member_id }) => member_id !== 'Chand'))).toBe(true)
    expect(result(after)).toEqual(['Sponsor', 0, 2697, 2118])
    expect([closingSheet(after).give, closingSheet(after).collect].flat().flatMap(line => 'member' in line ? [line.member] : line.people)).not.toContainEqual(expect.objectContaining({ id: 'Chand' }))
    expect(addsUp(closingSheet(after))).toBe(true)
    expect(closingSheet(after).people).toBe(15)
  })

  it('gets all the money back', () => {
    const after = leave({ money: 'BACK' })
    expect(member(after)).toMatchObject({ status: 'INACTIVE', sponsor_label: null })
    expect(after.fund_transactions).toEqual(party.fund_transactions)
    expect(result(after)).toEqual(['Gets back', 2500, 2864, 2284])
    expect(closingSheet(after).give.map(({ member: { name } }) => name)).toContain('Chand')
  })

  it('leaves only a part, and the rest is given back at once', () => {
    const after = leave({ money: 'PART', keep: rupees(1000) })
    expect(after.fund_transactions.at(-1)).toMatchObject({ member_id: 'Chand', transaction_type: 'REMOVE', amount_paise: rupees(1500) })
    expect(result(after)).toEqual(['Sponsor', 0, 2797, 2218])
    expect(moneyBoard(party, 'ACTUAL').inWallet - moneyBoard(after, 'ACTUAL').inWallet).toBe(rupees(1500))
  })

  it('pays for the days they were there', () => {
    const { free } = expensesOf(party, member(party), access)
    expect(takenOut(free, { ...NOTHING, costs: 'UNTIL', day: '2026-12-30' }).map(({ id }) => id)).toEqual(['Lights', 'Cake'])
    const after = leave({ costs: 'UNTIL', day: '2026-12-30' })
    expect(member(after)).toMatchObject({ status: 'INACTIVE', sponsor_label: null })
    const [label, amount, ...others] = result(after)
    expect([label, ...others]).toEqual(['Gets back', 2744, 2209])
    expect(amount).toBe(Math.floor((rupees(2500) - moneyBoard(after, 'ACTUAL').wallets.Chand!.share) / 100))
  })

  it('pays for the chosen expenses', () => {
    const after = leave({ costs: 'CHOSEN', out: ['Beer'] })
    expect(after.expenses.find(({ id }) => id === 'Beer')!.expense_splits.map(({ member_id }) => member_id)).toEqual(drinks.filter(name => name !== 'Chand'))
    expect(after.expenses.find(({ id }) => id === 'Garden')!.expense_splits).toHaveLength(everyone.length)
  })

  it('cannot be a sponsor after buying something or with event money in hand', () => {
    const why = (values: object, byHand = []) => whyNotSponsor({ ...party, ...values } as TripDetails, member(party), moneyBoard({ ...party, ...values } as TripDetails, 'ACTUAL'), byHand)
    expect(why({})).toBeUndefined()
    expect(why({ expenses: [...party.expenses, bought('Ice', 90, '2026-12-30', everyone, { payment_source: 'MEMBER', paid_by_member_id: 'Chand', expense_payers: [{ member_id: 'Chand', amount_paise: 9000 }] })] })).toContain('Chand bought something')
    expect(why({ cash_handovers: [{ id: 'h', member_id: 'Chand', type: 'GIVE', amount_paise: 50000, occurred_at: '2026-12-30T10:00:00Z' } as CashHandover] })).toContain('given money in hand')
    expect(whyNotSponsor(party, member(party), moneyBoard(party, 'ACTUAL'), [party.expenses[0]!])).toBe('Chand is still in 1 expense.')
  })
})

describe('someone who takes part again', () => {
  const gone = leave({})

  it('is back in the chosen expenses and no sponsor any more', () => {
    const back = afterSteps(gone, returningSteps(member(gone), gone.expenses, false))
    expect(member(back)).toMatchObject({ status: 'ACTIVE', sponsor_label: null })
    expect(result(back)).toEqual(result(party))
    const one = afterSteps(gone, returningSteps(member(gone), [gone.expenses[1]!], false))
    expect(one.expenses.filter(({ expense_splits }) => expense_splits.some(({ member_id }) => member_id === 'Chand')).map(({ id }) => id)).toEqual(['Beer'])
  })

  it('can stay a sponsor', () => {
    const back = afterSteps(gone, returningSteps(member(gone), [], true))
    expect(member(back)).toMatchObject({ status: 'ACTIVE', sponsor_label: 'Sponsor' })
  })
})
