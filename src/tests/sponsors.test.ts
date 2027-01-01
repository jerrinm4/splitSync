import { describe, expect, it } from 'vitest'
import { inWallet, personWallets } from '../lib/cash'
import { moneyBoard } from '../lib/expected'
import { createTripBackup } from '../lib/export'
import { averageShare, isSponsor, peopleOf, sponsorGave, sponsorsOf } from '../lib/sponsors'
import { sampleTrip } from '../../e2e/fixtures'
import type { CashHandover, TripDetails } from '../types/trip'

const [aarav] = sampleTrip.trip_members
const sponsor = { ...aarav!, id: 'abc', name: 'ABC Traders', sponsor_label: 'Food partner' }
const gift = (id: string, amount_paise: number) => ({ ...sampleTrip.fund_transactions[0]!, id, member_id: 'abc', transaction_type: 'ADD' as const, amount_paise })
const without: TripDetails = { ...sampleTrip, cash_handovers: [] }
/** ABC Traders gave ₹10,000 and later ₹2,000 to the event wallet. */
const event: TripDetails = { ...without, trip_members: [...sampleTrip.trip_members, sponsor], fund_transactions: [...sampleTrip.fund_transactions, gift('g1', 1000000), gift('g2', 200000)] }
const back = (amount_paise: number) => ({ id: 'c', member_id: 'abc', type: 'GIVE', amount_paise, occurred_at: '2026-12-29T05:00:00Z' }) as CashHandover

describe('sponsors', () => {
  it('are kept apart from the people who share the costs', () => {
    expect([isSponsor(sponsor), isSponsor(aarav), isSponsor({ sponsor_label: null }), isSponsor(undefined)]).toEqual([true, false, false, false])
    expect([sponsorsOf(event).map(({ id }) => id), peopleOf(event)]).toEqual([['abc'], sampleTrip.trip_members])
  })

  it('add to the event wallet, and lower what everyone else has to pay', () => {
    expect([sponsorGave(personWallets(event).abc!), inWallet(event) - inWallet(without)]).toEqual([1200000, 1200000])
    const [now, before] = [personWallets(event), personWallets(without)]
    for (const { id } of sampleTrip.trip_members) {
      // ₹12,000 for four people, and each has ₹3,900 to pay for.
      expect(now[id]).toEqual({ ...before[id], sponsored: 300000, share: 90000, balance: before[id]!.balance + 300000 })
    }
  })

  it('lower what the costs are for one person on average, and never below nothing', () => {
    const average = (costs: number) => averageShare(event, personWallets(event), costs)
    // ₹12,000 from the sponsor and four people.
    expect([average(1560000), average(1200000), average(500000)]).toEqual([90000, 0, 0])
    expect(averageShare(without, personWallets(without), 1560000)).toBe(390000)
  })

  describe('sponsor money', () => {
    const PEOPLE = ['a', 'b', 'c', 'd']
    const costing = (gave: number, splits: Record<string, number>, gaveBack = 0): TripDetails => ({
      ...without, trip_members: [...PEOPLE.map(id => ({ ...aarav!, id, name: id })), sponsor], fund_transactions: gave ? [gift('g', gave)] : [], cash_handovers: gaveBack ? [back(gaveBack)] : [],
      expenses: [{ ...sampleTrip.expenses[0]!, payment_source: 'TRIP_WALLET', paid_by_member_id: null, expense_payers: [], is_paid: true, status: 'ACTIVE', amount_paise: Object.values(splits).reduce((sum, part) => sum + part, 0),
        expense_splits: Object.entries(splits).map(([member_id, amount_paise]) => ({ member_id, amount_paise })) }],
    }) as TripDetails
    const sponsored = (trip: TripDetails) => { const wallets = personWallets(trip); return PEOPLE.map(id => wallets[id]!.sponsored) }

    it('is split equally, to the last paisa', () => {
      expect(sponsored(costing(1000, { a: 5000, b: 5000, c: 5000, d: 5000 }))).toEqual([250, 250, 250, 250])
      const parts = sponsored(costing(1001, { a: 5000, b: 5000, c: 5000 }))
      expect(parts.reduce((sum, part) => sum + part, 0)).toBe(1001)
      expect(Math.max(...parts.slice(0, 3)) - Math.min(...parts.slice(0, 3))).toBe(1)
      expect(parts[3]).toBe(0)
    })

    it('never pays more than the share of a person, and the others get what is over', () => {
      expect(sponsored(costing(1000, { a: 100, b: 5000, c: 5000 }))).toEqual([100, 450, 450, 0])
      expect(sponsored(costing(9000, { a: 100, b: 200 }))).toEqual([100, 200, 0, 0])
    })

    it('counts without what was given back to the sponsor', () => {
      expect(sponsored(costing(1000, { a: 5000, b: 5000 }, 400))).toEqual([300, 300, 0, 0])
      expect(sponsored(costing(1000, { a: 5000, b: 5000 }, 1000))).toEqual([0, 0, 0, 0])
    })

    it('does not change the amount per head', () => {
      const trip = { ...costing(1000, { a: 5000, b: 5000 }), per_head_paise: 6000 }
      const [head, actual] = [moneyBoard(trip, 'PER_HEAD'), moneyBoard(trip, 'ACTUAL')]
      expect([head.positions.a!.toPay, actual.positions.a!.toPay]).toEqual([6000, 4500])
    })
  })

  it('can get money back, which is then not a gift and not money to spend', () => {
    const returned = { ...event, cash_handovers: [back(200000)] }
    const board = moneyBoard(returned, 'ACTUAL')
    expect([sponsorGave(board.wallets.abc!), board.withPeople.people, inWallet(event) - board.inWallet]).toEqual([1000000, 0, 200000])
  })

  it('are in the backup with what they are called', () => {
    expect(createTripBackup(event).trip.members.map(member => member.sponsor_label)).toEqual([...sampleTrip.trip_members.map(() => null), 'Food partner'])
  })
})
