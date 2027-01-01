import { readFile } from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { sampleTrip, tripId } from './fixtures'
import { setup, syncButton } from './mock-app'

const url = `/trips/${tripId}/expenses`
const [villa, dinner, transfers, boat] = sampleTrip.expenses.map(expense => expense.id) as [string, string, string, string]

async function audit(page: Page, part?: string) {
  for (const theme of ['dark', 'light']) {
    await page.evaluate(theme => { document.documentElement.classList.toggle('light', theme === 'light'); document.documentElement.classList.toggle('dark', theme === 'dark') }, theme)
    const axe = new AxeBuilder({ page })
    const result = await (part ? axe.include(part) : axe).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
    expect(result.violations.map(violation => ({ id: violation.id, nodes: violation.nodes.map(node => ({ target: node.target, summary: node.failureSummary })) })), theme).toEqual([])
    expect(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('main, [role="dialog"]')].every(element => element.scrollWidth <= element.clientWidth + 1)), 'No horizontal overflow').toBe(true)
  }
}
const details = (page: Page, title: string) => page.getByRole('button', { name: `Details for ${title}` })
const row = (page: Page, id: string) => page.locator(`#expense-${id}`)
const toast = (page: Page, text: string) => expect(page.getByRole('region', { name: /notifications/i }).getByText(text, { exact: true })).toBeVisible()
async function select(page: Page, ...titles: string[]) {
  await page.getByRole('button', { name: 'Select', exact: true }).click()
  for (const title of titles) await page.getByRole('checkbox', { name: `Select ${title}` }).click()
  return page.getByRole('region', { name: 'Selected expenses' })
}

test('an expense shows who paid, every share and what can be done', async ({ page }) => {
  await setup(page, true, { receipt: true })
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto(url)
  // Days of another year say which one.
  const year = new Date().getFullYear() === 2026 ? '' : ' 2026'
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Thu, 24 Sep', 'Wed, 23 Sep', 'Tue, 22 Sep', 'Mon, 21 Sep'].map(day => day + year))
  await details(page, 'Beachside villa').click()
  const open = row(page, villa)
  await expect(open.getByRole('heading', { name: 'Paid by' }).locator('xpath=following-sibling::ul').getByRole('listitem')).toHaveText(['Aarav₹6,000', 'Maya₹6,000'])
  await expect(open.getByRole('heading', { name: "Each person's share" }).locator('xpath=following-sibling::ul').getByRole('listitem')).toHaveText(['Aarav₹3,000', 'Maya₹3,000', 'Neha₹3,000', 'Rohan₹3,000'])
  await expect(open.getByText('Two nights near the beach')).toBeVisible()
  await expect(open.getByRole('button', { name: 'View receipt for Beachside villa' })).toBeVisible()
  await audit(page)
})

