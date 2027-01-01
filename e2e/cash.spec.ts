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
/** The question which money paid, in the form of an expense. */
const paidWith = (page: Page, name = 'Maya') => page.getByRole('group', { name: `Paid with, ${name}` })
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
  await expect(give.getByText('After this: ₹3,000 in the wallet. Maya has ₹7,000 of given money.')).toBeVisible()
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
  await expect(paidWith(page).getByRole('radio', { name: 'Given money' })).toBeChecked()
  await expect(paidWith(page).getByText('₹6,680 of given money will be left.')).toBeVisible()
  await page.getByRole('button', { name: 'Save Expense' }).click()

  // Back on the wallet page.
  await expect(person(page)).toContainText('Got ₹7,000 · Spent ₹320')
  await expect(person(page)).toContainText('₹6,680left')
  await expect.poll(() => writes.length).toBe(2)
  // All of it was given money: a wallet expense with the name of the buyer, as older versions of the app know it.
  expect(writes[1]).toMatchObject({ p_payment_source: 'TRIP_WALLET', p_paid_by_member_id: null, p_payers: null, p_cash_member_id: maya, p_amount_paise: 32000 })
  await person(page).click()
  await expect(page.getByRole('list', { name: 'Given money of Maya' }).getByRole('listitem')).toHaveText([/Got from the wallet.*Groceries.*\+₹7,000.*Left ₹7,000/, /Snacks.*−₹320.*Left ₹6,680/])
  await expect(page.getByRole('region', { name: 'Wallet transactions' })).toContainText('Given to Maya')
  await expectAccessible(page)

  await page.goto(`/trips/${tripId}`)
  await expect(page.getByRole('heading', { name: '₹3,000' })).toBeVisible()
  await expect(tile(page, 'With people')).toContainText('₹6,680')
  await expectAccessible(page)
  await page.goto(`/trips/${tripId}/members`)
  await expect(page.getByText('₹6,680 given money left + ₹80 left to pay = gives ₹6,760')).toHaveCount(1)
  // Everyone's share of the snacks is ₹80, and Maya paid nothing of it with their own money.
  await expect(page.getByRole('main').getByRole('listitem').filter({ hasText: 'Maya' })).toContainText('Owes₹80')
  await expectAccessible(page)
  await page.goto(`/trips/${tripId}/expenses`)
  await expect(page.getByText('Paid by Maya')).toBeVisible()
  await page.goto(`/trips/${tripId}/members/${maya}`)
  await expect(page.getByRole('region', { name: 'Balance' })).toContainText('To settle, Maya gives₹6,760')
  const card = page.getByRole('region', { name: 'Given money' })
  await expect(card).toContainText('Got₹7,000Spent on 1 expense₹320Left₹6,680')
  await expectAccessible(page)

  await card.getByRole('button', { name: 'Take back' }).click()
  const back = page.getByRole('dialog', { name: 'Take money back from Maya' })
  await back.getByLabel('Amount (₹)').fill('7001')
  await expect(back.getByText('Maya has only ₹6,680 of given money left.')).toBeVisible()
  await back.getByRole('button', { name: 'Fill all ₹6,680' }).click()
  await expect(back.getByText('After this: ₹9,680 in the wallet. Maya owes ₹80.')).toBeVisible()
  await back.getByRole('button', { name: 'Take back' }).click()
  await expect(card).toContainText('Taken back₹6,680Left₹0')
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
  await back.getByRole('button', { name: 'Fill all ₹7,000' }).click()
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
async function overpaid(page: Page, given: CashHandover[] = [], options: Parameters<typeof setup>[2] = {}) {
  const app = await wallet(page, given, options)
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
  const { writes, requests } = await overpaid(page)
  await page.goto(`/trips/${tripId}/members`)
  const card = page.getByRole('main').getByRole('listitem').filter({ hasText: 'Maya' })
  // Aarav put in ₹10,000 for a share of ₹1,050.
  await expect(tile(page, 'To give back')).toContainText('₹10,000')
  await expect(card).toContainText('Gets back₹1,050')
  await expect(card).toContainText('₹1,050 extra')
  await card.getByRole('button', { name: 'Give back to Maya' }).click()
  const give = page.getByRole('dialog', { name: 'Give money back to Maya' })
  await expect(give.getByLabel('Amount (₹)')).toHaveValue('1050')
  await expect(give.getByText('After this: ₹8,950 in the wallet.')).toBeVisible()
  await expect(give.getByRole('status')).toHaveCount(0)
  await expect(give.getByLabel('Who received it?')).toHaveCount(0)
  await give.getByLabel('Amount (₹)').fill('10001')
  await expect(give.getByText('Only ₹10,000 is in the wallet.')).toBeVisible()
  await give.getByLabel('Amount (₹)').fill('1500')
  await expect(give.getByText('₹450 more than Maya gets back. Maya then has to pay it again.')).toBeVisible()
  await expectAccessible(page)
  await give.getByRole('button', { name: 'Fill ₹1,050 to give back' }).click()
  await give.getByRole('button', { name: 'Give back', exact: true }).click()
  await expect(card).toContainText('Settled')
  await expect(tile(page, 'To give back')).toContainText('₹8,950')
  await expect.poll(() => writes.at(-1)).toMatchObject({ p_member_id: maya, p_amount_paise: 105000 })
  expect(requests).toContain('POST remove_funds')

  // The profile explains the amount line by line.
  await card.getByRole('link').click()
  const own = page.getByRole('region', { name: 'Own money' })
  await expect(own).toContainText('Paid from own pocket+₹3,550Given back−₹1,050Paid₹2,500Share of the costs−₹2,500Even₹0')
  await expect(own.getByRole('list', { name: 'Own money of Maya' }).getByRole('listitem')).toHaveText([/Groceries.*\+₹3,550/, /Given back.*−₹1,050/])
  await expect(page.getByRole('region', { name: 'Given money' })).toHaveCount(0)
  await expectAccessible(page)
  await own.getByRole('link', { name: /Groceries/ }).click()
  await expect(page.getByRole('button', { name: 'Details for Groceries' })).toHaveAttribute('aria-expanded', 'true')
})

