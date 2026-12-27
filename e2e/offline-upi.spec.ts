import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { sampleTrip, tripId } from './fixtures'
import { setup } from './mock-app'

const upi = { trip_id: tripId, enabled: true, upi_id: 'maya.trip@okbank', payee_name: 'Maya', amount_paise: 200000, note: 'Goa advance', allow_amount_edit: false, show_qr: true, show_link: true }

async function audit(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
  expect(result.violations.map(violation => ({ id: violation.id, nodes: violation.nodes.map(node => node.failureSummary) }))).toEqual([])
  expect(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('main, [role="dialog"]')].every(element => element.scrollWidth <= element.clientWidth + 1)), 'No horizontal overflow').toBe(true)
}

async function deleteDinner(page: Page) {
  await page.getByRole('button', { name: 'Details for Sunset dinner' }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.getByPlaceholder('delete').fill('delete')
  await page.getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

test('money added offline is marked, then sent once after reconnecting', async ({ page, context }) => {
  const { writes } = await setup(page)
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto(`/trips/${tripId}/funds`)
  await expect(page.getByRole('heading', { name: 'Trip Wallet' })).toBeVisible()
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByLabel('Member').selectOption({ label: 'Maya' })
  await page.getByLabel('Amount (₹)').fill('750')
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(page.getByText('+₹750')).toBeVisible()
  await expect(page.getByText('Waiting to sync', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Sync status' })).toContainText('1 change is waiting to sync')
  await audit(page)
  expect(writes).toHaveLength(0)
  await context.setOffline(false)
  await expect(page.getByText('Waiting to sync', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Sync status' })).toHaveCount(0)
  await expect(page.getByText('+₹750')).toHaveCount(1)
  expect(writes).toHaveLength(1)
})

test('deleting an expense that someone else changed asks which version to keep', async ({ page, context }) => {
  const { trip, requests } = await setup(page)
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto(`/trips/${tripId}/expenses`)
  await expect(page.getByRole('heading', { name: 'Expenses', exact: true })).toBeVisible()
  await context.setOffline(true)
  await deleteDinner(page)
  await expect(page.getByText('Sunset dinner')).toHaveCount(0)
  trip.expenses[1]!.version = 2
  await context.setOffline(false)
  const status = page.getByRole('region', { name: 'Sync status' })
  await expect(status).toContainText('1 change needs attention')
  await expect(page.getByText('Sunset dinner').first()).toBeVisible()
  await status.getByRole('button', { name: 'Review' }).click()
  await expect(page.getByRole('alert')).toContainText('Someone else changed this')
  await audit(page)
  await page.getByRole('button', { name: /^Keep mine/ }).click()
  await expect.poll(() => requests.filter(request => request === 'DELETE expenses').length).toBe(2)
  await expect(status).toHaveCount(0)
  await expect(page.getByText('Sunset dinner')).toHaveCount(0)
})

test('creating a trip and changing sharing explain that they need internet', async ({ page, context }) => {
  await setup(page)
  await page.goto('/trips/new')
  await page.getByLabel('Trip Name').fill('Coorg')
  await context.setOffline(true)
  await expect(page.getByText('Needs internet.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Create Trip' })).toBeDisabled()
  await expect(page.getByLabel('Trip Name')).toHaveValue('Coorg')
  await audit(page)
  await context.setOffline(false)
  await expect(page.getByRole('button', { name: 'Create Trip' })).toBeEnabled()
})

test('the owner sets up UPI collection and sees a preview', async ({ page }) => {
  const { writes } = await setup(page)
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto(`/trips/${tripId}/settings`)
  await page.getByRole('button', { name: 'Save UPI collection' }).click()
  await expect(page.getByText('Enter a UPI ID such as name@bank.')).toBeVisible()
  await audit(page)
  await page.getByLabel('UPI ID', { exact: true }).fill('maya.trip@okbank')
  await page.getByLabel('Payee name').fill('Maya')
  await page.getByLabel('Amount per person (₹)').fill('2000')
  await page.getByLabel('Note (optional)').fill('Goa advance')
  await page.getByRole('switch', { name: 'Collect by UPI' }).click()
  await page.getByRole('switch', { name: 'Let people edit the amount' }).click()
  const card = page.getByRole('region', { name: 'Pay by UPI' })
  await expect(card.getByRole('heading', { name: 'Pay ₹2,000' })).toBeVisible()
  await card.getByRole('button', { name: 'Edit amount' }).click()
  await audit(page)
  await page.getByRole('button', { name: 'Save UPI collection' }).click()
  await expect.poll(() => writes.length).toBe(1)
  expect(writes[0]).toEqual({ ...upi, allow_amount_edit: true })
  await expect(page.getByText('UPI collection saved', { exact: true })).toBeVisible()
})

for (const theme of ['light', 'dark']) {
  test(`visitors see a fixed UPI amount: ${theme}`, async ({ page }) => {
    await setup(page, false, { upi, theme })
    await page.setViewportSize({ width: 320, height: 740 })
    await page.goto('/shared/goa/sample-share-token')
    const card = page.getByRole('region', { name: 'Pay by UPI' })
    await expect(card.getByRole('heading', { name: 'Pay ₹2,000' })).toBeVisible()
    await expect(card.getByText('Goa advance')).toBeVisible()
    await expect(card.getByRole('link', { name: /UPI app/ })).toHaveAttribute('href', 'upi://pay?pa=maya.trip@okbank&pn=Maya&am=2000.00&cu=INR&tn=Goa%20advance')
    await expect(card.getByRole('img', { name: /UPI QR code to pay ₹2,000/ })).toBeVisible()
    await expect(card.getByRole('button', { name: 'Edit amount' })).toHaveCount(0)
    await audit(page)
  })
}

test('visitors can change the amount only when allowed, and never see a hidden collection', async ({ page }) => {
  const options = { upi: { ...upi, allow_amount_edit: true } }
  await setup(page, false, options)
  await page.goto('/shared/goa/sample-share-token')
  const card = page.getByRole('region', { name: 'Pay by UPI' })
  await card.getByRole('button', { name: 'Edit amount' }).click()
  await card.getByLabel('Amount in rupees').fill('1500.50')
  await card.getByRole('button', { name: 'Update' }).click()
  await expect(card.getByRole('link', { name: 'Pay ₹1,500.50 with a UPI app' })).toHaveAttribute('href', /am=1500\.50&/)
  options.upi.enabled = false
  await page.reload()
  await expect(page.getByRole('heading', { name: sampleTrip.name })).toBeVisible()
  await expect(card).toHaveCount(0)
})
