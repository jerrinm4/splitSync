import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { PRESETS } from '../src/lib/permissions'
import type { CashHandover } from '../src/types/trip'
import { ownerId, sampleTrip, tripId } from './fixtures'
import { setup, syncButton } from './mock-app'

const [aarav, maya] = sampleTrip.trip_members.map(member => member.id) as [string, string]
const funds = `/trips/${tripId}/funds`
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
const tile = (page: Page, name: string) => page.getByRole('region', { name: 'Number board' }).getByRole('link', { name: new RegExp(`^${name}`) }).or(page.getByRole('region', { name: 'Number board' }).getByRole('button', { name: new RegExp(`^${name}`) }))
const person = (page: Page, name = 'Maya') => people(page).getByRole('button', { name: new RegExp(`^${name}`) })

test('money is given, partly spent and taken back', async ({ page }) => {
  test.slow() // Many pages, each checked for accessibility in both themes.
  const { trip, writes } = await wallet(page)
  await page.goto(funds)
  await page.getByRole('button', { name: 'Give money' }).click()
  const give = page.getByRole('dialog', { name: 'Give money' })
  await give.getByRole('button', { name: 'Give money' }).click()
  await expect(give.getByText('Choose who gets the money.')).toBeVisible()
  await expect(give.getByText('Enter an amount above 0.')).toBeVisible()
  await give.getByLabel('Who gets it?').selectOption({ label: 'Maya' })
  await expect(give.getByText('Maya is settled.')).toBeVisible()
  await give.getByLabel('Amount (₹)').fill('10001')
  await expect(give.getByText('Only ₹10,000 is in the wallet. Add money to the wallet first.')).toBeVisible()
  await give.getByRole('button', { name: 'Give money' }).click()
  expect(writes).toEqual([])
  await give.getByLabel('Amount (₹)').fill('7000')
  await expect(give.getByText('₹7,000 more than Maya gets back. It stays with Maya, to spend or return.')).toBeVisible()
  await expect(give.getByText('After this: ₹3,000 in the wallet. Maya has ₹7,000 in hand.')).toBeVisible()
  await expectAccessible(page)
  await give.getByLabel('Note').fill('Groceries')
  await give.getByRole('button', { name: 'Give money' }).click()
  await expect(give).toHaveCount(0)
  expect(writes).toEqual([expect.objectContaining({ p_type: 'GIVE', p_member_id: maya, p_amount_paise: 700000, p_note: 'Groceries' })])

  await person(page).click()
  await people(page).getByRole('link', { name: 'Add purchase' }).click()
  await expect(page.getByLabel('Who paid?')).toHaveValue(maya)
  await expect(page.getByText('₹7,000 of given money left.')).toBeVisible()
  await page.getByLabel('Description').fill('Snacks')
  await page.getByLabel('Total Amount').fill('320')
  await expect(page.getByText('This uses money Maya was given. ₹6,680 of it will be left.')).toBeVisible()
  await page.getByRole('button', { name: 'Save Expense' }).click()

  // Back on the wallet page.
  await expect(person(page)).toContainText('Given ₹7,000 · Paid for ₹320')
  await expect(person(page)).toContainText('₹6,680in hand')
  await expect.poll(() => writes.length).toBe(2)
  expect(writes[1]).toMatchObject({ p_payment_source: 'MEMBER', p_paid_by_member_id: maya, p_cash_member_id: null, p_amount_paise: 32000 })
  await person(page).click()
  await expect(page.getByRole('list', { name: 'Money history of Maya' }).getByRole('listitem')).toHaveText([/Snacks.*Paid for an expense.*−₹320/, /Given from the wallet.*Groceries.*\+₹7,000/])
  await expect(page.getByRole('region', { name: 'Wallet transactions' })).toContainText('Given to Maya')
  await expectAccessible(page)

  await page.goto(`/trips/${tripId}`)
  await expect(page.getByRole('heading', { name: '₹3,000' })).toBeVisible()
  await expect(tile(page, 'With people')).toContainText('₹6,680')
  await expectAccessible(page)
  await page.goto(`/trips/${tripId}/members`)
  await expect(page.getByText('Has ₹6,680 in hand')).toHaveCount(1)
  // Everyone's share of the snacks is ₹80, and Maya paid nothing of it with their own money.
  await expect(page.getByRole('main').getByRole('listitem').filter({ hasText: 'Maya' })).toContainText('Owes₹80')
  await expectAccessible(page)
  await page.goto(`/trips/${tripId}/expenses`)
  await expect(page.getByText('Paid by Maya')).toBeVisible()
  await page.goto(`/trips/${tripId}/members/${maya}`)
  const card = page.getByRole('region', { name: 'Person wallet' })
  await expect(card).toContainText('₹6,680 in hand')
  await expectAccessible(page)

  await card.getByRole('button', { name: 'Take back' }).click()
  const back = page.getByRole('dialog', { name: 'Take money back from Maya' })
  await back.getByLabel('Amount (₹)').fill('7001')
  await expect(back.getByText('Maya was given only ₹7,000.')).toBeVisible()
  await back.getByLabel('Amount (₹)').fill('6700')
  await expect(back.getByText("₹20 more than Maya has left. It counts as Maya's own money for what they paid.")).toBeVisible()
  await back.getByRole('button', { name: 'Fill ₹6,680 to return' }).click()
  await expect(back.getByText('After this: ₹9,680 in the wallet. Maya owes ₹80.')).toBeVisible()
  await back.getByRole('button', { name: 'Take back' }).click()
  await expect(card).toContainText('Taken back+₹6,680')
  await expect(card.getByRole('button', { name: 'Take back' })).toHaveCount(0)
  expect(trip.cash_handovers!.map(({ type, amount_paise }) => [type, amount_paise])).toEqual([['GIVE', 700000], ['RETURN', 668000]])
  await page.goto(`/trips/${tripId}`)
  await expect(page.getByRole('heading', { name: '₹9,680' })).toBeVisible()
  await expect(tile(page, 'With people')).toContainText('nobody')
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
  await back.getByRole('button', { name: 'Fill ₹7,000 to return' }).click()
  for (refuse of [true, false]) {
    const asked = page.waitForRequest('**/rpc/move_cash')
    await back.getByRole('button', { name: 'Take back' }).click()
    await asked
    await expect(back.getByRole('button', { name: 'Saving...' })).toBeDisabled()
    await expect(back.getByText('After this: ₹10,000 in the wallet. Maya is settled.')).toBeVisible()
    await expect(back.getByRole('alert')).toHaveCount(0)
    answer()
    if (refuse) await expect(back.getByRole('button', { name: 'Take back' })).toBeEnabled()
  }
  await expect(back).toHaveCount(0)
  await expect(person(page)).toContainText('All used')
  expect(writes).toHaveLength(1)
})