test('what is above the given money comes from their own pocket by itself', async ({ page }) => {
  const { trip, writes } = await wallet(page, [handover('GIVE', 300000)])
  await page.goto(`/trips/${tripId}/expenses/new`)
  await page.getByText('Member', { exact: true }).click()
  await page.getByLabel('Who paid?').selectOption({ label: 'Maya' })
  await expect(page.getByText('₹3,000 of given money left.')).toBeVisible()
  await page.getByLabel('Description').fill('Cake')
  await page.getByLabel('Total Amount').fill('3550')
  await expect(page.getByText("Only ₹3,000 of given money is left, so ₹550 is from Maya's own pocket.")).toBeVisible()
  await expect(page.getByLabel('Given money, Maya')).toHaveValue('3000')
  await expect(page.getByLabel('Own pocket, Maya')).toHaveValue('550')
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
  // A share of ₹887.50, and ₹550 of their own money.
  await expect(page.getByRole('region', { name: 'Own money' })).toContainText('Paid from own pocket+₹550Paid₹550Share of the costs−₹887.50Left to pay₹337.50')
  await expect(page.getByRole('region', { name: 'Given money' })).toContainText('Got₹3,000Spent on 1 expense₹3,000Left₹0')
  await page.goto(funds)
  await expect(person(page)).toContainText('All used')
  expect(trip.expenses[0]).toMatchObject({ payment_source: 'MEMBER', expense_payers: [{ member_id: maya, amount_paise: 355000, given_paise: 300000 }] })
  await page.goto(`/trips/${tripId}/expenses`)
  await page.getByRole('button', { name: 'Details for Cake' }).click()
  await expect(page.getByText('₹3,000 given money, ₹550 own pocket')).toBeVisible()
})

