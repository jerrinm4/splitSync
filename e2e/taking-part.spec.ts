import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { bought, everyone, party } from '../src/tests/closing-event'
import { ownerId, tripId } from './fixtures'
import { messagesReady, setup, syncButton } from './mock-app'

const closing = `/trips/${tripId}/closing`

async function event(page: Page) {
  await page.setViewportSize({ width: 360, height: 780 })
  const app = await setup(page)
  Object.assign(app.trip, structuredClone(party), { id: tripId, owner_id: ownerId })
  for (const member of app.trip.trip_members) Object.assign(member, { created_at: '2026-12-01T10:00:00Z', trip_id: tripId })
  return app
}

/** Opens the window for one person, from their own page. */
async function open(page: Page, item = 'Not taking part') {
  await page.goto(`/trips/${tripId}/members/Chand`)
  await page.getByRole('button', { name: 'Member actions' }).click()
  await page.getByRole('menuitem', { name: item }).click()
  return page.getByRole('dialog')
}
const choose = (page: Page, name: string | RegExp) => page.getByRole('radio', { name }).check({ force: true })
const result = (page: Page) => page.getByRole('region', { name: 'Result' }).locator('dl > div')
const inExpenses = (trip: { expenses: { id: string; expense_splits: { member_id: string }[] }[] }, id = 'Chand') => trip.expenses.filter(({ expense_splits }) => expense_splits.some(({ member_id }) => member_id === id)).map(expense => expense.id)