test('filters work together, show as chips and can be removed one by one', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto(url)
  await page.getByRole('button', { name: 'Filters', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Category').selectOption({ label: 'Travel' })
  await expect(dialog.getByRole('button', { name: 'Show 2 expenses' })).toBeVisible()
  await dialog.getByLabel('Paid by').selectOption({ label: 'Shared wallet' })
  await dialog.getByLabel('From').fill('2026-09-20')
  await audit(page)
  await dialog.getByRole('button', { name: 'Show 2 expenses', exact: true }).click()
  const status = page.getByRole('group', { name: 'Status' })
  await status.getByRole('button', { name: 'Paid' }).click()
  await expect(page.getByText('1 of 4 expenses')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Filters, 3 in use' })).toBeVisible()
  await expect(details(page, 'Airport transfers')).toBeVisible()
  await audit(page)
  await status.getByRole('button', { name: 'All' }).click()
  await expect(page.getByText('2 of 4 expenses')).toBeVisible()
  await page.getByRole('searchbox', { name: 'Search expenses' }).fill('nothing like this')
  await expect(page.getByRole('heading', { name: 'No expenses match' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Export expenses' })).toBeDisabled()
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page.getByText('4 of 4 expenses')).toBeVisible()
})

test('categories compare spending with the budget and filter the list', async ({ page }) => {
  const { trip } = await setup(page)
  trip.expense_categories = trip.expense_categories.map(category => category.name === 'Stay' ? { ...category, estimated_amount_paise: 1000000 } : category)
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto(url)
  const summary = page.getByRole('region', { name: 'Summary' })
  await expect(summary.getByText('₹15,600 of ₹24,000 budget')).toBeVisible()
  await summary.getByRole('button', { name: 'By category' }).click()
  await expect(summary.getByRole('button', { name: /^Stay/ })).toContainText('₹2,000 over budget')
  await expect(summary.getByRole('button', { name: /^Travel/ })).toContainText('₹3,200 estimated')
  await audit(page)
  await summary.getByRole('button', { name: /^Food/ }).click()
  await expect(page.getByText('1 of 4 expenses')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Remove filter: Food' })).toBeVisible()
  await summary.getByRole('button', { name: /^Food/ }).click()
  await expect(page.getByText('4 of 4 expenses')).toBeVisible()
})

test('filters, order and place in the list are kept after editing', async ({ page }) => {
  const { trip } = await setup(page)
  const first = trip.expenses[0]!
  trip.expenses = Array.from({ length: 300 }, (_, index) => ({ ...first, id: `51000000-0000-4000-8000-${String(index).padStart(12, '0')}`, title: `Expense ${index + 1}`, amount_paise: 4000 + index * 4, created_at: new Date(Date.UTC(2026, 8, 1) + index * 60000).toISOString(), expense_splits: first.expense_splits.map(split => ({ ...split, amount_paise: 1000 + index })), expense_payers: [{ member_id: first.expense_payers[0]!.member_id, amount_paise: 4000 + index * 4 }] }))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(url)
  await page.getByRole('button', { name: 'Filters', exact: true }).click()
  await page.getByRole('dialog').getByLabel('Paid by').selectOption({ label: 'Aarav' })
  await page.getByRole('dialog').getByLabel('Sort by').selectOption({ label: 'Highest amount first' })
  await page.getByRole('button', { name: 'Show 300 expenses' }).click()
  await details(page, 'Expense 120').click()
  await page.getByRole('link', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Description', { exact: true }).fill('Expense 120 changed')
  await page.getByRole('button', { name: 'Update Expense', exact: true }).click()
  await expect(details(page, 'Expense 120 changed')).toBeInViewport()
  await expect(details(page, 'Expense 120 changed')).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByRole('button', { name: 'Remove filter: Paid by Aarav' })).toBeAttached()
  await expect(page.getByRole('heading', { name: 'Highest amount first' })).toBeAttached()

  // The first time, the person goes back before the history has loaded. The second time it is on screen.
  await page.route('**/ActivityPage*', async route => { await new Promise(resolve => setTimeout(resolve, 1500)); await route.continue() })
  for (const loaded of [false, true]) {
    await page.getByRole('link', { name: 'History' }).click()
    await expect(page).toHaveURL(/activity/)
    if (loaded) await expect(page.getByRole('heading', { name: 'Expenses', exact: true })).toHaveCount(0)
    await page.goBack()
    await expect(page).toHaveURL(/expenses$/)
    await expect(details(page, 'Expense 120 changed')).toBeInViewport()
  }

  // Opened from the menu, the list starts at its top with everything closed.
  await page.getByRole('navigation', { name: 'Event pages' }).getByRole('link', { name: 'Home' }).click()
  await expect(page.getByRole('heading', { name: sampleTrip.name })).toBeVisible()
  await page.getByRole('navigation', { name: 'Event pages' }).getByRole('link', { name: 'Expenses' }).click()
  await expect(page.getByRole('heading', { name: 'Expenses', exact: true })).toBeInViewport()
  await expect(details(page, 'Expense 120 changed')).toHaveAttribute('aria-expanded', 'false')
})

test('an estimate becomes a paid expense with one tap, and nothing else changes', async ({ page }) => {
  const { writes } = await setup(page)
  await page.goto(url)
  await details(page, 'Island boat trip').click()
  await row(page, boat).getByRole('button', { name: 'Mark as paid' }).click()
  await toast(page, 'Island boat trip marked as paid')
  await expect(row(page, boat).getByRole('button', { name: 'Mark estimated' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Summary' }).getByText('₹18,800', { exact: true })).toBeVisible()
  const before = sampleTrip.expenses[3]!
  expect(writes).toHaveLength(1)
  expect(writes[0]).toMatchObject({
    p_expense_id: boat, p_is_paid: true, p_expected_version: 1, p_title: before.title, p_amount_paise: before.amount_paise, p_expense_date: before.expense_date,
    p_payment_source: 'TRIP_WALLET', p_payers: null, p_split_method: 'EQUAL', p_note: before.note, p_category_id: before.category_id, p_splits: before.expense_splits,
  })
})

test('several expenses change category together, and only those that need it are sent', async ({ page }) => {
  const { writes } = await setup(page)
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto(url)
  const bar = await select(page, 'Sunset dinner', 'Airport transfers', 'Beachside villa')
  await expect(bar.getByRole('status')).toHaveText('3 selected · ₹15,600')
  await expect(bar).toBeInViewport({ ratio: 1 })
  await audit(page)
  await bar.getByRole('button', { name: 'Category' }).click()
  // While a menu is open the rest of the page is hidden from screen readers, so only the menu is checked.
  await audit(page, '[role="menu"]')
  await page.getByRole('menuitem', { name: 'Food' }).click()
  await toast(page, '2 expenses moved to Food')
  expect(writes.map(write => write.p_expense_id).sort()).toEqual([villa, transfers])
  expect(new Set(writes.map(write => write.p_category_id))).toEqual(new Set([sampleTrip.expense_categories[1]!.id]))
  await expect(bar.getByRole('status')).toHaveText('0 selected')
  await bar.getByRole('button', { name: 'Done' }).click()
  await expect(bar).toHaveCount(0)
})

test('when one of several cannot be changed, the rest are saved and that one stays ticked', async ({ page }) => {
  const { trip, writes } = await setup(page)
  await page.goto(url)
  const bar = await select(page)
  await bar.getByRole('button', { name: 'Select all', exact: true }).click()
  await expect(bar.getByRole('status')).toContainText('4 selected')
  // Someone else changes it after this page loaded.
  trip.expenses.find(expense => expense.id === transfers)!.version = 5
  await bar.getByRole('button', { name: 'Category' }).click()
  await page.getByRole('menuitem', { name: 'No category' }).click()
  await toast(page, '3 of 4 changed')
  await expect(page.getByText('Not changed: Airport transfers. This expense was changed by someone else. Reload before editing.', { exact: true })).toBeVisible()
  expect(writes).toHaveLength(4)
  expect(trip.expenses.filter(expense => expense.category_id === null)).toHaveLength(3)
  await expect(bar.getByRole('status')).toContainText('1 selected')
  await expect(page.getByRole('checkbox', { name: 'Select Airport transfers' })).toBeChecked()
})

test('deleting one expense names it, and deleting several needs the word', async ({ page }) => {
  const { trip } = await setup(page)
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto(url)
  await details(page, 'Sunset dinner').click()
  await row(page, dinner).getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByRole('dialog', { name: 'Delete Sunset dinner?' })).toContainText('₹2,400')
  await audit(page)
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  expect(trip.expenses).toHaveLength(4)
  await row(page, dinner).getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await expect(details(page, 'Sunset dinner')).toHaveCount(0)
  await expect.poll(() => trip.expenses.length).toBe(3)

  const bar = await select(page, 'Beachside villa', 'Island boat trip')
  await bar.getByRole('button', { name: 'Delete' }).click()
  const dialog = page.getByRole('dialog', { name: 'Delete 2 expenses?' })
  await expect(dialog).toContainText('₹15,200')
  await expect(dialog.getByRole('button', { name: 'Delete' })).toBeDisabled()
  await dialog.getByPlaceholder('delete').fill('delete')
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByText('1 of 1 expense', { exact: false })).toBeVisible()
  // The list already shows the result while the changes are being sent.
  await expect.poll(() => trip.expenses.map(expense => expense.id)).toEqual([transfers])
})

test('ticked expenses hidden by a filter are left alone, and export holds only the ticked ones', async ({ page }) => {
  await setup(page)
  await page.goto(url)
  const bar = await select(page, 'Sunset dinner', 'Beachside villa')
  await page.getByRole('searchbox', { name: 'Search expenses' }).fill('waterfront')
  await expect(bar.getByRole('status')).toHaveText('1 selected · ₹2,400')
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(bar.getByRole('status')).toContainText('2 selected')
  const download = page.waitForEvent('download')
  await bar.getByRole('button', { name: 'Export' }).click()
  await page.getByRole('menuitem', { name: 'CSV for Excel' }).click()
  const csv = await readFile((await (await download).path())!, 'utf8')
  expect(csv.trim().split('\r\n')).toHaveLength(3)
  expect(csv).toContain('Beachside villa')
  expect(csv).not.toContain('Airport transfers')
})

test('an export leaves out how each expense is split, unless it is ticked', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto(`/trips/${tripId}/expenses`)
  const open = () => page.getByRole('button', { name: 'Export expenses' }).click()
  const shares = page.getByRole('menuitemcheckbox', { name: "With each person's share" })
  const csv = async () => {
    const download = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: 'CSV for Excel' }).click()
    return readFile((await (await download).path())!, 'utf8')
  }
  await open()
  await expect(shares).not.toBeChecked()
  const plain = await csv()
  expect(plain).toContain('"Paid by","Note"')
  expect(plain).not.toContain('Maya: 1000.00')
  await open()
  await page.getByRole('menuitem', { name: 'PDF report' }).click()
  await expect(page.getByRole('dialog')).toContainText('with paid and estimated totals and who paid.')
  await page.keyboard.press('Escape')
  await open()
  // The menu stays open after the tick, to choose the file next.
  await shares.click()
  await expect(shares).toBeChecked()
  expect(await csv()).toContain('"Paid by","Shares","Note"')
  await open()
  await page.getByRole('menuitem', { name: 'PDF report' }).click()
  await expect(page.getByRole('dialog')).toContainText("who paid and each person's share.")
})

test('a co-admin can select anything to export, but change only their own', async ({ page }) => {
  const { writes } = await setup(page, true, { access: ['expenses.add', 'expenses.edit_own', 'expenses.delete_own'] })
  await page.goto(url)
  const bar = await select(page, 'Beachside villa', 'Sunset dinner')
  await expect(bar.getByText('You can change 1 and delete 1 of these 2.')).toBeVisible()
  await bar.getByRole('button', { name: 'Mark estimated' }).click()
  await toast(page, 'Beachside villa marked as estimated')
  expect(writes.map(write => write.p_expense_id)).toEqual([villa])
})

test('someone who can only look gets details and export, nothing else', async ({ page }) => {
  await setup(page, true, { access: [] })
  await page.goto(url)
  await details(page, 'Sunset dinner').click()
  await expect(row(page, dinner).getByRole('link', { name: 'History' })).toBeVisible()
  await expect(row(page, dinner).getByRole('button', { name: /mark|delete/i })).toHaveCount(0)
  await expect(row(page, dinner).getByRole('link', { name: 'Edit' })).toHaveCount(0)
  const bar = await select(page, 'Sunset dinner')
  for (const name of ['Category', 'Mark paid', 'Delete']) await expect(bar.getByRole('button', { name })).toBeDisabled()
  await expect(bar.getByRole('button', { name: 'Export' })).toBeEnabled()
})

test('changes to several expenses made offline are sent once after reconnecting', async ({ page, context }) => {
  const { trip, writes } = await setup(page)
  await page.goto(url)
  await expect(details(page, 'Island boat trip')).toBeVisible()
  await context.setOffline(true)
  const bar = await select(page, 'Island boat trip', 'Airport transfers')
  await bar.getByRole('button', { name: 'Mark paid' }).click()
  await expect(row(page, boat).getByText('Est.')).toHaveCount(0)
  await page.getByRole('checkbox', { name: 'Select Sunset dinner' }).click()
  await page.getByRole('checkbox', { name: 'Select Beachside villa' }).click()
  await bar.getByRole('button', { name: 'Category' }).click()
  await page.getByRole('menuitem', { name: 'Travel' }).click()
  await expect(row(page, villa).getByText('Travel · Paid by Aarav + 1 more')).toBeVisible()
  await expect(syncButton(page)).toHaveAccessibleName('Sync: Offline, 3 changes not sent')
  expect(writes).toHaveLength(0)
  await context.setOffline(false)
  await expect(syncButton(page)).toHaveAccessibleName('Sync: All saved')
  await expect.poll(() => writes.map(write => write.p_expense_id).sort()).toEqual([villa, dinner, boat])
  expect(trip.expenses.map(expense => expense.version)).toEqual([2, 2, 1, 2])
})

test('the list, filters and selection work with the keyboard only', async ({ page }) => {
  await setup(page)
  await page.goto(url)
  await page.getByRole('button', { name: 'Filters', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Filters', exact: true })).toBeFocused()
  await page.getByRole('button', { name: 'Select', exact: true }).focus()
  await page.keyboard.press('Enter')
  await page.getByRole('checkbox', { name: 'Select Sunset dinner' }).focus()
  await page.keyboard.press('Space')
  await expect(page.getByRole('region', { name: 'Selected expenses' }).getByRole('status')).toContainText('1 selected')
})