/** Maya's group pays ₹2,500 each, and so far everyone's share is ₹2,500. Maya paid ₹3,550 of it. */
async function overpaid(page: Page, given: CashHandover[] = []) {
  const app = await wallet(page, given)
  const { trip } = app
  trip.trip_member_groups = [{ id: '80000000-0000-4000-8000-000000000001', trip_id: tripId, name: 'Full', amount_paise: 250000, member_ids: [maya], created_at: '', updated_at: '' }]
  const share = trip.trip_members.map(member => ({ member_id: member.id, amount_paise: 250000 }))
  trip.expenses = [
    { ...sampleTrip.expenses[1]!, title: 'Groceries', amount_paise: 355000, payment_source: 'MEMBER', paid_by_member_id: maya, expense_payers: [{ member_id: maya, amount_paise: 355000 }], expense_splits: share.slice(0, 2).map((item, index) => ({ ...item, amount_paise: index ? 250000 : 105000 })) },
  ]
  return app
}

test('someone who paid too much is given the extra back, and is settled everywhere', async ({ page }) => {
  test.slow() // Many pages, each checked for accessibility in both themes.
  const { writes } = await overpaid(page)
  await page.goto(`/trips/${tripId}/members`)
  const card = page.getByRole('main').getByRole('listitem').filter({ hasText: 'Maya' })
  // Aarav put in ₹10,000 for a share of ₹1,050.
  await expect(tile(page, 'To give back')).toContainText('₹10,000')
  await expect(card).toContainText('Gets back₹1,050')
  await expect(card).toContainText('₹1,050 extra')
  await card.getByRole('button', { name: 'Give back to Maya' }).click()
  const give = page.getByRole('dialog', { name: 'Give money to Maya' })
  await expect(give.getByText('Maya still gets ₹1,050.')).toBeVisible()
  await expect(give.getByLabel('Amount (₹)')).toHaveValue('1050')
  await expect(give.getByText('After this: ₹8,950 in the wallet. Maya is settled.')).toBeVisible()
  await expect(give.getByRole('status')).toHaveCount(0)
  await give.getByLabel('Amount (₹)').fill('1500')
  await expect(give.getByText('₹450 more than Maya gets back. It stays with Maya, to spend or return.')).toBeVisible()
  await expectAccessible(page)
  await give.getByRole('button', { name: 'Fill ₹1,050 to give back' }).click()
  await give.getByRole('button', { name: 'Give money' }).click()
  await expect(card).toContainText('Settled')
  await expect(card).not.toContainText('in hand')
  await expect(tile(page, 'To give back')).toContainText('₹8,950')
  await expect.poll(() => writes.at(-1)).toMatchObject({ p_type: 'GIVE', p_member_id: maya, p_amount_paise: 105000 })

  // The profile explains the amount line by line.
  await card.getByRole('link').click()
  const own = page.getByRole('region', { name: 'Person wallet' })
  await expect(own).toContainText('Paid for expenses+₹3,550Given to Maya−₹1,050Put in₹2,500Share of the expenses−₹2,500Settled₹0')
  await expect(own.getByRole('list', { name: 'Money history of Maya' }).getByRole('listitem')).toHaveText([/Given from the wallet.*−₹1,050/, /Groceries.*\+₹3,550/])
  await expectAccessible(page)
  await own.getByRole('link', { name: /Groceries/ }).click()
  await expect(page.getByRole('button', { name: 'Details for Groceries' })).toHaveAttribute('aria-expanded', 'true')
})

