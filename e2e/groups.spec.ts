import { expect, test } from '@playwright/test'
import { setup } from './mock-app'

const tripId = '20000000-0000-4000-8000-000000000001'

test('choosing a group after All splits the expense between that group only', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  const { trip, writes } = await setup(page)
  const first = trip.trip_members[0]!
  trip.trip_members = Array.from({ length: 15 }, (_, index) => ({ ...first, id: `30000000-0000-4000-8000-0000000001${String(index).padStart(2, '0')}`, name: `Friend ${String(index + 1).padStart(2, '0')}` }))
  const inGroup = trip.trip_members.slice(3).map(member => member.id)
  trip.expenses = []; trip.fund_transactions = []
  trip.trip_member_groups = [{ id: '80000000-0000-4000-8000-000000000001', trip_id: tripId, name: 'With alcohol', member_ids: inGroup, created_at: first.created_at, updated_at: first.created_at }]
  await page.goto(`/trips/${tripId}/expenses/new`)
  await page.getByLabel('Description').fill('Drinks')
  await page.getByLabel('Total Amount').fill('1200')
  const all = page.getByRole('button', { name: 'All (15)' })
  const group = page.getByRole('button', { name: 'With alcohol (12)' })
  await all.click()
  await expect(all).toHaveAttribute('aria-pressed', 'true')
  await expect(group).toHaveAttribute('aria-pressed', 'false')
  await group.click()
  await expect(group).toHaveAttribute('aria-pressed', 'true')
  await expect(all).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByLabel('Include Friend 01 in Split Between')).not.toBeChecked()
  await expect(page.getByLabel('Include Friend 04 in Split Between')).toBeChecked()
  await page.getByRole('button', { name: 'Save Expense' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /Confirm|Save/ }).last().click()
  await expect.poll(() => writes.length).toBe(1)
  expect((writes[0]!.p_splits as { member_id: string; amount_paise: number }[]).map(split => [split.member_id, split.amount_paise])).toEqual(inGroup.map(id => [id, 10000]))
})