test('which money paid can be chosen and split by hand, and an edit opens with that choice', async ({ page }) => {
  test.slow() // The form is opened four times.
  const { writes } = await wallet(page, [handover('GIVE', 725000)])
  await page.goto(`/trips/${tripId}/expenses/new`)
  await page.getByText('Member', { exact: true }).click()
  // Someone without given money pays from their own pocket, without a question.
  await page.getByLabel('Who paid?').selectOption({ label: 'Neha' })
  await expect(paidWith(page, 'Neha')).toHaveCount(0)
  await page.getByLabel('Who paid?').selectOption({ label: 'Maya' })
  await page.getByLabel('Description').fill('Dinner')
  await page.getByLabel('Total Amount').fill('9000')
  const [given, own] = [page.getByLabel('Given money, Maya'), page.getByLabel('Own pocket, Maya')]
  await expect(given).toHaveValue('7250')
  await expect(own).toHaveValue('1750')

  // Either amount can be changed, and the other one follows.
  await given.fill('5000')
  await expect(paidWith(page).getByRole('radio', { name: 'Split' })).toBeChecked()
  await expect(own).toHaveValue('4000')
  await own.fill('1000')
  await expect(given).toHaveValue('8000')
  await expect(paidWith(page).getByRole('alert')).toHaveText('Maya has only ₹7,250 of given money left.')
  await expectAccessible(page)
  await page.getByRole('button', { name: 'Save Expense' }).click()
  await expect(page.locator('[data-action-bar]').getByRole('alert')).toHaveText('Maya has only ₹7,250 of given money left.')
  expect(writes).toEqual([])
  await own.fill('')
  await own.blur()
  await expect(own).toHaveValue('1750')
  await own.fill('3000')

  // The choice is kept with the rest of an unfinished expense.
  await page.reload()
  await expect(own).toHaveValue('3000')
  await expect(given).toHaveValue('6000')
  await page.getByRole('button', { name: 'Save Expense' }).click()
  await expect.poll(() => writes.length).toBe(1)
  expect(writes[0]).toMatchObject({ p_payment_source: 'MEMBER', p_cash_member_id: null, p_payers: [{ member_id: maya, amount_paise: 900000, given_paise: 600000 }] })

  const edit = async () => {
    await page.getByRole('link', { name: 'Expenses', exact: true }).first().click()
    const details = page.getByRole('button', { name: 'Details for Dinner' })
    if (await details.getAttribute('aria-expanded') !== 'true') await details.click()
    await page.getByRole('link', { name: 'Edit', exact: true }).click()
    await expect(page.getByLabel('Who paid?')).toHaveValue(maya)
  }
  await edit()
  await expect(given).toHaveValue('6000')
  await paidWith(page).getByText('Own pocket', { exact: true }).first().click()
  await expect(paidWith(page).getByText('It is added to what Maya paid. The ₹7,250 of given money stays as it is.')).toBeVisible()
  await page.getByRole('button', { name: 'Update Expense' }).click()
  await expect.poll(() => writes.at(-1)).toMatchObject({ p_payment_source: 'MEMBER', p_payers: [{ member_id: maya, amount_paise: 900000, given_paise: 0 }] })
  await edit()
  await expect(paidWith(page).getByRole('radio', { name: 'Own pocket' })).toBeChecked()
  await page.getByLabel('Total Amount').fill('4000')
  await paidWith(page).getByText('Given money', { exact: true }).first().click()
  await page.getByRole('button', { name: 'Update Expense' }).click()
  await expect.poll(() => writes.at(-1)).toMatchObject({ p_payment_source: 'TRIP_WALLET', p_cash_member_id: maya, p_amount_paise: 400000, p_payers: null })
})

