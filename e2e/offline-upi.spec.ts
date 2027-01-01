import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { tripId } from './fixtures'
import { messages, messagesReady, setup, syncButton } from './mock-app'

const upi = { trip_id: tripId, enabled: true, upi_id: 'maya.trip@okbank', payee_name: 'Maya', amount_paise: 200000, note: 'Goa advance', allow_amount_edit: false, show_qr: true, show_link: true }

async function audit(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
  expect(result.violations.map(violation => ({ id: violation.id, nodes: violation.nodes.map(node => node.failureSummary) }))).toEqual([])
  expect(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('main, [role="dialog"]')].every(element => element.scrollWidth <= element.clientWidth + 1)), 'No horizontal overflow').toBe(true)
}

async function deleteDinner(page: Page) {
  await page.getByRole('button', { name: 'Details for Sunset dinner' }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

test('money added offline is marked, then sent once after reconnecting', async ({ page, context }) => {
  const { writes } = await setup(page)
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto(`/trips/${tripId}/funds`)
  await expect(page.getByRole('heading', { name: 'Shared wallet' })).toBeVisible()
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Add money' }).click()
  await page.getByLabel('Member').selectOption({ label: 'Maya' })
  await page.getByLabel('Amount (₹)').fill('750')
  await page.getByRole('dialog').getByRole('button', { name: 'Add money' }).click()
  await expect(page.getByText('+₹750')).toBeVisible()
  await expect(page.getByText('Waiting to sync', { exact: true })).toBeVisible()
  await expect(syncButton(page)).toHaveAccessibleName('Sync: Offline, 1 change not sent')
  await audit(page)
  expect(writes).toHaveLength(0)
  await context.setOffline(false)
  await expect(page.getByText('Waiting to sync', { exact: true })).toHaveCount(0)
  await expect(syncButton(page)).toHaveAccessibleName('Sync: All saved')
  await expect(page.getByText('+₹750')).toHaveCount(1)
  expect(writes).toHaveLength(1)
})

test('a normal save online never says it is waiting, but one that cannot get through does', async ({ page }) => {
  const { writes } = await setup(page)
  await page.setViewportSize({ width: 320, height: 740 })
  await page.addInitScript(() => {
    const seen: string[] = []
    Object.assign(window, { seen })
    document.addEventListener('DOMContentLoaded', () => new MutationObserver(() => { if (/waiting to sync/i.test(document.body.innerText)) seen.push('waiting') }).observe(document.body, { childList: true, subtree: true, characterData: true }))
  })
  let failures = 0
  let answer: 'slow' | 'fail' = 'slow'
  await page.route('**/rpc/add_funds', async route => {
    if (answer === 'fail') { failures += 1; await route.abort(); return }
    await new Promise(resolve => setTimeout(resolve, 4000))
    await route.fallback()
  })
  const add = async (amount: string) => {
    await page.getByRole('button', { name: 'Add money' }).click()
    await page.getByLabel('Member').selectOption({ label: 'Maya' })
    await page.getByLabel('Amount (₹)').fill(amount)
    await page.getByRole('dialog').getByRole('button', { name: 'Add money' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  await page.goto(`/trips/${tripId}/funds`)
  await add('750')
  await expect(page.getByText('+₹750')).toBeVisible()
  await expect.poll(() => writes.length).toBe(1)
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([])

  answer = 'fail'
  await add('800')
  await expect(syncButton(page)).toHaveAccessibleName('Sync: Waiting, 1 change not sent')
  await expect(page.getByText('Waiting to sync', { exact: true })).toBeVisible()
  expect(failures).toBe(2)
})

test('deleting an expense that someone else changed asks which version to keep', async ({ page, context }) => {
  const { trip, requests } = await setup(page)
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto(`/trips/${tripId}/expenses`)
  await expect(page.getByRole('heading', { name: 'Expenses', exact: true })).toBeVisible()
  await messagesReady(page)
  await context.setOffline(true)
  await deleteDinner(page)
  const dinner = page.getByRole('button', { name: 'Details for Sunset dinner' })
  await expect(dinner).toHaveCount(0)
  trip.expenses[1]!.version = 2
  await context.setOffline(false)
  await expect(messages(page).getByText('1 change needs you')).toBeVisible()
  await expect(syncButton(page)).toHaveAccessibleName('Sync: Check, 1 change not sent')
  await expect(dinner).toBeVisible()
  await messages(page).getByRole('button', { name: 'Review' }).click()
  await expect(page.getByRole('alert')).toContainText('Someone else changed this')
  await audit(page)
  await page.getByRole('button', { name: /^Keep mine/ }).click()
  await expect.poll(() => requests.filter(request => request === 'DELETE expenses').length).toBe(2)
  await expect(page.getByRole('dialog', { name: 'Everything is saved' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(syncButton(page)).toHaveAccessibleName('Sync: All saved')
  await expect(dinner).toHaveCount(0)
})

test('changing sharing explains that it needs internet', async ({ page, context }) => {
  await setup(page)
  await page.goto(`/trips/${tripId}`)
  await page.getByRole('button', { name: 'Share', exact: true }).click()
  await context.setOffline(true)
  await expect(page.getByText('Needs internet.')).toBeVisible()
  await expect(page.getByRole('switch', { name: 'Shared link' })).toBeDisabled()
  await audit(page)
  await context.setOffline(false)
  await expect(page.getByRole('switch', { name: 'Shared link' })).toBeEnabled()
})

test('the owner sets up UPI collection and sees the QR code', async ({ page }) => {
  const { writes } = await setup(page)
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto(`/trips/${tripId}/settings`)
  await page.getByRole('button', { name: 'Set up UPI' }).click()
  await page.getByRole('button', { name: 'Save UPI collection' }).click()
  await expect(page.getByText('Enter a UPI ID such as name@bank.')).toBeVisible()
  await audit(page)
  await page.getByLabel('UPI ID', { exact: true }).fill('maya.trip@okbank')
  await page.getByLabel('Payee name').fill('Maya')
  await page.getByLabel('Amount per person (₹)').fill('2000')
  await page.getByLabel('Note (optional)').fill('Goa advance')
  await page.getByRole('switch', { name: 'Let people edit the amount' }).click()
  await audit(page)
  await page.getByRole('button', { name: 'Save UPI collection' }).click()
  await expect.poll(() => writes.length).toBe(1)
  expect(writes[0]).toEqual({ ...upi, allow_amount_edit: true })
  await expect(page.getByText('UPI collection saved', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'QR and link' }).click()
  await expect(page.getByRole('dialog').getByRole('img', { name: 'UPI QR code to pay ₹2,000 to Maya' })).toBeVisible()
  await audit(page)
})

for (const theme of ['light', 'dark']) {
  test(`the payment page asks for a fixed amount, with Pay always in reach: ${theme}`, async ({ page }) => {
    await setup(page, false, { upi, theme })
    await page.setViewportSize({ width: 320, height: 480 })
    await page.goto('/p/pay0token0123456')
    await expect(page.getByRole('heading', { name: 'Pay Maya ₹2,000' })).toBeVisible()
    await expect(page.getByText('Goa advance')).toBeVisible()
    const pay = page.getByRole('link', { name: 'Pay ₹2,000' })
    await expect(pay).toHaveAttribute('href', 'upi://pay?pa=maya.trip@okbank&pn=Maya&am=2000.00&cu=INR&tn=Goa%20advance')
    await expect(page.getByText(/copy the UPI ID and pay from a bank account/i)).toBeVisible()
    await expect(pay).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole('button', { name: 'Edit amount' })).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'See all expenses' })).toHaveCount(0)
    await page.getByRole('img', { name: /UPI QR code to pay ₹2,000/ }).scrollIntoViewIfNeeded()
    await expect(pay).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole('img', { name: /UPI QR code to pay ₹2,000/ })).toBeVisible()
    await audit(page)
  })
}

test('visitors change the amount only for themselves, and only when allowed', async ({ page }) => {
  const options = { upi: { ...upi, allow_amount_edit: true } }
  const { writes } = await setup(page, false, options)
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto('/p/pay0token0123456')
  const edit = page.getByRole('button', { name: 'Edit amount' })
  const pay = await page.getByRole('link', { name: 'Pay ₹2,000' }).boundingBox(), icon = await edit.boundingBox()
  expect(Math.abs(pay!.y - icon!.y)).toBeLessThan(2)
  expect(icon!.x).toBeGreaterThan(pay!.x + pay!.width - 1)
  await edit.click()
  await audit(page)
  await page.getByLabel('Amount in rupees').fill('1500.50')
  await page.getByRole('button', { name: 'Update' }).click()
  await expect(page.getByRole('link', { name: 'Pay ₹1,500.50' })).toHaveAttribute('href', /am=1500\.50&/)
  await expect(page.getByText('Maya asked for ₹2,000')).toBeVisible()
  await expect(edit).toBeFocused()
  await edit.click()
  await page.getByLabel('Amount in rupees').fill('2550')
  await page.getByRole('button', { name: 'Update' }).click()
  await expect(page.getByRole('link', { name: 'Pay ₹2,550' })).toHaveAttribute('href', /am=2550\.00&/)
  await expect(page.getByRole('img', { name: 'UPI QR code to pay ₹2,550 to Maya' })).toBeVisible()
  await expect(page.getByText('Scan with any UPI app')).toBeVisible()
  await audit(page)
  expect(writes).toEqual([])
  await page.reload()
  await expect(page.getByRole('link', { name: 'Pay ₹2,000' })).toBeVisible()

  options.upi.allow_amount_edit = false
  await page.reload()
  await expect(page.getByRole('link', { name: 'Pay ₹2,000' })).toBeVisible()
  await expect(edit).toHaveCount(0)
})

test('a payment link without an amount lets people type it in their UPI app', async ({ page }) => {
  await setup(page, false, { upi: { ...upi, allow_amount_edit: true } })
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto('/p/pay0token0123456?amount=any')
  await expect(page.getByRole('heading', { name: 'Pay Maya', exact: true })).toBeVisible()
  await expect(page.getByText('Enter the amount in your UPI app.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Pay with UPI app' })).toHaveAttribute('href', 'upi://pay?pa=maya.trip@okbank&pn=Maya&cu=INR&tn=Goa%20advance')
  await expect(page.getByRole('img', { name: 'UPI QR code to pay any amount to Maya' })).toBeVisible()
  await expect(page.getByText('Scan, then enter the amount')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Edit amount' })).toHaveCount(0)
  await expect(page.getByText('₹')).toHaveCount(0)
  await audit(page)
})

test('the shared expenses page shows nothing about paying', async ({ page }) => {
  await setup(page, false, { upi })
  const asked: string[] = []
  page.on('request', request => { if (request.url().includes('trip_upi_settings')) asked.push(request.url()) })
  await page.goto('/shared/goa/sample-share-token')
  await expect(page.getByText('Sunset dinner').first()).toBeVisible()
  await expect(page.getByText(/UPI|okbank/)).toHaveCount(0)
  await expect(page.getByRole('img', { name: /QR code/ })).toHaveCount(0)
  expect(asked).toEqual([])
})
