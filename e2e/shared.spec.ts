import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { bought, party } from '../src/tests/closing-event'
import { ownerId, sampleTrip, tripId } from './fixtures'
import { setup } from './mock-app'
import type { TripDetails } from '../src/types/trip'

const link = '/shared/party/sample-share-token'

/** A visitor with the link to an event of 13 people with drinks, 3 without, and a sponsor. */
async function visit(page: Page, changes: Partial<TripDetails> = {}) {
  await page.setViewportSize({ width: 360, height: 780 })
  const app = await setup(page, false)
  Object.assign(app.trip, structuredClone(party), { id: tripId, owner_id: ownerId, share_enabled: true, share_token: 'sample-share-token', share_pin: null, share_show_split: false, share_show_people: true, share_show_per_head: true }, changes)
  await page.goto(link)
  await expect(page.getByRole('heading', { name: app.trip.name })).toBeVisible()
  return app
}

const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true })

async function expectAccessible(page: Page) {
  for (const mode of ['dark', 'light']) {
    await page.evaluate(theme => { document.documentElement.classList.toggle('dark', theme === 'dark'); document.documentElement.classList.toggle('light', theme === 'light') }, mode)
    await page.waitForTimeout(300)
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
    expect(violations.map(({ id, nodes }) => [mode, id, nodes.map(node => node.failureSummary)])).toEqual([])
    expect(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('main, [role="dialog"]')].every(element => element.scrollWidth <= element.clientWidth + 1)), `${mode} fits the screen`).toBe(true)
  }
}

test('the shared link shows the totals, the amount per head of each group, the expenses and the people', async ({ page }) => {
  const { trip } = await visit(page, { expense_categories: [{ ...sampleTrip.expense_categories[0]!, id: 'food', name: 'Food' }], expenses: structuredClone(party.expenses).map(expense => ({ ...expense, category_id: 'food' })) })
  await expect(region(page, 'Totals')).toHaveText('Collected₹47,302Spent₹42,218Left₹5,084')
  await expect(region(page, 'Per head').getByRole('listitem')).toHaveText(['Drinks13 people · Asked for ₹2,500₹2,677 each', 'Dry3 people · Asked for ₹2,000₹2,142 each'])
  await expect(page.getByText(/Per person|Expected each/)).toHaveCount(0)

  // An expense is one line, and does not say how it is split.
  await expect(page.getByText('Cake', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /Cake/ })).toHaveCount(0)
  await expect(page.getByText(/split by/)).toHaveCount(0)
  await expectAccessible(page)

  await page.getByText('People (16)').click()
  const people = region(page, 'People').getByRole('listitem')
  await expect(people).toHaveCount(17)
  await expect(people.filter({ hasText: 'Chand' })).toContainText('ChandOwes₹177Paid ₹2,500Share ₹2,677')
  await expect(people.filter({ hasText: 'Kiran' })).toContainText('KiranGets back₹4,373Paid ₹7,050Share ₹2,677')
  await expect(people.last()).toHaveText('ShopSponsor₹1,000')
  await expect(region(page, 'People').getByRole('button')).toHaveCount(0)
  await expect(page.getByText(/expenses$/)).toHaveCount(0)
  await expectAccessible(page)
  // With different groups an average for everyone is the amount of nobody.
  const categories = region(page, 'Categories')
  await page.getByText('Categories', { exact: true }).click()
  await expect(categories).toContainText('₹42,218')
  await expect(categories).not.toContainText('per person')
  trip.trip_member_groups = []
  await page.reload()
  await page.getByText('Categories', { exact: true }).click()
  await expect(categories).toContainText('per person')
})