test('with several payers, each one with given money is asked', async ({ page }) => {
  const { writes } = await wallet(page, [handover('GIVE', 100000), handover('GIVE', 50000, aarav)])
  await page.goto(`/trips/${tripId}/expenses/new`)
  await page.getByLabel('Description').fill('Dinner')
  await page.getByLabel('Total Amount').fill('3000')
  await page.getByText('Member', { exact: true }).click()
  await page.getByText('Several people', { exact: true }).click()
  for (const name of ['Aarav', 'Maya', 'Neha']) await page.getByLabel(`Include ${name} in Who Paid`).click()
  await expect(paidWith(page)).toContainText('Maya paid ₹1,000 with')
  await expect(page.getByRole('group', { name: /^Paid with, / })).toHaveCount(2)
  await expect(page.getByRole('group', { name: /^Paid with, / }).first()).toContainText('Aarav paid ₹1,000 with')
  await expect(paidWith(page).getByText('₹0 of given money will be left.')).toBeVisible()
  await expect(page.getByLabel('Own pocket, Aarav')).toHaveValue('500')
  await expect(paidWith(page, 'Neha')).toHaveCount(0)
  await paidWith(page, 'Aarav').getByText('Own pocket', { exact: true }).first().click()
  await expectAccessible(page)
  await page.getByRole('button', { name: 'Save Expense' }).click()
  await expect.poll(() => writes.length).toBe(1)
  const payers = writes[0]!.p_payers as { member_id: string }[]
  expect(payers.find(payer => payer.member_id === maya)).toEqual({ member_id: maya, amount_paise: 100000, given_paise: 100000 })
  expect(payers.find(payer => payer.member_id === aarav)).toEqual({ member_id: aarav, amount_paise: 100000, given_paise: 0 })
})

/** Maya paid ₹1,050 too much and still has ₹7,250 of given money. */
async function buyer(page: Page, options: Parameters<typeof setup>[2] = {}) {
  const app = await overpaid(page, [handover('GIVE', 725000)], options)
  return { ...app, card: page.getByRole('main').getByRole('listitem').filter({ hasText: 'Maya' }) }
}

test('someone with given money and own money is settled in one step', async ({ page }) => {
  test.slow() // Three pages, each checked for accessibility in both themes.
  const { trip, requests, card } = await buyer(page)
  await page.goto(`/trips/${tripId}/members`)
  await expect(card).toContainText('Gives₹6,200')
  await expect(card).toContainText('₹7,250 given money left − ₹1,050 paid extra')
  // ₹2,750 in the wallet and ₹6,200 from Maya. Aarav gets ₹8,950 of it.
  await expect(page.getByRole('region', { name: 'Number board' })).toContainText('₹0 left for the event when everyone has settled')
  await expectAccessible(page)

  await card.getByRole('link').click()
  await expect(page.getByRole('region', { name: 'Balance' })).toContainText('To settle, Maya gives₹6,200₹7,250 given money left − ₹1,050 paid extra')
  await expect(page.getByRole('region', { name: 'Own money' })).toContainText('Paid extra₹1,050')
  await expectAccessible(page)
  await page.getByRole('button', { name: 'Settle' }).click()
  const settle = page.getByRole('dialog', { name: 'Settle with Maya' })
  await expect(settle).toContainText('Given money left₹7,250Own money paid extra−₹1,050Maya gives₹6,200')
  await expect(settle).toContainText('After this: ₹8,950 in the wallet. Counted with the amount per head.')
  await expectAccessible(page)
  await settle.getByRole('button', { name: 'Settle' }).click()
  await expect(settle).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Balance' })).toContainText('Settled₹0')
  await expect(page.getByRole('button', { name: 'Settle' })).toHaveCount(0)
  expect(requests.filter(request => /cash|funds/.test(request))).toEqual(['POST move_cash', 'POST remove_funds'])
  expect(trip.cash_handovers!.at(-1)).toMatchObject({ type: 'RETURN', member_id: maya, amount_paise: 725000, note: 'Settled' })
  expect(trip.fund_transactions.at(-1)).toMatchObject({ transaction_type: 'REMOVE', member_id: maya, amount_paise: 105000, note: 'Settled' })
})