test('what someone pays above the given money is added to what they paid', async ({ page }) => {
  const { trip, writes } = await wallet(page, [handover('GIVE', 300000)])
  await page.goto(`/trips/${tripId}/expenses/new`)
  await page.getByText('Member', { exact: true }).click()
  await page.getByLabel('Who paid?').selectOption({ label: 'Maya' })
  await expect(page.getByText('₹3,000 of given money left.')).toBeVisible()
  await page.getByLabel('Description').fill('Cake')
  await page.getByLabel('Total Amount').fill('3550')
  await expect(page.getByText('₹550 more than Maya was given. It is added to what Maya paid.')).toBeVisible()
  await expectAccessible(page)
  await page.getByText('Estimated', { exact: true }).click()
  await expect(page.getByText('An estimate does not use the ₹3,000 Maya was given until it is marked paid.')).toBeVisible()
  await page.getByText('Paid', { exact: true }).click()
  await page.getByRole('button', { name: 'Save Expense' }).click()
  await expect.poll(() => writes.length).toBe(1)
  // Opened directly, so the form goes to the event page afterwards.
  await expect(page.getByRole('heading', { name: '₹7,000' })).toBeVisible()
  await expect(tile(page, 'With people')).toContainText('nobody')

  await page.goto(`/trips/${tripId}/members/${maya}`)
  const own = page.getByRole('region', { name: 'Person wallet' })
  // A share of ₹887.50, and ₹550 of their own money.
  await expect(own).toContainText('Put in₹550Share of the expenses−₹887.5Owes₹337.5')
  await page.goto(funds)
  await expect(person(page)).toContainText('₹550own money used')
  expect(trip.expenses[0]).toMatchObject({ payment_source: 'MEMBER', expense_payers: [{ member_id: maya, amount_paise: 355000 }] })
})

