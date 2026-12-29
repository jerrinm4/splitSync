import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { PRESETS } from '../src/lib/permissions'
import type { CashHandover } from '../src/types/trip'
import { ownerId, sampleTrip, tripId } from './fixtures'
import { setup } from './mock-app'

const [aarav, maya] = sampleTrip.trip_members.map(member => member.id) as [string, string]
const funds = `/trips/${tripId}/funds`
/** The development server builds the form when it is first opened, which can take a while. */
const FIRST_OPEN = { timeout: 20000 }
const preset = (id: string) => [...PRESETS.find(item => item.id === id)!.permissions]

const handover = (type: 'GIVE' | 'RETURN', amount_paise: number, member_id = maya): CashHandover => ({
  id: crypto.randomUUID(), trip_id: tripId, member_id, type, amount_paise, note: 'Groceries', occurred_at: '2026-12-29T05:00:00Z', created_at: '2026-12-29T05:00:00Z', created_by: ownerId, idempotency_key: crypto.randomUUID(),
})

/** Aarav put ₹10,000 in the wallet. Nothing is spent yet. */
async function wallet(page: Page, given: CashHandover[] = [], options: Parameters<typeof setup>[2] = {}) {
  await page.setViewportSize({ width: 360, height: 780 })
  const app = await setup(page, true, options)
  app.trip.expenses = []
  app.trip.fund_transactions = [{ ...app.trip.fund_transactions[0]!, member_id: aarav, amount_paise: 1000000 }]
  app.trip.cash_handovers = given
  return app
}

async function expectAccessible(page: Page) {
  for (const mode of ['dark', 'light']) {
    await page.evaluate(theme => { document.documentElement.classList.toggle('dark', theme === 'dark'); document.documentElement.classList.toggle('light', theme === 'light') }, mode)
    await page.waitForTimeout(300)
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
    expect(violations.map(({ id, nodes }) => [mode, id, nodes.map(node => node.failureSummary)])).toEqual([])
    expect(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('main, [role="dialog"]')].every(element => element.scrollWidth <= element.clientWidth + 1)), `${mode} fits the screen`).toBe(true)
  }
}

const people = (page: Page) => page.getByRole('region', { name: 'Money with people' })
const person = (page: Page, name = 'Maya') => people(page).getByRole('button', { name: new RegExp(`^${name}`) })

const splitBetween = async (page: Page, ...names: string[]) => { for (const name of names) await page.getByRole('checkbox', { name: `Include ${name} in Split Between` }).check() }

