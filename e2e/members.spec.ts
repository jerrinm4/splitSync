import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { ownerId, sampleTrip, tripId } from './fixtures'
import { setup, syncButton } from './mock-app'

const phone = { width: 390, height: 844 }
const members = `/trips/${tripId}/members`
const NAMES = ['Aarav Sharma', 'Abhishek', 'Anjali', 'Bala', 'Chitra', 'Deepak', 'Divya', 'Esha', 'Farhan', 'Gauri', 'Harish', 'Isha', 'Kavya', 'Lakshmi', 'Manu', 'Maya', 'Neha', 'Nikhil', 'Priya', 'Rahul', 'Rohan', 'Sonia', 'Suresh', 'Tara', 'Uma', 'Varun', 'Zoya']
const person = (page: Page, name: string) => page.getByRole('main').getByRole('listitem').filter({ hasText: name })

async function audit(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
  expect(violations.map(({ id, nodes }) => [id, nodes.map(node => node.failureSummary)])).toEqual([])
}

/** An event with many people, all in every expense. */
async function crowd(page: Page, expenses = 1) {
  const data = await setup(page)
  const { trip } = data
  trip.trip_members = NAMES.map((name, index) => ({ ...sampleTrip.trip_members[0]!, id: `30000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`, name }))
  const share = trip.trip_members.map(({ id }) => ({ member_id: id, amount_paise: 1000 }))
  trip.expenses = Array.from({ length: expenses }, (_, index) => ({ ...sampleTrip.expenses[1]!, id: `50000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`, title: `Expense ${index + 1}`, amount_paise: 1000 * NAMES.length, created_by: ownerId, expense_payers: [], expense_splits: share }))
  trip.fund_transactions = []
  return data
}