test('the board shows what to give back by the amount per head or by the real cost, and everything follows it', async ({ page }) => {
  test.slow() // Many pages, each checked for accessibility in both themes.
  const { trip } = await overpaid(page)
  // The share so far is only ₹1,800.
  trip.expenses[0]!.expense_splits = [{ member_id: aarav, amount_paise: 175000 }, { member_id: maya, amount_paise: 180000 }]
  await page.goto(`/trips/${tripId}`)
  const board = page.getByRole('region', { name: 'Number board' })
  await expect(board.getByRole('radio', { name: 'Per head' })).toBeChecked()
  await expect(tile(page, 'To give back')).toContainText('₹9,300')
  await expect(tile(page, 'In the wallet')).toContainText('₹10,000')
  await expectAccessible(page)
  await tile(page, 'To give back').click()
  await expect(page.getByRole('group', { name: 'Filter members' })).toBeVisible()

  const card = page.getByRole('main').getByRole('listitem').filter({ hasText: 'Maya' })
  await expect(card).toContainText('Gets back₹1,050')
  await page.getByText('Actual cost', { exact: true }).click()
  await expect(card).toContainText('Gets back₹1,750')
  await expect(tile(page, 'To give back')).toContainText('₹10,000')
  await tile(page, 'To give back').click()
  await expect(page.getByText('2 of 4 people')).toBeVisible()
  await expectAccessible(page)
  await page.getByRole('button', { name: 'Copy message' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /^Gets back/ }).click()
  await expect(page.getByRole('region', { name: 'Message' })).toContainText('Maya - ₹1,750 ✅')
  await page.keyboard.press('Escape')

  // Remembered, also on the other pages.
  await page.goto(`/trips/${tripId}/members/${maya}`)
  await expect(page.getByRole('region', { name: 'Balance' })).toContainText('Gets back₹1,750')
  await page.goto(`/trips/${tripId}`)
  await page.getByText('Per head', { exact: true }).click()
  await page.getByRole('button', { name: 'Give money', exact: true }).click()
  await page.getByLabel('Who gets it?').selectOption({ label: 'Maya' })
  await expect(page.getByRole('button', { name: 'Fill ₹1,050 to give back' })).toBeVisible()
  await page.getByRole('button', { name: 'Fill ₹1,750 by actual cost' }).click()
  await expect(page.getByLabel('Amount (₹)')).toHaveValue('1750')
})