test('money is given, partly spent and taken back', async ({ page }) => {
  test.slow() // Many pages, each checked for accessibility in both themes.
  const { trip, writes } = await wallet(page)
  await page.goto(funds)
  await people(page).getByRole('button', { name: 'Give money' }).click()
  const give = page.getByRole('dialog', { name: 'Give money to a buyer' })
  await give.getByRole('button', { name: 'Give money' }).click()
  await expect(give.getByText('Choose who gets the money.')).toBeVisible()
  await expect(give.getByText('Enter an amount above 0.')).toBeVisible()
  await give.getByLabel('Who is buying?').selectOption({ label: 'Maya' })
  await give.getByLabel('Amount (₹)').fill('10001')
  await expect(give.getByText('Only ₹10,000 is in the wallet. Add money to the wallet first.')).toBeVisible()
  await give.getByRole('button', { name: 'Give money' }).click()
  expect(writes).toEqual([])
  await give.getByLabel('Amount (₹)').fill('7000')
  await expect(give.getByText('After this: ₹3,000 in the wallet, ₹7,000 with Maya.')).toBeVisible()
  await expectAccessible(page)
  await give.getByLabel('Note').fill('Groceries')
  await give.getByRole('button', { name: 'Give money' }).click()
  await expect(give).toHaveCount(0)
  expect(writes).toEqual([expect.objectContaining({ p_type: 'GIVE', p_member_id: maya, p_amount_paise: 700000, p_note: 'Groceries' })])

  await person(page).click()
  await people(page).getByRole('link', { name: 'Add purchase' }).click()
  await expect(page.getByLabel('Whose money')).toHaveValue(maya)
  await page.getByLabel('Description').fill('Snacks')
  await page.getByLabel('Total Amount').fill('320')
  await expect(page.getByText('Maya will have ₹6,680 left.')).toBeVisible()
  await splitBetween(page, 'Aarav', 'Maya')
  await page.getByRole('button', { name: 'Save Expense' }).click()
  await expect(page.getByRole('dialog').getByText('Shared wallet (Maya)')).toBeVisible()
  await page.getByRole('button', { name: 'Confirm', exact: true }).click()

  // Back on the wallet page.
  await expect(person(page)).toContainText('Given ₹7,000 · Spent ₹320')
  await expect(person(page)).toContainText('₹6,680left')
  await expect.poll(() => writes.length).toBe(2)
  expect(writes[1]).toMatchObject({ p_payment_source: 'TRIP_WALLET', p_cash_member_id: maya, p_amount_paise: 32000 })
  await person(page).click()
  await expect(page.getByRole('list', { name: 'Money history of Maya' }).getByRole('listitem')).toHaveText([/Snacks.*Bought.*-₹320/, /Given.*Groceries.*\+₹7,000/])
  await expect(page.getByRole('region', { name: 'Wallet transactions' })).toContainText('Given to Maya')
  await expectAccessible(page)

  await page.goto(`/trips/${tripId}`)
  const split = page.getByRole('link', { name: 'In wallet' })
  await expect(split).toContainText('In wallet ₹3,000')
  await expect(split).toContainText('With people ₹6,680')
  await expect(page.getByRole('heading', { name: '₹9,680' })).toBeVisible()
  await expectAccessible(page)
  await page.goto(`/trips/${tripId}/members`)
  await expect(page.getByText('Has ₹6,680 of wallet money')).toHaveCount(1)
  await expectAccessible(page)
  await page.goto(`/trips/${tripId}/expenses`)
  await expect(page.getByText('Shared wallet (Maya)')).toBeVisible()
  await page.goto(`/trips/${tripId}/members/${maya}`)
  const card = page.getByRole('region', { name: 'Wallet money with Maya' })
  await expect(card).toContainText('₹6,680')
  await expectAccessible(page)

  await card.getByRole('button', { name: 'Take back' }).click()
  const back = page.getByRole('dialog', { name: 'Take money back from Maya' })
  await back.getByLabel('Amount (₹)').fill('6681')
  await expect(back.getByText('Maya has only ₹6,680.')).toBeVisible()
  await back.getByRole('button', { name: 'Fill all ₹6,680' }).click()
  await expect(back.getByText('After this: ₹9,680 in the wallet, ₹0 with Maya.')).toBeVisible()
  await back.getByRole('button', { name: 'Take back' }).click()
  await expect(card).toContainText('Settled')
  await expect(card).toContainText('Taken back ₹6,680')
  expect(trip.cash_handovers!.map(({ type, amount_paise }) => [type, amount_paise])).toEqual([['GIVE', 700000], ['RETURN', 668000]])
  await page.goto(`/trips/${tripId}`)
  await expect(page.getByRole('heading', { name: '₹9,680' })).toBeVisible()
  await expect(page.getByText('In wallet')).toHaveCount(0)
})

test('the form keeps its amounts while a slow server answers, and works again after a refusal', async ({ page }) => {
  const { writes } = await wallet(page, [handover('GIVE', 700000)])
  let answer = () => {}
  let refuse = false
  await page.route('**/rpc/move_cash', async route => {
    await new Promise<void>(resolve => { answer = resolve })
    await (refuse ? route.fulfill({ status: 400, json: { message: 'This member does not have that much wallet money', code: 'P0001' } }) : route.fallback())
  })
  await page.goto(funds)
  await person(page).click()
  await people(page).getByRole('button', { name: 'Take back' }).click()
  const back = page.getByRole('dialog', { name: 'Take money back from Maya' })
  await back.getByRole('button', { name: 'Fill all ₹7,000' }).click()
  for (refuse of [true, false]) {
    const asked = page.waitForRequest('**/rpc/move_cash')
    await back.getByRole('button', { name: 'Take back' }).click()
    await asked
    await expect(back.getByRole('button', { name: 'Saving...' })).toBeDisabled()
    await expect(back.getByText('After this: ₹10,000 in the wallet, ₹0 with Maya.')).toBeVisible()
    await expect(back.getByRole('alert')).toHaveCount(0)
    answer()
    if (refuse) await expect(back.getByRole('button', { name: 'Take back' })).toBeEnabled()
  }
  await expect(back).toHaveCount(0)
  await expect(person(page)).toContainText('Settled')
  expect(writes).toHaveLength(1)
})

