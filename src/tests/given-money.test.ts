import { describe, expect, it } from 'vitest'
import { copyCounts, copyMessage, type CopyWho } from '../lib/copy-summary'
import { isSettled, moneyBoard, settleStep, type MoneyView } from '../lib/expected'
import { isOwn, moneyHistory, passbook } from '../lib/member-money'
import { calculateEqualSplits } from '../lib/money'
import { paidParts, savedChoice, type PaidWith } from '../lib/paid-with'
import { listText, settleParts } from '../lib/settle-text'
import { spendLimit } from '../lib/spend-limit'
import { peopleOf } from '../lib/sponsors'
import type { CashHandover, Expense, FundTransaction, TripDetails } from '../types/trip'

const rupees = (amount: number) => amount * 100
const at = (day: number, hour = 10) => `2026-12-${day}T${String(hour).padStart(2, '0')}:00:00Z`

/** A real party with made-up names: 13 people pay ₹2,500, 3 pay ₹2,000, and a sponsor gave ₹1,000. Bala buys most things. */
const exact = ['Chand', 'Deepa', 'Esha', 'Farah', 'Gopal', 'Hari', 'Indu', 'Jaya']
const drinks = ['Bala', 'Anil', 'Kiran', 'Latha', 'Mohan', ...exact]
const dry = ['Nila', 'Omar', 'Priya']
const everyone = [...drinks, ...dry]
const shares = (total: number) => calculateEqualSplits(total, everyone).map(({ memberId, amountPaise }) => ({ member_id: memberId, amount_paise: amountPaise }))
const add = (member_id: string, amount: number, day = 27) => ({ id: `add-${member_id}`, member_id, transaction_type: 'ADD', amount_paise: rupees(amount), status: 'ACTIVE', note: '', occurred_at: at(day) }) as FundTransaction
const give = (member_id: string, amount: number, day: number, note: string) => ({ id: `give-${note}`, member_id, type: 'GIVE', amount_paise: rupees(amount), note, occurred_at: at(day, 14) }) as CashHandover
const wallet = (title: string, amount: number, day: number, values: object = {}) => ({
  id: title, title, amount_paise: rupees(amount), expense_date: `2026-12-${day}`, created_at: at(day, 12), is_paid: true, status: 'ACTIVE', category_id: null,
  payment_source: 'TRIP_WALLET', cash_member_id: null, expense_payers: [], expense_splits: shares(rupees(amount)), ...values,
}) as unknown as Expense
const withGiven = (title: string, amount: number, day: number) => wallet(title, amount, day, { cash_member_id: 'Bala' })
const party = {
  id: 't', name: 'Party', currency: 'INR', rounding_mode: 'FLOOR', per_head_paise: null, expense_categories: [],
  trip_members: [...everyone.map(name => ({ id: name, name, status: 'ACTIVE' })), { id: 'Shop', name: 'Shop', status: 'ACTIVE', sponsor_label: 'Sponsor' }],
  trip_member_groups: [{ id: 'a', name: 'Drinks', amount_paise: rupees(2500), member_ids: drinks, created_at: at(1) }, { id: 'b', name: 'Dry', amount_paise: rupees(2000), member_ids: dry, created_at: at(2) }],
  expenses: [
    wallet('Lights', 3550, 28, { payment_source: 'MEMBER', paid_by_member_id: 'Bala', expense_payers: [{ member_id: 'Bala', amount_paise: rupees(3550), given_paise: 0 }] }),
    withGiven('Drinks', 3250, 29), withGiven('Garden', 1400, 29), withGiven('Fireworks', 13300, 30), withGiven('Fuel', 300, 30),
    wallet('Cake', 1100, 29), wallet('Music', 2000, 30), wallet('Plates', 1000, 30),
  ],
  fund_transactions: [add('Anil', 3500), add('Mohan', 4100), ...exact.map(name => add(name, 2500)), ...dry.map(name => add(name, 2000)), add('Shop', 1000, 31)],
  cash_handovers: [give('Bala', 7000, 29, 'For expenses'), give('Bala', 11000, 30, 'From several people'), give('Bala', 2500, 30, 'By Gopal'), give('Bala', 5000, 31, 'For another expense'), give('Anil', 1000, 31, 'Extra')],
} as unknown as TripDetails

