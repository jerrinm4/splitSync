import { expect, test, type Page } from '@playwright/test'
import { setup } from './mock-app'

const url = (page = '') => `/trips/20000000-0000-4000-8000-000000000001${page}`

/** Holds every save until `answer` is called, like a server that is slow or far away. */
async function holdSaves(page: Page) {
  let answer = () => {}
  const held = new Promise<void>(resolve => { answer = resolve })
  const waiting: string[] = []
  await page.route(/\/rest\/v1\/(rpc\/(create_expense|update_expense|add_funds|remove_funds)|trip_members|expense_categories)/, async route => {
    if (route.request().method() === 'GET') { await route.fallback(); return }
    waiting.push(new URL(route.request().url()).pathname.split('/').at(-1)!)
    await held
    await route.fallback()
  })
  return { answer, waiting }
}

async function fillWallet(page: Page, amount: string, withdraw = false) {
  await page.goto(url('/funds'))
  await page.getByRole('button', { name: withdraw ? 'Withdraw' : 'Add', exact: true }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('combobox').selectOption({ index: 1 })
  await dialog.getByLabel(/amount/i).fill(amount)
  await dialog.locator('button[type="submit"]').click()
  await page.getByRole('button', { name: 'Confirm', exact: true }).click()
}

test('saving an expense, a member or wallet money does not wait for a slow server', async ({ page }) => {
  const { writes } = await setup(page)
  const { answer, waiting } = await holdSaves(page)

  await page.goto(url('/expenses'))
  await page.getByRole('button', { name: 'Details for Sunset dinner' }).click()
  await page.getByRole('link', { name: /Edit/ }).first().click()
  await page.getByLabel(/description|title/i).first().fill('Sunset dinner by the sea')
  await page.getByRole('button', { name: /Save|Update/ }).first().click()
  await page.getByRole('dialog').getByRole('button', { name: /Confirm|Save/ }).last().click()
  await expect(page.getByText('Expense updated successfully').first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Details for Sunset dinner by the sea' })).toBeVisible()

  await page.getByRole('link', { name: 'Members' }).first().click()
  await page.getByRole('button', { name: 'Add member' }).click()
  await page.getByRole('dialog').getByRole('textbox').first().fill('Zoya')
  await page.getByRole('dialog').getByRole('button', { name: /^Add (Member|Zoya)/ }).last().click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('Zoya').first()).toBeVisible()

  // Changes are sent one at a time, in order, and nothing is said while they are on their way.
  await expect.poll(() => waiting).toEqual(['update_expense'])
  await expect(page.getByText(/waiting to sync/i)).toHaveCount(0)
  expect(writes).toHaveLength(0)
  answer()
  await expect.poll(() => writes.map(write => write.p_title || write.name)).toEqual(['Sunset dinner by the sea', 'Zoya'])
})

test('a wallet top-up closes at once, but a withdrawal waits for the answer', async ({ page }) => {
  await setup(page)
  const { answer } = await holdSaves(page)
  await fillWallet(page, '500')
  await expect(page.getByText('Funds added successfully').first()).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  answer()

  await page.route('**/rpc/remove_funds', route => route.fulfill({ status: 400, json: { code: 'P0001', message: 'Insufficient funds in trip wallet' } }))
  await fillWallet(page, '100', true)
  await expect(page.getByText('Insufficient funds in trip wallet').first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Confirm', exact: true })).toBeVisible()
  await expect(page.getByText('1 change needs attention')).toHaveCount(0)
})

test('a save that is refused after the form closed is shown, and can be tried again', async ({ page }) => {
  const { trip } = await setup(page)
  let refused = true
  await page.route('**/rpc/add_funds', route => refused ? route.fulfill({ status: 400, json: { code: 'P0001', message: 'Access denied' } }) : route.fallback())
  const before = trip.fund_transactions.length
  await fillWallet(page, '500')
  await expect(page.getByText('1 change needs attention.')).toBeVisible()
  await page.getByRole('button', { name: 'Review' }).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveText('Access denied')
  refused = false
  await page.getByRole('button', { name: /^Try again: Add ₹500/ }).click()
  await expect(page.getByText('1 change needs attention.')).toHaveCount(0)
  await expect.poll(() => trip.fund_transactions.length).toBe(before + 1)
})