test('spending more than was given is saved, and then paid back', async ({ page }) => {
  const { writes } = await wallet(page, [handover('GIVE', 700000)])
  await page.goto(`/trips/${tripId}/expenses/new`)
  await expect(page.getByLabel('Whose money')).toHaveValue('', FIRST_OPEN)
  await page.getByLabel('Whose money').selectOption({ label: 'Maya (₹7,000 left)' })
  await page.getByLabel('Description').fill('Cake')
  await page.getByLabel('Total Amount').fill('7200')
  await expect(page.getByText('This is more than Maya has. You can save it, and then pay Maya back ₹200 from the wallet.')).toBeVisible()
  await expectAccessible(page)
  await page.getByRole('button', { name: 'Estimated' }).click()
  await expect(page.getByText("An estimate does not use Maya's money until it is marked paid.")).toBeVisible()
  await page.getByRole('button', { name: 'Paid', exact: true }).click()
  await splitBetween(page, 'Aarav', 'Maya')
  await page.getByRole('button', { name: 'Save Expense' }).click()
  await page.getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect.poll(() => writes.length).toBe(1)
  // Opened directly, so the form goes to the event page afterwards.
  await expect(page.getByRole('heading', { name: '₹2,800' })).toBeVisible()

  await page.goto(funds)
  await expect(person(page)).toContainText('₹200to pay back')
  await expect(page.getByText('To pay back ₹200')).toBeVisible()
  await person(page).click()
  await expect(people(page).getByRole('button', { name: 'Take back', exact: true })).toHaveCount(0)
  await expectAccessible(page)
  await people(page).getByRole('button', { name: 'Pay back', exact: true }).click()
  const pay = page.getByRole('dialog', { name: 'Pay Maya back' })
  await expect(pay.getByLabel('Amount (₹)')).toHaveValue('200')
  await expect(pay.getByText('After this: ₹2,800 in the wallet, ₹0 with Maya.')).toBeVisible()
  await pay.getByRole('button', { name: 'Give money' }).click()
  await expect(person(page)).toContainText('Settled')
  await expect(page.getByText('To pay back')).toHaveCount(0)
})