const board = moneyBoard(party, 'PER_HEAD')
const change = (values: Partial<TripDetails>) => moneyBoard({ ...party, ...values }, 'PER_HEAD')

describe('own money and given money of one person', () => {
  it('keeps the two apart and gives one result', () => {
    expect(board.wallets.Bala).toMatchObject({ own: rupees(3550), putIn: rupees(3550), given: rupees(25500), spent: rupees(18250), inHand: rupees(7250), over: 0 })
    expect(board.expected.Bala).toMatchObject({ expected: rupees(2500), paid: rupees(3550), extra: rupees(1050) })
    expect(board.positions.Bala!.settle).toEqual({ given: rupees(7250), pay: 0, back: rupees(1050), net: rupees(6200) })
    expect(settleParts(board.positions.Bala!, amount => `₹${amount / 100}`)).toBe('₹7250 given money left − ₹1050 paid extra')
    expect(listText(board.positions.Bala!)).toMatchObject({ label: 'Gives', amount: rupees(6200) })
    expect(isSettled(board.positions.Bala!)).toBe(false)
  })

  it('shows every entry of the given money with what was left, and none of it as own money', () => {
    expect(passbook(party, 'Bala').map(({ kind, day, amount, text, left }) => [day.getDate(), kind, text, amount / 100, left / 100])).toEqual([
      [29, 'GIVE', 'For expenses', 7000, 7000], [29, 'SPEND', 'Drinks', 3250, 3750], [29, 'SPEND', 'Garden', 1400, 2350],
      [30, 'GIVE', 'From several people', 11000, 13350], [30, 'GIVE', 'By Gopal', 2500, 15850], [30, 'SPEND', 'Fireworks', 13300, 2550], [30, 'SPEND', 'Fuel', 300, 2250],
      [31, 'GIVE', 'For another expense', 5000, 7250],
    ])
    expect(moneyHistory(party, 'Bala').filter(isOwn).map(({ kind, text, amount }) => [kind, text, amount / 100])).toEqual([['BUY', 'Lights', 3550]])
  })

  it('counts all money of the event on the board', () => {
    expect(board).toMatchObject({
      toCollect: { people: 2, amount: rupees(5000) }, toGive: { people: 1, amount: rupees(1600) }, inWallet: rupees(4000), withPeople: { people: 1, amount: rupees(7250) },
      // Everyone except Bala, the two who have to pay and the one who gets money back.
      settled: 12, leftAfter: rupees(13600),
    })
  })

  it('is settled after the entries that Settle makes, and the event keeps the same', () => {
    const settled = change({
      cash_handovers: [...party.cash_handovers!, { ...give('Bala', 7250, 31, 'Settled'), type: 'RETURN' }],
      fund_transactions: [...party.fund_transactions, { ...add('Bala', 1050, 31), transaction_type: 'REMOVE' }] as FundTransaction[],
    })
    expect(isSettled(settled.positions.Bala!)).toBe(true)
    expect(settled.positions.Bala).toMatchObject({ label: 'Settled', settle: { given: 0, pay: 0, back: 0, net: 0 } })
    expect([settled.inWallet, settled.leftAfter]).toEqual([rupees(4000 + 6200), board.leftAfter])
  })

  it('knows that money given to someone who paid the same extra changes nothing', () => {
    expect(board.positions.Anil).toMatchObject({ label: 'Settled', holding: 0, settle: { given: rupees(1000), back: rupees(1000), net: 0 } })
    expect(isSettled(board.positions.Anil!)).toBe(true)
  })

  it('offers the one step that clears someone, if this person may do it', () => {
    const all = { add: true, withdraw: true }
    const step = (name: string, can = all) => settleStep(board.positions[name]!, can)
    expect([step('Bala'), step('Kiran'), step('Mohan'), step('Chand')]).toEqual(['SETTLE', 'COLLECT', 'GIVE_BACK', undefined])
    // Clearing Bala also gives own money back.
    expect([step('Bala', { add: true, withdraw: false }), step('Kiran', { add: false, withdraw: true }), step('Mohan', { add: true, withdraw: false })]).toEqual([undefined, undefined, undefined])
  })

  it('writes the message for the group like before: only own payments', () => {
    const message = (who: 'EVERYONE' | 'BALANCES', detailed = true) => copyMessage({ event: party, people: peopleOf(party), board, who, detailed, sponsors: true }).replace(/\u00a0/g, ' ')
    expect(message('EVERYONE')).toContain('1. Bala - ₹3,550✅\n    • 28 Dec: ₹3,550 for Lights\n2. Anil - ₹3,500✅\n    • 27 Dec: ₹3,500 to wallet\n3. Kiran - ₹2,500 left 🚨\n')
    expect(message('EVERYONE')).toContain('🤝 Shop (Sponsor) - ₹1,000✅')
    expect(message('EVERYONE')).toContain('*Total Paid: ₹38,150*\n*Total Used: ₹25,900*')
    // The wallet, and what Bala and Anil have: 4,000 + 7,250 + 1,000.
    expect(message('EVERYONE')).toContain('*Remaining Balance: ₹12,250*')
    expect(message('BALANCES')).toContain('1. Bala - settled ✅\n    • Paid ₹3,550, amount per head ₹2,500\n')
    for (const text of [message('EVERYONE'), message('BALANCES')]) expect(text).not.toMatch(/given|in hand|got from|not used/i)
  })
})