test('Home says how much the event may still spend, and how much of the money can be spent now', async ({ page }) => {
  const { trip } = await buyer(page)
  const shop = { ...trip.trip_members[0]!, id: '30000000-0000-4000-8000-000000000099', name: 'ABC Traders', sponsor_label: 'Sponsor' }
  trip.trip_members.push(shop)
  trip.fund_transactions.push({ ...trip.fund_transactions[0]!, id: crypto.randomUUID(), member_id: shop.id, amount_paise: 100000 })
  const card = page.getByRole('region', { name: 'Spend limit' })

  // Only Maya has an amount.
  await page.goto(`/trips/${tripId}`)
  await expect(card).toContainText('₹50 over the limit')
  await expect(card).toContainText('3 people without an amount per head are not in the limit.')
  await expectAccessible(page)

  trip.per_head_paise = 250000
  await page.reload()
  await expect(card).toContainText('Spend limit₹11,000')
  await expect(card).toContainText('₹3,550 spent, ₹7,450 left')
  await expect(card).toContainText('Per head total, 4 people₹10,000Sponsors+₹1,000Spent now−₹3,550Left to spend₹7,450')
  await expect(card).toContainText('Actual money now, wallet and people₹11,000Paid extra by 2 people−₹8,550Can be spent now₹2,450')
  await expect(card).toContainText('₹5,000 is still to collect from 2 people.')
  // Said once on this page.
  await expect(page.getByText('when everyone has settled')).toHaveCount(0)
  await expectAccessible(page)

  trip.per_head_paise = null
  trip.trip_member_groups = []
  await page.reload()
  await expect(page.getByText('when everyone has settled')).toBeVisible()
  await expect(card).toHaveCount(0)
})

