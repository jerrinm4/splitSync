import { describe, expect, it } from 'vitest'
import { inWallet, personWallets } from '../lib/cash'
import { moneyBoard } from '../lib/expected'
import { createTripBackup } from '../lib/export'
import { isSponsor, peopleOf, sponsorGave, sponsorsOf } from '../lib/sponsors'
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

  it('add to the event wallet, and change nothing for anyone else', () => {
    expect([sponsorGave(personWallets(event).abc!), inWallet(event) - inWallet(without)]).toEqual([1200000, 1200000])
    const { abc: _abc, ...others } = personWallets(event)
    expect(others).toEqual(personWallets(without))
    for (const view of ['PER_HEAD', 'ACTUAL'] as const) {
      const [now, before] = [moneyBoard(event, view), moneyBoard(without, view)]
      expect([now.toCollect, now.toGive, now.settled, now.withPeople]).toEqual([before.toCollect, before.toGive, before.settled, before.withPeople])
    }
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
