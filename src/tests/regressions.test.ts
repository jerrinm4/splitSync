import { describe, expect, it } from 'vitest'
import { calculateEqualSplits, parseMoneyToPaise, recalculateAllTripSplits } from '../lib/money'
import { fromDateOnly, toDateOnly } from '../lib/dates'
import { inWallet, personWallets } from '../lib/cash'
import { createExpenseSchema } from '../lib/validation'
import { createTripBackup, expensesToCsv } from '../lib/export'
import { sampleTrip } from '../../e2e/fixtures'

describe('expense regressions', () => {
  it.each(['1oops', '1e3', 'Infinity', '-10', '0.001', '9007199254740992'])('rejects invalid money: %s', input => {
    expect(parseMoneyToPaise(input)).toBe(0)
  })
  it('converts paise without floating point rounding', () => {
    expect(parseMoneyToPaise(' 1.01 ')).toBe(101)
    expect(parseMoneyToPaise('99.99')).toBe(9999)
  })
  it('preserves the local calendar date', () => {
    const date = new Date(2026, 8, 26, 0, 0)
    expect(toDateOnly(date)).toBe('2026-09-26')
    expect(fromDateOnly('2026-09-26').getDate()).toBe(26)
    expect(fromDateOnly('2026-09-26').getHours()).toBe(0)
  })
  it('conserves paise and returns stable equal splits', () => {
    for (let total = 1; total < 1000; total += 13) {
      const splits = calculateEqualSplits(total, ['a', 'b', 'c'])
      expect(splits.reduce((sum, split) => sum + split.amountPaise, 0)).toBe(total)
      expect(calculateEqualSplits(total, ['a', 'b', 'c'])).toEqual(splits)
    }
  })
  it('keeps custom shares unchanged during rounding resync', () => {
    expect(recalculateAllTripSplits([{ ...sampleTrip.expenses[0], split_method: 'CUSTOM' }])).toEqual([])
  })
  it('rejects blank titles and accepts the multiple-payer form before selector validation', () => {
    const values = { title: 'Dinner', amountString: '100', expenseDate: new Date(), paymentSource: 'MEMBER', payerMode: 'MULTIPLE', splitMethod: 'CUSTOM', isPaid: true }
    expect(createExpenseSchema.safeParse(values).success).toBe(true)
    expect(createExpenseSchema.safeParse({ ...values, title: '   ' }).success).toBe(false)
  })
  it('subtracts refunds and paid wallet expenses while excluding estimates', () => {
    expect(inWallet(sampleTrip)).toBe(430000)
    const wallets = personWallets(sampleTrip)
    expect(wallets[sampleTrip.trip_members[0]!.id]?.own).toBe(600000)
    expect(Object.values(wallets).reduce((sum, wallet) => sum + wallet.share, 0)).toBe(1560000)
  })
  it('exports only selected rows with safe CSV cells and exact decimals', () => {
    const expense = { ...sampleTrip.expenses[0]!, title: '=SUM(1,2)', note: 'A "quoted"\nnote', amount_paise: 101 }
    const csv = expensesToCsv(sampleTrip, [expense], true)
    expect(csv).toContain('"\'=SUM(1,2)"')
    expect(csv).toContain('"1.01"')
    expect(csv).toContain('A ""quoted""\nnote')
    expect(csv).not.toContain('Sunset dinner')
  })
  it('leaves each person\'s share out of the CSV unless it is asked for', () => {
    const columns = (withShares: boolean) => expensesToCsv(sampleTrip, sampleTrip.expenses, withShares).split('\r\n').map(line => line.split('","'))
    const [plain, full] = [columns(false), columns(true)]
    expect(plain[0]).not.toContain('Shares')
    expect(full[0]).toContain('Shares')
    // Only that column is gone, also when a cell is empty.
    expect(plain.map(line => line.length)).toEqual(full.map(line => line.length - 1))
    expect(plain.join()).toContain('Paid by')
  })
  it('includes complete shares in a backup without account or sharing credentials', () => {
    const backup = createTripBackup({ ...sampleTrip, per_head_paise: 50000, trip_member_groups: [{ id: 'g', trip_id: sampleTrip.id, name: 'Veg', member_ids: [], amount_paise: 30000, created_at: '', updated_at: '' }] })
    expect([backup.trip.per_head_paise, backup.trip.groups[0]?.amount_paise]).toEqual([50000, 30000])
    expect(backup.trip.expenses[0]?.payers).toHaveLength(2)
    const handover = { id: 'h', trip_id: sampleTrip.id, member_id: 'm', type: 'GIVE' as const, amount_paise: 700000, note: null, occurred_at: '', created_at: '', created_by: 'u', idempotency_key: 'k' }
    const held = createTripBackup({ ...sampleTrip, cash_handovers: [handover], expenses: [{ ...sampleTrip.expenses[1]!, cash_member_id: 'm' }] }).trip
    expect([held.expenses[0]?.cash_member_id, held.cash_handovers]).toEqual(['m', [{ id: 'h', member_id: 'm', type: 'GIVE', amount_paise: 700000, note: null, occurred_at: '' }]])
    const json = JSON.stringify(backup)
    expect(json).not.toContain('share_pin')
    expect(json).not.toContain('share_token')
    expect(json).not.toContain('owner_id')
    expect(json).not.toContain('idempotency_key')
  })
})