describe('the message about balances, at every step until all is settled', () => {
  const message = (event: TripDetails, who: CopyWho, view: MoneyView, values: { detailed?: boolean; given?: boolean; sponsors?: boolean } = {}) =>
    copyMessage({ event, people: peopleOf(event), board: moneyBoard(event, view), who, detailed: false, ...values }).replace(/\u00a0/g, ' ')
  const takeOut = (member_id: string, amount: number) => ({ id: `out-${member_id}`, member_id, transaction_type: 'REMOVE', amount_paise: rupees(amount), status: 'ACTIVE', note: '', occurred_at: at(31, 18) }) as FundTransaction
  const giveBack = (member_id: string, amount: number) => ({ id: `back-${member_id}`, member_id, type: 'RETURN', amount_paise: rupees(amount), note: '', occurred_at: at(31, 18) }) as CashHandover

  it('counts wallet money that is theirs to keep as money they got back, so each line adds up', () => {
    // Anil put in ₹3,500 and was handed ₹1,000 of it again.
    expect(message(party, 'BALANCES', 'PER_HEAD', { detailed: true })).toContain('2. Anil - got back ₹1,000, settled ✅\n    • Paid ₹3,500, got back ₹1,000, amount per head ₹2,500\n')
    expect(message(party, 'GETS_BACK', 'ACTUAL', { detailed: true })).toContain('1. Anil - ₹943 ✅\n    • Paid ₹3,500, got back ₹1,000, share ₹1,557\n')
    expect(message(party, 'GOT_BACK', 'ACTUAL')).toContain('1. Anil - ₹1,000 ✅, ₹943 more to give\n')
  })

  it('says who has to return event money, and what is left after that, only when an admin wants it', () => {
    expect(message(party, 'BALANCES', 'PER_HEAD', { detailed: true })).toContain('1. Bala - settled ✅\n    • Paid ₹3,550, amount per head ₹2,500\n')
    expect(message(party, 'BALANCES', 'PER_HEAD')).not.toMatch(/return|after that/)
    const all = message(party, 'BALANCES', 'PER_HEAD', { detailed: true, given: true, sponsors: true })
    expect(all).toContain('1. Bala - ₹6,200 to return 💼\n    • Paid ₹3,550, amount per head ₹2,500, has ₹7,250 of the event\n')
    // The same four amounts as the number board: 4,000 in the wallet + 5,000 - 1,600 + 6,200.
    expect(all).toContain('*Total left to pay: ₹5,000*\n*Total to give back: ₹1,600*\n*Total to return: ₹6,200*\n*Left for the event after that: ₹13,600*')
  })

  it('has a message for the people with event money', () => {
    expect(message(party, 'HOLDS', 'PER_HEAD', { detailed: true })).toContain('1. Bala - ₹6,200 💼\n    • Got ₹25,500, spent ₹18,250, has ₹7,250\n    • ₹1,050 of it is theirs, they paid that extra\n')
    expect(message(party, 'HOLDS', 'PER_HEAD')).toContain('*Total to return: ₹6,200*')
  })

  it('says both when someone with event money still has to pay as well', () => {
    const event = { ...party, cash_handovers: [...party.cash_handovers!, give('Kiran', 800, 31, 'For ice')] }
    expect(message(event, 'BALANCES', 'PER_HEAD', { given: true })).toContain('3. Kiran - ₹2,500 left to pay 🚨, ₹800 to return 💼\n')
    expect(message(event, 'HOLDS', 'PER_HEAD')).toContain('2. Kiran - ₹800 💼, ₹2,500 left to pay 🚨\n')
  })

  it('moves people to "got back" when they are settled, and has nothing left to say in the end', () => {
    const event = { ...party, cash_handovers: [...party.cash_handovers!, giveBack('Bala', 7250)], fund_transactions: [...party.fund_transactions, takeOut('Bala', 1050), takeOut('Mohan', 1000)] }
    expect(message(event, 'BALANCES', 'PER_HEAD', { given: true })).toContain('1. Bala - got back ₹1,050, settled ✅\n')
    const got = message(event, 'GOT_BACK', 'PER_HEAD')
    expect(got).toContain('1. Bala - ₹1,050 ✅\n2. Anil - ₹1,000 ✅\n3. Mohan - ₹1,000 ✅, ₹600 more to give\n')
    expect(got).toContain('*Total given back: ₹3,050*\n*Still to give back: ₹600*')
    expect(copyCounts({ event, people: peopleOf(event), board: moneyBoard(event, 'PER_HEAD') })).toMatchObject({ GOT_BACK: 3, HOLDS: 0, GETS_BACK: 1 })
  })

  it('says so when someone got back too much', () => {
    const event = { ...party, fund_transactions: [...party.fund_transactions, takeOut('Chand', 300)] }
    expect(message(event, 'GOT_BACK', 'PER_HEAD')).toContain('Chand - ₹300 ✅, ₹300 left to pay 🚨')
  })
})