test('says which part was saved when Settle is refused half way', async ({ page }) => {
  const { card } = await buyer(page)
  await page.route('**/rpc/remove_funds', route => route.fulfill({ status: 400, json: { message: 'There is not enough money in the wallet', code: 'P0001' } }))
  await page.goto(`/trips/${tripId}/members`)
  await card.getByRole('button', { name: 'Settle for Maya' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Settle' }).click()
  await expect(page.getByText('Only a part was saved for Maya').first()).toBeVisible()
  // The given money is back, and the own money is still to give.
  await expect(card).toContainText('Gets back₹1,050')
})

test('money someone else received is one form and two entries', async ({ page }) => {
  const { trip, writes, requests } = await wallet(page)
  await page.goto(funds)
  await page.getByRole('button', { name: 'Add money' }).click()
  const form = page.getByRole('dialog', { name: 'Add money' })
  await form.getByLabel('Member').selectOption({ label: 'Neha' })
  await form.getByLabel('Amount (₹)').fill('2500')
  await expect(form.getByText('After this: ₹12,500 in the wallet.')).toBeVisible()
  await form.getByLabel('Who received it?').selectOption({ label: 'Maya' })
  await expect(form.getByText('After this: Maya has ₹2,500 to spend for the event. The wallet stays at ₹10,000.')).toBeVisible()
  await form.getByLabel('Note (optional)').fill('Cash')
  await expectAccessible(page)
  await form.getByRole('button', { name: 'Add money' }).click()
  await expect(form).toHaveCount(0)
  expect(requests.filter(request => /cash|funds/.test(request))).toEqual(['POST add_funds', 'POST move_cash'])
  expect(writes).toMatchObject([{ p_member_id: trip.trip_members[2]!.id, p_amount_paise: 250000, p_note: 'Cash' }, { p_type: 'GIVE', p_member_id: maya, p_amount_paise: 250000, p_note: 'From Neha: Cash' }])
  await expect(page.getByRole('region', { name: 'Wallet balance' })).toContainText('₹10,000')
  await expect(person(page)).toContainText('₹2,500left')
})

test('people see only the wallet buttons they may use', async ({ page }) => {
  // May add money, but not take any out: clearing Maya would also give own money back.
  await buyer(page, { access: ['wallet.add'] })
  await page.goto(`/trips/${tripId}/members/${maya}`)
  await expect(page.getByRole('button', { name: 'Add money' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Take back' })).toBeVisible()
  for (const name of ['Settle', 'Give back', 'Give money']) await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Add money' }).click()
  await expect(page.getByRole('dialog').getByLabel('Amount (₹)')).toBeVisible()
  await expect(page.getByLabel('Who received it?')).toHaveCount(0)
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
  const message = page.getByRole('region', { name: 'Message' })
  await expect(message).toContainText('Maya - ₹1,750 ✅')
  await expect(message).toContainText('By actual cost')
  // The other view, only for this message.
  await page.getByRole('dialog').getByText('Per head', { exact: true }).click()
  await expect(message).toContainText('Maya - ₹1,050 ✅')
  await expectAccessible(page)
  await page.keyboard.press('Escape')
  await expect(card).toContainText('Gets back₹1,750')

  // Remembered, also on the other pages.
  await page.goto(`/trips/${tripId}/members/${maya}`)
  await expect(page.getByRole('region', { name: 'Balance' })).toContainText('Gets back₹1,750')
  await page.goto(`/trips/${tripId}/members`)
  await page.getByText('Per head', { exact: true }).click()
  await card.getByRole('button', { name: 'Give back to Maya' }).click()
  await expect(page.getByRole('button', { name: 'Fill ₹1,050 to give back' })).toBeVisible()
  await page.getByRole('button', { name: 'Fill ₹1,750 by actual cost' }).click()
  await expect(page.getByLabel('Amount (₹)')).toHaveValue('1750')
})

test('the group message can say who still has event money, but only when it is switched on', async ({ page }) => {
  await wallet(page, [handover('GIVE', 700000)])
  await page.goto(`/trips/${tripId}/members`)
  const open = () => page.getByRole('button', { name: 'Copy message' }).press('Enter')
  await open()
  const dialog = page.getByRole('dialog')
  const message = dialog.getByRole('region', { name: 'Message' })
  await dialog.getByRole('button', { name: /^Everyone/ }).click()
  await expect(message).toContainText('Maya - settled ✅')
  await expect(dialog.getByText('Maya has ₹7,000 to return.')).toBeVisible()
  await dialog.getByRole('switch', { name: 'Show event money' }).click()
  await expect(message).toContainText('Maya - ₹7,000 to return 💼')
  await expect(message).toContainText('Total to return: ₹7,000')
  await expectAccessible(page)
  await dialog.getByRole('button', { name: 'Has event money 1' }).click()
  await dialog.getByRole('switch', { name: 'Show got and spent' }).click()
  await expect(message).toContainText('Got ₹7,000, spent ₹0, has ₹7,000')
  await page.keyboard.press('Escape')
  // The choice is kept.
  await page.reload()
  await open()
  await dialog.getByRole('button', { name: /^Everyone/ }).click()
  await expect(dialog.getByRole('switch', { name: 'Show event money' })).toBeChecked()
})

test('a purchase with given money counts as paid by that person, and stays like that after an edit', async ({ page }) => {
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
  await expect(page.getByText('₹4,600 of given money will be left.')).toBeVisible()
  await page.getByRole('button', { name: 'Update Expense' }).click()
  // The first change may be sent again, because the page was left before its answer came.
  await expect.poll(() => writes.at(-1)).toMatchObject({ p_is_paid: true, p_payment_source: 'TRIP_WALLET', p_cash_member_id: maya })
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
  await expect(person(page)).toContainText('₹7,000left')
  await person(page).click()
  await expect(people(page).getByText('Waiting to sync', { exact: true })).toBeVisible()
  await people(page).getByRole('link', { name: 'Add purchase' }).click()
  await page.getByLabel('Description').fill('Snacks')
  await page.getByLabel('Total Amount').fill('7500')
  await expect(page.getByLabel('Own pocket, Maya')).toHaveValue('500')
  await page.getByRole('button', { name: 'Save Expense' }).click()
  await expect(person(page)).toContainText('All used')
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
  expect(writes[1]).toMatchObject({ p_payment_source: 'MEMBER', p_payers: [{ member_id: maya, amount_paise: 750000, given_paise: 700000 }] })
  await expect(person(page)).toContainText('All used')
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
  await expect(page.getByRole('region', { name: 'Totals' })).toContainText('Collected₹10,000Spent₹2,400Left₹7,600')
  await page.getByText('People (4)').click()
  await expect(page.getByRole('region', { name: 'People' }).getByRole('listitem').filter({ hasText: 'Maya' })).toContainText('Owes₹600')
})