test('the totals show who owes and who gets back, and one tap keeps only those people', async ({ page }) => {
  const { trip, writes } = await setup(page)
  trip.trip_member_groups = [{ id: '80000000-0000-4000-8000-000000000001', trip_id: tripId, name: 'Early birds', amount_paise: null, member_ids: [trip.trip_members[1]!.id, trip.trip_members[2]!.id], created_at: '', updated_at: '' }]
  await page.setViewportSize(phone)
  await page.goto(members)
  const names = page.getByRole('main').getByRole('listitem').getByRole('link')
  await expect(names).toHaveText(['Aarav', 'Maya', 'Neha', 'Rohan'])
  const owes = page.getByRole('group', { name: 'Filter members' }).getByRole('button', { name: /^To collect/ })
  await expect(owes).toContainText('₹3,800')
  await expect(owes).toContainText('2 people')
  await audit(page)
  await owes.click()
  await expect(names).toHaveText(['Neha', 'Rohan'])
  await expect(page.getByText('2 of 4 people')).toBeVisible()
  await page.getByRole('button', { name: /^Early birds/ }).click()
  await expect(names).toHaveText(['Neha'])
  await audit(page)
  await page.getByRole('button', { name: 'Show all' }).click()
  await expect(names).toHaveText(['Aarav', 'Maya', 'Neha', 'Rohan'])
  await page.getByLabel('Sort members').selectOption({ label: 'Gets back most first' })
  await expect(names).toHaveText(['Maya', 'Aarav', 'Neha', 'Rohan'])

  // Settling is one tap away, and does not open the person's page.
  await page.getByRole('button', { name: 'Settle for Neha' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Add money' }).click()
  await expect(person(page, 'Neha')).toContainText('Settled')
  await page.getByRole('button', { name: 'Settled 1' }).click()
  await expect(names).toHaveText(['Neha'])
  await page.getByRole('button', { name: 'Settled 1' }).click()
  await expect.poll(() => writes.at(-1)).toMatchObject({ p_member_id: trip.trip_members[2]!.id, p_amount_paise: 190000 })
  await expect(page).toHaveURL(new RegExp(`${members}$`))
  await names.first().click()
  await expect(page.getByRole('heading', { name: 'Maya' })).toBeVisible()
})

test('letters at the side jump through a long list, and get out of the way', async ({ page }) => {
  await crowd(page)
  await page.setViewportSize(phone)
  await page.goto(members)
  await expect(person(page, 'Aarav')).toBeVisible()
  const slider = page.getByRole('slider', { name: 'Jump to a letter' })
  const shell = page.locator('[data-letter-slider]')
  // At the top it would lie on the buttons.
  await expect(shell).toHaveCSS('opacity', '0')
  await page.getByRole('button', { name: 'Add member' }).click({ trial: true })

  await page.locator('[data-page-scroll]').evaluate(element => element.scrollTo(0, 500))
  await expect(shell).toHaveCSS('opacity', '1')
  const box = (await slider.boundingBox())!
  const letters = [...new Set(NAMES.map(name => name[0]))]
  const at = (letter: string) => box.y + 6 + (box.height - 12) * (letters.indexOf(letter) + 0.5) / letters.length
  await page.mouse.move(box.x + box.width / 2, at('D'))
  await page.mouse.down()
  await page.mouse.move(box.x - 60, at('N'), { steps: 8 })
  await expect(slider).toHaveAttribute('aria-valuetext', 'N, Neha')
  await expect(shell.getByText('and 1 more')).toBeVisible()
  await expect(person(page, 'Neha')).toBeInViewport({ ratio: 1 })
  expect((await person(page, 'Neha').boundingBox())!.y).toBeLessThan(120)
  // Longer than it takes to hide: a thumb on it keeps it there.
  await page.waitForTimeout(1900)
  await audit(page)
  await expect(shell).toHaveCSS('opacity', '1')
  await page.mouse.up()
  await expect(shell).toHaveCSS('opacity', '0')
  // It waits beside the screen, which must not make the page slide sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  // Out of the way means out of the way of taps, too.
  await page.getByRole('button', { name: 'Settle for Neha' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')

  await slider.focus()
  await expect(shell).toHaveCSS('opacity', '1')
  await page.keyboard.press('End')
  await expect(slider).toHaveAttribute('aria-valuetext', 'Z, Zoya')
  await expect(person(page, 'Zoya')).toBeInViewport()
  await page.getByLabel('Sort members').selectOption({ label: 'Owes most first' })
  await expect(slider).toHaveCount(0)
})

test('taking someone out of many expenses is quick, and every expense is changed once', async ({ page }) => {
  const COUNT = 80
  const { trip, requests } = await crowd(page, COUNT)
  const maya = trip.trip_members.find(({ name }) => name === 'Maya')!.id
  // The real server is far away.
  await page.route('https://demo.supabase.co/**', async route => { await new Promise(resolve => setTimeout(resolve, 150)); await route.fallback() })
  await page.goto(`${members}/${maya}`)
  await page.getByRole('button', { name: 'Member actions' }).click()
  await page.getByRole('menuitem', { name: 'Not taking part' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(`Taken out of ${COUNT} expenses`)).toBeVisible()
  const start = Date.now()
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  // It took a minute and a half before, and could end in a crash.
  expect(Date.now() - start).toBeLessThan(5000)
  await expect(page.getByText(`${COUNT} expenses split again.`, { exact: true })).toBeVisible()
  await expect(syncButton(page)).toHaveAttribute('aria-label', 'Sync: All saved')
  await expect.poll(() => requests.filter(request => request.endsWith('update_expense')).length).toBe(COUNT)
  expect(trip.expenses.every(expense => expense.version === 2 && expense.expense_splits.length === NAMES.length - 1 && !expense.expense_splits.some(({ member_id }) => member_id === maya))).toBe(true)
  await page.goto(members)
  await expect(page.getByRole('region', { name: 'Not taking part, not in new expenses' }).getByRole('listitem')).toHaveCount(1)
  await expect(person(page, 'Maya')).toContainText('Inactive')
  await audit(page)
})