describe('the spend limit', () => {
  const limitOf = (values: Partial<TripDetails> = {}) => spendLimit({ ...party, ...values })!

  it('is the amount per head of everyone and what sponsors gave, without what is spent', () => {
    expect(limitOf()).toMatchObject({ perHead: { people: 16, amount: rupees(38500) }, sponsors: rupees(1000), limit: rupees(39500), spent: rupees(25900), left: rupees(13600), without: 0 })
  })

  it('takes what people paid extra out of the real money', () => {
    // 4,000 in the wallet, 7,250 with Bala and 1,000 with Anil. Bala, Anil and Mohan paid 1,050, 1,000 and 1,600 extra.
    const { moneyNow, extra, canSpend, toCollect, left } = limitOf()
    expect({ moneyNow, extra, canSpend, toCollect }).toEqual({ moneyNow: rupees(12250), extra: { people: 3, amount: rupees(3650) }, canSpend: rupees(8600), toCollect: { people: 2, amount: rupees(5000) } })
    // With what is still to collect, it is what is left to spend.
    expect(canSpend + toCollect.amount).toBe(left)
  })

  it('stays the same when people settle, because no money of the event is spent', () => {
    const settled = limitOf({
      cash_handovers: [...party.cash_handovers!, { ...give('Bala', 7250, 31, 'Settled'), type: 'RETURN' }],
      fund_transactions: [...party.fund_transactions, { ...add('Bala', 1050, 31), transaction_type: 'REMOVE' }] as FundTransaction[],
    })
    expect(settled).toMatchObject({ left: rupees(13600), canSpend: rupees(8600), moneyNow: rupees(11200), extra: { people: 2, amount: rupees(2600) } })
  })

  it('goes below zero above the limit, and does not count what is only planned', () => {
    expect(limitOf({ expenses: [...party.expenses, wallet('Stage', 14000, 31)] })).toMatchObject({ spent: rupees(39900), left: rupees(-400) })
    expect(limitOf({ expenses: [...party.expenses, wallet('Stage', 14000, 31, { is_paid: false })] })).toEqual(limitOf())
  })

  it('says who is not in it, and is not there without an amount per head', () => {
    expect(limitOf({ trip_member_groups: party.trip_member_groups!.slice(1) })).toMatchObject({ perHead: { people: 3, amount: rupees(6000) }, without: 13 })
    expect(spendLimit({ ...party, trip_member_groups: [] })).toBeUndefined()
  })
})