test('visitors can save the expenses, with each share only when the link shows the split', async ({ page }) => {
  const { trip } = await visit(page)
  const menu = page.getByRole('menu')
  const csv = async () => {
    const download = page.waitForEvent('download')
    await menu.getByRole('menuitem', { name: 'CSV for Excel' }).click()
    return readFile((await (await download).path())!, 'utf8')
  }
  await page.getByRole('button', { name: 'Export expenses' }).click()
  await expect(menu).toContainText('Export 4 expenses')
  await expect(menu.getByRole('menuitemcheckbox')).toHaveCount(0)
  const plain = await csv()
  expect(plain.split('\r\n').map(line => line.split('","')[1])).toEqual(['Description', 'Cake', 'Lights', 'Garden', 'Beer'])
  expect(plain).not.toMatch(/Shares|Chand/)

  await page.getByRole('button', { name: 'Export expenses' }).click()
  await menu.getByRole('menuitem', { name: 'PDF report' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('dialog').getByRole('button', { name: 'Download PDF' }).click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/^Party-expenses-.*\.pdf$/)
  expect((await readFile((await file.path())!)).subarray(0, 5).toString()).toBe('%PDF-')

  trip.share_show_split = true
  await page.reload()
  await page.getByRole('button', { name: 'Export expenses' }).click()
  await menu.getByRole('menuitemcheckbox', { name: "With each person's share" }).click()
  expect(await csv()).toMatch(/"Shares"[^]*Chand: 465\.63/)
  // Nothing to save, no button.
  trip.expenses = []
  await page.reload()
  await expect(page.getByText('No expenses yet')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Export expenses' })).toHaveCount(0)
})

test('with everything hidden only the totals and the expenses are left', async ({ page }) => {
  await visit(page, { share_show_people: false, share_show_per_head: false })
  await expect(region(page, 'Totals')).toHaveText('Collected₹47,302Spent₹42,218Left₹5,084')
  await expect(page.getByText('Cake', { exact: true })).toBeVisible()
  await expect(region(page, 'Per head')).toHaveCount(0)
  await expect(page.getByText(/People \(|Owes|Gets back|each$|Asked/)).toHaveCount(0)
  await expectAccessible(page)
})

test('with the split on, an expense and a person open to show it', async ({ page }) => {
  await visit(page, { share_show_split: true })
  await page.getByRole('button', { name: /^Cake/ }).click()
  await expect(page.getByRole('heading', { name: "Each person's share" })).toBeVisible()
  await page.getByText('People (16)').click()
  const chand = page.getByRole('button', { name: /^Chand/ })
  await expect(chand).toContainText('In 4 of 4 expenses')
  await chand.click()
  await expect(page.getByRole('heading', { name: 'Their share' })).toBeVisible()
})

test('the amount per head follows the event', async ({ page }) => {
  const { trip } = await visit(page, { closed_at: '2027-01-01T18:00:00Z' })
  const lines = region(page, 'Per head').getByRole('listitem')
  // Closed: only the real cost counts.
  await expect(lines).toHaveText(['Drinks13 people₹2,677 each', 'Dry3 people₹2,142 each'])
  // One of them left early.
  trip.closed_at = null
  const cake = trip.expenses.find(({ id }) => id === 'Cake')!
  cake.expense_splits = cake.expense_splits.filter(({ member_id }) => member_id !== 'Chand')
  cake.amount_paise = cake.expense_splits.reduce((sum, { amount_paise }) => sum + amount_paise, 0)
  await page.reload()
  await expect(lines.first()).toHaveText(/^Drinks13 people · Asked for ₹2,500₹2,[\d]{3} to ₹2,677$/)
  // No groups, and something planned.
  Object.assign(trip, { trip_member_groups: [], per_head_paise: null, expenses: [bought('Hall', 1600, '2026-12-30', trip.trip_members.filter(({ sponsor_label }) => !sponsor_label).map(({ id }) => id)), { ...bought('Band', 500, '2026-12-30', ['Nila']), is_paid: false }] })
  await page.reload()
  await expect(lines).toHaveText(['Everyone16 people₹38 each'])
  await expect(region(page, 'Totals')).toContainText('₹500 more is planned and not paid yet.')
  // Before the first expense.
  Object.assign(trip, { per_head_paise: 250000, expenses: [] })
  await page.reload()
  await expect(lines).toHaveText(['Everyone16 people, no costs yet₹2,500 each'])
})

test('a server without the update still shows the totals and the expenses', async ({ page }) => {
  await visit(page, { share_show_people: undefined, share_show_per_head: undefined })
  await expect(region(page, 'Totals')).toHaveText('Collected₹47,302Spent₹42,218Left₹5,084')
  await expect(page.getByText('Cake', { exact: true })).toBeVisible()
  await expect(page.getByText(/People \(|Per head/)).toHaveCount(0)
})

test('shared pages are dark until someone chooses light', async ({ page, context }) => {
  await setup(page, false)
  await page.addInitScript(() => { if (!sessionStorage.getItem('chosen')) localStorage.removeItem('app-theme') })
  await page.goto('/shared/goa/sample-share-token')
  const html = page.locator('html')
  await expect(page.getByRole('heading', { name: sampleTrip.name })).toBeVisible()
  await expect(html).toHaveClass(/dark/)
  await page.evaluate(() => sessionStorage.setItem('chosen', 'yes'))
  await page.getByRole('button', { name: 'Theme and colour' }).click()
  await page.getByRole('menuitemradio', { name: 'Light' }).click()
  await expect(html).toHaveClass(/light/)
  expect(await page.evaluate(() => localStorage.getItem('app-theme'))).toBe('light')
  const other = await context.newPage()
  await setup(other, false, { theme: 'light' })
  await other.goto('/shared/goa/sample-share-token')
  await expect(other.getByRole('heading', { name: sampleTrip.name })).toBeVisible()
  await expect(other.locator('html')).toHaveClass(/light/)
})

test('an admin chooses in the share window what the link shows', async ({ page }) => {
  const { trip, writes } = await setup(page)
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto(`/trips/${tripId}`)
  await page.getByRole('button', { name: 'Share', exact: true }).click()
  const dialog = page.getByRole('dialog')
  const control = (name: string) => dialog.getByRole('switch', { name })
  await expect(control('People')).toBeChecked()
  await expect(control('Amount per head')).toBeChecked()
  await expect(control('Split of every expense')).not.toBeChecked()
  await expectAccessible(page)
  for (const [name, field, value] of [['People', 'share_show_people', false], ['Amount per head', 'share_show_per_head', false], ['Split of every expense', 'share_show_split', true]] as const) {
    await control(name).click()
    await expect(control(name)).toBeChecked({ checked: value })
    await expect.poll(() => writes.at(-1)).toEqual({ [field]: value })
  }
  expect([trip.share_show_people, trip.share_show_per_head, trip.share_show_split]).toEqual([false, false, true])
  await page.goto(`/trips/${tripId}/settings`)
  await expect(page.getByText('Anyone with the link can see the expenses and how each expense is split.')).toBeVisible()
})

test('a co-admin without the right to share cannot change what the link shows', async ({ page }) => {
  await setup(page, true, { access: ['expenses.add'] })
  await page.goto(`/trips/${tripId}`)
  await page.getByRole('button', { name: 'Share', exact: true }).click()
  for (const name of ['People', 'Amount per head', 'Split of every expense']) await expect(page.getByRole('switch', { name })).toBeDisabled()
})