test('an older purchase with given money counts as paid by that person, and is saved like that after an edit', async ({ page }) => {
  const { trip, writes } = await wallet(page, [handover('GIVE', 700000)])
  trip.expenses = [{ ...sampleTrip.expenses[1]!, cash_member_id: maya }]
  await page.goto(`/trips/${tripId}/expenses`)
  await expect(page.getByText('Paid by Maya')).toBeVisible()
  await page.getByRole('button', { name: 'Select', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Select Sunset dinner' }).click()
  await page.getByRole('region', { name: 'Selected expenses' }).getByRole('button', { name: 'Mark estimated' }).click()
  await expect.poll(() => writes.length).toBe(1)
  expect(writes[0]).toMatchObject({ p_is_paid: false, p_payment_source: 'TRIP_WALLET', p_cash_member_id: maya })

  await page.goto(`/trips/${tripId}/expenses/${trip.expenses[0]!.id}/edit`)
  await expect(page.getByLabel('Who paid?')).toHaveValue(maya)
  await page.getByText('Paid', { exact: true }).click()
  // The ₹2,400 of this expense is not counted twice.
  await expect(page.getByText('This uses money Maya was given. ₹4,600 of it will be left.')).toBeVisible()
  await page.getByRole('button', { name: 'Update Expense' }).click()
  // The first change may be sent again, because the page was left before its answer came.
  await expect.poll(() => writes.at(-1)).toMatchObject({ p_payment_source: 'MEMBER', p_paid_by_member_id: maya, p_cash_member_id: null })
})

test('giving money and buying work without internet and are sent in order', async ({ page, context }) => {
  const { writes, requests } = await wallet(page)
  // The installed app keeps every page on the phone. The test server does not, so open the form once while online.
  await page.goto(`/trips/${tripId}/expenses/new`)
  await expect(page.getByLabel('Description')).toBeVisible()
  await page.getByRole('link', { name: 'Funds' }).click()
  await expect(people(page)).toBeVisible()
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Give money' }).click()
  await page.getByLabel('Who gets it?').selectOption({ label: 'Maya' })
  await page.getByLabel('Amount (₹)').fill('7000')
  await page.getByRole('dialog').getByRole('button', { name: 'Give money' }).click()
  await expect(person(page)).toContainText('₹7,000in hand')
  await person(page).click()
  await expect(people(page).getByText('Waiting to sync', { exact: true })).toBeVisible()
  await people(page).getByRole('link', { name: 'Add purchase' }).click()
  await page.getByLabel('Description').fill('Snacks')
  await page.getByLabel('Total Amount').fill('320')
  await page.getByRole('button', { name: 'Save Expense' }).click()
  await expect(person(page)).toContainText('₹6,680in hand')
  await expect(syncButton(page)).toHaveAccessibleName('Sync: Offline, 2 changes not sent')
  await syncButton(page).click()
  await expect(page.getByText('Give ₹7,000 to Maya')).toBeVisible()
  await page.keyboard.press('Escape')
  expect(writes).toEqual([])

  await context.setOffline(false)
  await expect.poll(() => writes.length).toBe(2)
  await expect(syncButton(page)).toHaveAccessibleName('Sync: All saved')
  // Reading in the background also uses POST, for calls named get_…
  expect(requests.filter(request => !request.includes(' get_'))).toEqual(['POST move_cash', 'POST create_expense'])
  await expect(person(page)).toContainText('₹6,680in hand')
})

test('co-admins see who holds money, and change only what they may', async ({ page }) => {
  await wallet(page, [handover('GIVE', 700000)], { access: preset('own') })
  await page.goto(funds)
  await person(page).click()
  await expect(people(page).getByRole('link', { name: 'Add purchase' })).toBeVisible()
  for (const name of ['Give money', 'Give more', 'Take back']) await expect(page.getByRole('button', { name })).toHaveCount(0)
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
  await expect(people(page)).toContainText('Give wallet money to someone who buys for the event')
  await expect(page.getByText('more with people')).toHaveCount(0)
  await expectAccessible(page)
  for (const [path, heading] of [['', sampleTrip.name], ['/members', 'Members'], [`/members/${maya}`, 'Maya'], ['/expenses/new', 'Add Expense']] as const) {
    await page.goto(`/trips/${tripId}${path}`)
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible()
    await expect(page.getByText(/in hand|given money|Per head|Sponsor/)).toHaveCount(0)
  }
})

test('the shared link never asks for or shows who has money to spend', async ({ page }) => {
  const { trip } = await wallet(page, [handover('GIVE', 700000)])
  trip.expenses = [{ ...sampleTrip.expenses[1]!, cash_member_id: maya }]
  const asked: string[] = []
  page.on('request', request => { if (request.url().includes('/rest/v1/')) asked.push(decodeURIComponent(request.url())) })
  await page.goto('/shared/goa/sample-share-token')
  await expect(page.getByText('Sunset dinner').first()).toBeVisible()
  expect(asked.join('\n')).toContain('fund_transactions')
  expect(asked.join('\n')).not.toContain('cash')
  await expect(page.getByText(/With people|in hand|In the wallet/)).toHaveCount(0)
  // Aarav put in ₹10,000 and ₹2,400 was spent. How much of the rest is with Maya is not said.
  await expect(page.getByText('Money left')).toBeVisible()
  await expect(page.getByText('₹7,600')).toBeVisible()
  await page.getByText('Members (4)').click()
  await expect(page.getByRole('button', { name: /^Maya/ })).toContainText('Owes₹600')
})