describe('one expense paid with both', () => {
  const split = wallet('Dinner', 9000, 31, { payment_source: 'MEMBER', paid_by_member_id: 'Bala', expense_payers: [{ member_id: 'Bala', amount_paise: rupees(9000), given_paise: rupees(7250) }] })

  it('counts each part once', () => {
    const event = { ...party, expenses: [...party.expenses, split] }
    const after = moneyBoard(event, 'PER_HEAD')
    expect(after.wallets.Bala).toMatchObject({ inHand: 0, over: 0, own: rupees(3550 + 1750) })
    expect(after.inWallet).toBe(rupees(4000))
    expect(passbook(event, 'Bala').at(-1)).toMatchObject({ kind: 'SPEND', text: 'Dinner', amount: rupees(7250), left: 0 })
    expect(moneyHistory(event, 'Bala').filter(isOwn).at(-1)).toMatchObject({ kind: 'BUY', text: 'Dinner', amount: rupees(1750) })
    const text = copyMessage({ event, people: peopleOf(event), board: after, who: 'EVERYONE', detailed: true }).replace(/\u00a0/g, ' ')
    expect(text).toContain('1. Bala - ₹5,300✅\n    • 28 Dec: ₹3,550 for Lights\n    • 31 Dec: ₹1,750 for Dinner\n2.')
  })

  it('takes what was spent above the given money as own money, from the last purchase', () => {
    const event = { ...party, expenses: [...party.expenses, withGiven('Dinner', 9000, 31)] }
    expect(moneyBoard(event, 'PER_HEAD').wallets.Bala).toMatchObject({ inHand: 0, over: rupees(1750), own: rupees(3550 + 1750) })
    expect(passbook(event, 'Bala').at(-1)).toMatchObject({ text: 'Dinner', amount: rupees(7250), left: 0 })
    expect(moneyHistory(event, 'Bala').filter(isOwn).map(({ text, amount }) => [text, amount / 100])).toEqual([['Lights', 3550], ['Dinner', 1750]])
  })
})

describe('choosing which money paid', () => {
  const left = rupees(7250)
  const parts = (choice: PaidWith | undefined, amount = 9000, have = left) => { const { given, own, problem } = paidParts(choice, rupees(amount), have); return [given / 100, own / 100, problem] }

  it('uses given money first, and what is above it comes from their own pocket', () => {
    for (const choice of [undefined, { mode: 'GIVEN' }, { mode: 'SPLIT' }] as const) {
      expect(parts(choice, 1000)).toEqual([1000, 0, undefined])
      expect(parts(choice)).toEqual([7250, 1750, undefined])
    }
  })

  it('can leave the given money alone', () => {
    expect(parts({ mode: 'OWN' })).toEqual([0, 9000, undefined])
  })

  it('lets either amount be typed, and the other one follows', () => {
    expect(parts({ mode: 'SPLIT', field: 'GIVEN', text: '5000' })).toEqual([5000, 4000, undefined])
    expect(parts({ mode: 'SPLIT', field: 'OWN', text: '3000.50' })).toEqual([5999.5, 3000.5, undefined])
    expect(parts({ mode: 'SPLIT', field: 'GIVEN', text: '' })).toEqual([0, 9000, undefined])
    expect(parts({ mode: 'SPLIT', field: 'OWN', text: '0' }, 7000)).toEqual([7000, 0, undefined])
  })

  it('refuses more given money than there is, more than was paid, and what is not an amount', () => {
    expect(parts({ mode: 'SPLIT', field: 'GIVEN', text: '8000' })[2]).toBe('NOT_LEFT')
    expect(parts({ mode: 'SPLIT', field: 'OWN', text: '100' })[2]).toBe('NOT_LEFT')
    expect(parts({ mode: 'SPLIT', field: 'OWN', text: '9001' })[2]).toBe('TOO_MUCH')
    for (const text of ['-5', 'abc', '1.234']) expect(parts({ mode: 'SPLIT', field: 'GIVEN', text })[2]).toBe('TYPED')
  })

  it('opens a saved expense with the choice that was made', () => {
    const saved = (given: number, have = left) => savedChoice({ member_id: 'a', amount_paise: rupees(9000), given_paise: rupees(given) }, have)
    expect(saved(0)).toEqual({ mode: 'OWN' })
    expect(saved(5000)).toEqual({ mode: 'SPLIT', field: 'GIVEN', text: '5000' })
    // All that was left, or all of it.
    expect([saved(7250), saved(9000, rupees(20000)), saved(8000, 0)]).toEqual([{ mode: 'GIVEN' }, { mode: 'GIVEN' }, { mode: 'GIVEN' }])
  })
})