test('someone who did not come stays as a sponsor, and the result shows before saving', async ({ page }) => {
  test.slow() // Several pages, and both themes.
  const { trip, requests, writes } = await event(page)
  const dialog = await open(page)
  await expect(dialog).toContainText('Paid ₹2,500.')
  await expect(page.getByRole('radio', { name: 'None, did not come' })).toBeChecked()
  await expect(page.getByRole('radio', { name: /Stays as a sponsor/ })).toBeChecked()
  await expect(result(page)).toHaveText(['Chandpays and gets nothing more', 'Drinks₹2,676.38 → ₹2,697.05', 'Dry₹2,141.68 → ₹2,117.79'])
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
  expect(violations.map(({ id, nodes }) => [id, nodes.map(node => node.failureSummary)])).toEqual([])
  // Looking changes nothing.
  expect(requests.filter(request => !request.includes(' get_'))).toEqual([])
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Chand is not taking part', { exact: true })).toBeVisible()
  expect(inExpenses(trip)).toEqual([])
  // The expenses come first, so nobody is a sponsor while they still have a share.
  expect(requests.filter(request => !request.includes(' get_'))).toEqual([...Array(4).fill('POST update_expense'), 'PATCH trip_members'])
  expect(writes.at(-1)).toMatchObject({ status: 'INACTIVE', sponsor_label: 'Sponsor' })

  await page.goto(closing)
  await expect(page.getByText('0 of 15 settled')).toBeVisible()
  await page.getByRole('button', { name: /^Did not take part · 1 person/ }).click()
  await expect(page.getByText('₹2,500 stays as a sponsor')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Result' })).toContainText('Everything adds up.')
  await page.goto(`/trips/${tripId}/members`)
  await expect(page.getByRole('region', { name: /^Sponsors/ })).toContainText('ChandSponsorDid not take part')
})

test('the money can go back, or a part of it can stay', async ({ page }) => {
  const { trip } = await event(page)
  const dialog = await open(page)
  await choose(page, /Give it back/)
  await expect(result(page)).toHaveText(['Chandgets back ₹2,500', 'Drinks₹2,676.38 → ₹2,863.72', 'Dry₹2,141.68 → ₹2,284.46'])
  await choose(page, /Keep a part/)
  const save = dialog.getByRole('button', { name: 'Save' })
  await expect(save).toBeDisabled()
  const keep = dialog.getByLabel('How much stays (₹)')
  await keep.fill('2500')
  await expect(dialog).toContainText('Enter an amount below ₹2,500.')
  await keep.fill('1000')
  await expect(dialog).toContainText('₹1,500 goes back to Chand.')
  await expect(result(page)).toHaveText(['Chandgets ₹1,500 now', 'Drinks₹2,676.38 → ₹2,797.05', 'Dry₹2,141.68 → ₹2,217.79'])
  await save.click()
  await expect(dialog).toHaveCount(0)
  expect(trip.fund_transactions.at(-1)).toMatchObject({ member_id: 'Chand', transaction_type: 'REMOVE', amount_paise: 150000 })
  await expect(page.getByText('Gave to the event wallet')).toBeVisible()
})

test('someone who left early pays until that day and gets the rest back', async ({ page }) => {
  const { trip } = await event(page)
  const dialog = await open(page)
  await choose(page, 'Until a day')
  await dialog.getByLabel('Last day they pay for').selectOption({ label: 'Up to and with 30 Dec 2026' })
  await expect(dialog.getByText('What happens with their money?')).toHaveCount(0)
  await expect(result(page).first()).toContainText(/Chandgets back ₹8\d\d/)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  expect(inExpenses(trip)).toEqual(['Garden', 'Beer'])
  expect(trip.trip_members.find(({ id }) => id === 'Chand')).toMatchObject({ status: 'INACTIVE', sponsor_label: null })
  await page.goto(closing)
  await expect(page.getByRole('region', { name: 'To give back', exact: true }).getByRole('button', { name: 'Give back to Chand' })).toBeVisible()
})

test('someone who bought something cannot become a sponsor, and uneven expenses stay', async ({ page }) => {
  const { trip } = await event(page)
  trip.expenses.push(
    bought('Ice', 160, '2026-12-30', everyone, { payment_source: 'MEMBER', paid_by_member_id: 'Chand', expense_payers: [{ member_id: 'Chand', amount_paise: 16000 }] }),
    bought('Room', 300, '2026-12-30', ['Chand', 'Nila'], { split_method: 'CUSTOM' }),
  )
  const dialog = await open(page)
  await expect(dialog).toContainText('Stays in 1 expenseRoom. These are not split equally')
  await expect(page.getByRole('radio', { name: /Stays as a sponsor/ })).toBeDisabled()
  await expect(dialog).toContainText('Chand is still in 1 expense.')
  await expect(page.getByRole('radio', { name: /Give it back/ })).toBeChecked()
  trip.expenses.pop()
  await open(page)
  await expect(dialog).toContainText('Chand bought something for the event, and a sponsor only gives to the wallet.')
})

test('when an expense is refused, the person still takes part and it says so', async ({ page }) => {
  const { trip, requests } = await event(page)
  const dialog = await open(page)
  // Someone else changes this one while the window is open.
  trip.expenses.find(({ id }) => id === 'Cake')!.version = 5
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('region', { name: 'Notifications' })).toContainText(/1 of 4 expenses could not be split again, so Chand still takes part\. This expense was changed by someone else/)
  await expect(dialog).toBeVisible()
  expect(requests).not.toContain('PATCH trip_members')
  expect(trip.trip_members.find(({ id }) => id === 'Chand')).toMatchObject({ status: 'ACTIVE', sponsor_label: null })
  // The window counts with the event as it is now, so trying again finishes it.
  await expect(dialog.getByText('Taken out of 1 expense')).toBeVisible()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  expect(inExpenses(trip)).toEqual([])
})

test('it works offline, and taking part again undoes it', async ({ page, context }) => {
  const { trip } = await event(page)
  const dialog = await open(page)
  await messagesReady(page)
  await context.setOffline(true)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Gave to the event wallet')).toBeVisible()
  expect(inExpenses(trip)).toHaveLength(4)
  await context.setOffline(false)
  await expect.poll(() => inExpenses(trip)).toEqual([])
  await expect(syncButton(page)).toHaveAccessibleName('Sync: All saved')

  await open(page, 'Takes part again')
  await expect(page.getByRole('radio', { name: 'Shares the costs again' })).toBeChecked()
  await dialog.getByText('All 4', { exact: true }).click()
  await expect(result(page)).toHaveText(['Chandhas to pay ₹177', 'Drinks₹2,697.05 → ₹2,676.38', 'Dry₹2,117.79 → ₹2,141.68'])
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await expect.poll(() => inExpenses(trip)).toHaveLength(4)
  expect(trip.trip_members.find(({ id }) => id === 'Chand')).toMatchObject({ status: 'ACTIVE', sponsor_label: null })
})