test('editing and bulk changes keep whose money paid, and it can be changed', async ({ page }) => {
  const { trip, writes } = await wallet(page, [handover('GIVE', 700000)])
  trip.expenses = [{ ...sampleTrip.expenses[1]!, cash_member_id: maya }]
  await page.goto(`/trips/${tripId}/expenses`)
  await page.getByRole('button', { name: 'Select', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Select Sunset dinner' }).click()
  await page.getByRole('region', { name: 'Selected expenses' }).getByRole('button', { name: 'Mark estimated' }).click()
  await expect.poll(() => writes.length).toBe(1)
  expect(writes[0]).toMatchObject({ p_is_paid: false, p_cash_member_id: maya })

  await page.goto(`/trips/${tripId}/expenses/${trip.expenses[0]!.id}/edit`)
  // The ₹2,400 of this expense is not counted twice.
  await expect(page.getByLabel('Whose money').locator('option:checked')).toHaveText('Maya (₹7,000 left)')
  await page.getByLabel('Whose money').selectOption({ label: 'Wallet' })
  await page.getByRole('button', { name: 'Update Expense' }).click()
  await page.getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect.poll(() => writes.length).toBe(2)
  expect(writes[1]).toMatchObject({ p_payment_source: 'TRIP_WALLET', p_cash_member_id: null })
})

test('giving money and buying work without internet and are sent in order', async ({ page, context }) => {
  const { writes, requests } = await wallet(page)
  // The installed app keeps every page on the phone. The test server does not, so open the form once while online.
  await page.goto(`/trips/${tripId}/expenses/new`)
  await expect(page.getByLabel('Description')).toBeVisible(FIRST_OPEN)
  await page.getByRole('link', { name: 'Funds' }).click()
  await expect(people(page)).toBeVisible()
  await context.setOffline(true)
  await people(page).getByRole('button', { name: 'Give money' }).click()
  await page.getByLabel('Who is buying?').selectOption({ label: 'Maya' })
  await page.getByLabel('Amount (₹)').fill('7000')
  await page.getByRole('dialog').getByRole('button', { name: 'Give money' }).click()
  await expect(person(page)).toContainText('₹7,000left')
  await person(page).click()
  await expect(people(page).getByText('Waiting to sync', { exact: true })).toBeVisible()
  await people(page).getByRole('link', { name: 'Add purchase' }).click()
  await page.getByLabel('Description').fill('Snacks')
  await page.getByLabel('Total Amount').fill('320')
  await splitBetween(page, 'Aarav', 'Maya')
  await page.getByRole('button', { name: 'Save Expense' }).click()
  await page.getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(person(page)).toContainText('₹6,680left')
  await expect(page.getByRole('region', { name: 'Sync status' })).toContainText('2 changes are waiting to sync')
  await page.getByRole('region', { name: 'Sync status' }).getByRole('button').first().click()
  await expect(page.getByText('Give ₹7,000 to Maya')).toBeVisible()
  await page.keyboard.press('Escape')
  expect(writes).toEqual([])

  await context.setOffline(false)
  await expect.poll(() => writes.length).toBe(2)
  await expect(page.getByRole('region', { name: 'Sync status' })).toHaveCount(0)
  expect(requests).toEqual(['POST move_cash', 'POST create_expense'])
  await expect(person(page)).toContainText('₹6,680left')
})

test('co-admins see who holds money, and change only what they may', async ({ page }) => {
  await wallet(page, [handover('GIVE', 700000)], { access: preset('own') })
  await page.goto(funds)
  await person(page).click()
  await expect(people(page).getByRole('link', { name: 'Add purchase' })).toBeVisible()
  for (const name of ['Give money', 'Give more', 'Take back']) await expect(people(page).getByRole('button', { name })).toHaveCount(0)
})

test('someone who can only look sees the amounts and nothing to press, or nothing at all', async ({ page }) => {
  const { trip } = await wallet(page, [handover('GIVE', 700000)], { access: [] })
  await page.goto(funds)
  await person(page).click()
  await expect(people(page).getByRole('link')).toHaveCount(0)
  await expect(people(page).getByRole('button')).toHaveCount(2)
  trip.cash_handovers = []
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Shared wallet' })).toBeVisible()
  await expect(people(page)).toHaveCount(0)
})

test('an event where nobody holds money looks the same as before', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await setup(page)
  await page.goto(funds)
  await expect(people(page)).toContainText('Give wallet money to someone who buys for the event.')
  await expect(page.getByText('In wallet')).toHaveCount(0)
  await expectAccessible(page)
  for (const path of ['', '/members', `/members/${maya}`, '/expenses/new']) {
    await page.goto(`/trips/${tripId}${path}`)
    await expect(page.getByRole('main')).toContainText(/\w/)
    await page.waitForLoadState('networkidle')
    await expect(page.getByText(/In wallet|of wallet money|Wallet money with|Whose money/)).toHaveCount(0)
  }
})

test('the shared link never asks for or shows who holds money', async ({ page }) => {
  const { trip } = await wallet(page, [handover('GIVE', 700000)])
  trip.expenses = [{ ...sampleTrip.expenses[1]!, cash_member_id: maya }]
  const asked: string[] = []
  page.on('request', request => { if (request.url().includes('/rest/v1/')) asked.push(decodeURIComponent(request.url())) })
  await page.goto('/shared/goa/sample-share-token')
  await expect(page.getByText('Sunset dinner').first()).toBeVisible()
  expect(asked.join('\n')).toContain('fund_transactions')
  expect(asked.join('\n')).not.toContain('cash')
  await expect(page.getByText(/Shared wallet \(|With people|In wallet/)).toHaveCount(0)
})
