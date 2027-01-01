import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { sampleTrip, tripId } from './fixtures'
import { setup, syncButton } from './mock-app'

const sponsorId = '30000000-0000-4000-8000-000000000009'
const [aarav, maya] = sampleTrip.trip_members.map(member => member.id) as [string, string]
const members = `/trips/${tripId}/members`

/** An event with four people and no money yet. With `gave`, ABC Traders is its sponsor. */
async function party(page: Page, gave?: number) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { Object.assign(window, { copied: text }) } } })
  })
  await page.setViewportSize({ width: 360, height: 780 })
  const app = await setup(page)
  const { trip } = app
  trip.expenses = []
  trip.fund_transactions = []
  if (gave !== undefined) {
    trip.trip_members.push({ ...sampleTrip.trip_members[0]!, id: sponsorId, name: 'ABC Traders', note: null, sponsor_label: 'Sponsor' })
    if (gave) trip.fund_transactions.push({ ...sampleTrip.fund_transactions[0]!, id: crypto.randomUUID(), member_id: sponsorId, transaction_type: 'ADD', amount_paise: gave, note: 'Banner' })
  }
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

const copied = (page: Page) => page.evaluate(() => ((window as unknown as { copied?: string }).copied || '').replace(/\u00a0/g, ' '))
const sponsors = (page: Page) => page.getByRole('region', { name: /^Sponsors/ })
const shares = (write: Record<string, unknown>) => Object.fromEntries((write.p_splits as { member_id: string; amount_paise: number }[]).map(share => [share.member_id, share.amount_paise]))

test('a sponsor is added, gives money twice, and it is in the event wallet', async ({ page }) => {
  test.slow() // Many pages, each checked for accessibility in both themes.
  const { trip, writes } = await party(page)
  await page.goto(members)
  await page.getByRole('button', { name: 'Add member' }).click()
  const add = page.getByRole('dialog')
  await add.getByText('Sponsor', { exact: true }).click()
  await add.getByLabel('Name', { exact: true }).fill('ABC Traders')
  await expect(add.getByLabel('Shown as')).toHaveValue('Sponsor')
  await expect(add.getByLabel('Group (Optional)')).toHaveCount(0)
  await expectAccessible(page)
  await add.getByRole('button', { name: 'Add ABC Traders' }).click()
  await expect(sponsors(page)).toContainText('ABC Traders')
  await expect(page.getByText('4 people · 1 sponsor')).toBeVisible()
  await expect.poll(() => writes.at(-1)).toMatchObject({ name: 'ABC Traders', sponsor_label: 'Sponsor' })
  const id = trip.trip_members.at(-1)!.id

  for (const [amount, note] of [['10000', 'Banner'], ['2000', 'Stage']] as const) {
    await sponsors(page).getByRole('button', { name: 'Add money from ABC Traders' }).click()
    await page.getByLabel('Amount (₹)').fill(amount)
    await page.getByLabel('Note (optional)').fill(note)
    await page.getByRole('dialog').getByRole('button', { name: 'Add money' }).click()
    await expect.poll(() => writes.at(-1)).toMatchObject({ p_member_id: id, p_amount_paise: Number(amount) * 100, p_note: note })
  }
  await expect(sponsors(page)).toContainText('Gave ₹12,000')
  // It is in the wallet, but it is not money to give back.
  const board = page.getByRole('region', { name: 'Number board' })
  await expect(board.getByRole('link', { name: /^In the wallet/ })).toContainText('₹12,000')
  await expect(board.getByRole('button', { name: /^To give back/ })).toContainText('nobody')
  await expectAccessible(page)

  // Their page says when each amount came in and what it was for.
  await sponsors(page).getByRole('link', { name: 'ABC Traders' }).click()
  await expect(page.getByRole('region', { name: 'Balance' })).toContainText('Gave to the event wallet₹12,000')
  const own = page.getByRole('region', { name: 'Own money' })
  await expect(own.getByRole('list', { name: 'Own money of ABC Traders' }).getByRole('listitem')).toHaveText([/Banner.*\+₹10,000/, /Stage.*\+₹2,000/])
  await expect(own).toContainText('Gave₹12,000')
  await expect(page.getByRole('link', { name: 'Paid an expense' })).toHaveCount(0)
  await expectAccessible(page)
})

test('a sponsor is in no expense, and the wallet they filled pays for it', async ({ page }) => {
  const { writes } = await party(page, 1000000)
  await page.goto(`/trips/${tripId}/expenses/new`)
  await page.getByLabel('Description').fill('Dinner')
  await page.getByLabel('Total Amount').fill('4000')
  await expect(page.getByText('₹6,000 will be left in the wallet.')).toBeVisible()
  await expect(page.getByLabel('Include Maya in Split Between')).toBeChecked()
  await page.getByText('Member', { exact: true }).click()
  await expect(page.getByLabel('Who paid?')).toContainText('Maya')
  await expect(page.getByText('ABC Traders')).toHaveCount(0)
  await page.getByText('Wallet', { exact: true }).click()
  await page.getByRole('button', { name: 'Save Expense' }).click()
  await expect.poll(() => writes.at(-1)).toMatchObject({ p_title: 'Dinner', p_payment_source: 'TRIP_WALLET', p_split_method: 'EQUAL' })
  expect(shares(writes.at(-1)!)).toEqual(Object.fromEntries(sampleTrip.trip_members.map(member => [member.id, 100000])))
  // The app goes back to the event first. Another page opened meanwhile would be stopped by that.
  await expect(page.getByRole('region', { name: 'Wallet and costs' })).toBeVisible()
  await page.goto(members)
  await expect(sponsors(page)).toContainText('Gave ₹10,000')
  // All of it came from the sponsor, so nobody has to pay for the dinner.
  await expect(page.getByRole('region', { name: 'Number board' }).getByRole('button', { name: /^To collect/ })).toContainText('₹0')

  // Someone who shares an expense cannot become a sponsor, because nobody would pay their share.
  await page.goto(`${members}/${maya}`)
  await page.getByRole('button', { name: 'Member actions' }).click()
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  await expect(page.getByRole('switch', { name: 'Sponsor' })).toBeDisabled()
  await expect(page.getByText('Only for someone who is in no expense. Maya is in 1 expense: take them out of it first.')).toBeVisible()
  await expectAccessible(page)
})

test('the message names sponsors with their notes, and can leave them out', async ({ page }) => {
  const { trip } = await party(page, 1000000)
  trip.fund_transactions.push({ ...sampleTrip.fund_transactions[0]!, id: crypto.randomUUID(), member_id: aarav, transaction_type: 'ADD', amount_paise: 50000, note: null })
  await page.goto(members)
  const copy = async (...before: string[]) => {
    await page.getByRole('button', { name: 'Copy message' }).press('Enter')
    const dialog = page.getByRole('dialog')
    await dialog.getByText('Payments', { exact: true }).click()
    await dialog.getByRole('button', { name: /^Everyone/ }).click()
    for (const name of before) await dialog.getByRole('switch', { name }).click()
    if (before.length === 1) await expectAccessible(page)
    await dialog.getByRole('button', { name: 'Copy', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    return copied(page)
  }
  const plain = await copy()
  expect(plain).toContain('🤝 ABC Traders (Sponsor) - ₹10,000✅')
  expect(plain).not.toContain('Banner')
  expect(await copy('Show every payment')).toMatch(/🤝 ABC Traders \(Sponsor\) - ₹10,000✅\n {4}• .*₹10,000.*Banner/)
  const hidden = await copy('Show sponsors')
  expect(hidden).not.toMatch(/ABC|Sponsor/)
  expect(hidden).toContain('Aarav')
  // The choice is kept.
  await page.reload()
  await page.getByRole('button', { name: 'Copy message' }).press('Enter')
  await expect(page.getByRole('switch', { name: 'Show sponsors' })).not.toBeChecked()
})

test('a sponsor can be renamed, called something else, and made a normal member again', async ({ page }) => {
  const { trip, writes } = await party(page, 1000000)
  await page.goto(`${members}/${sponsorId}`)
  const edit = async () => {
    await page.getByRole('button', { name: 'Member actions' }).click()
    await page.getByRole('menuitem', { name: 'Edit' }).click()
    return page.getByRole('dialog')
  }
  let dialog = await edit()
  await dialog.getByLabel('Name').fill('ABC Foods')
  await dialog.getByLabel('Shown as').fill('Food partner')
  await expectAccessible(page)
  await dialog.getByRole('button', { name: /^Save/ }).click()
  await expect(page.getByRole('heading', { name: 'ABC Foods' })).toBeVisible()
  await expect(page.getByText('Food partner')).toBeVisible()
  await expect.poll(() => writes.at(-1)).toMatchObject({ name: 'ABC Foods', sponsor_label: 'Food partner' })
  dialog = await edit()
  await dialog.getByRole('switch', { name: 'Sponsor' }).click()
  await dialog.getByRole('button', { name: /^Save/ }).click()
  await expect.poll(() => writes.at(-1)).toMatchObject({ sponsor_label: null })
  await page.goto(members)
  await expect(sponsors(page)).toHaveCount(0)
  await expect(page.getByRole('main').getByRole('listitem').filter({ hasText: 'ABC Foods' })).toContainText('Gets back₹10,000')
  expect(trip.trip_members).toHaveLength(5)
})

test('a sponsor and their money can be added without internet, and are sent in order', async ({ page, context }) => {
  const { writes, requests } = await party(page)
  await page.goto(members)
  await expect(page.getByRole('button', { name: 'Add member' })).toBeVisible()
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Add member' }).click()
  await page.getByRole('dialog').getByText('Sponsor', { exact: true }).click()
  await page.getByLabel('Name', { exact: true }).fill('ABC Traders')
  await page.getByLabel('Shown as').fill('Food partner')
  await page.getByRole('button', { name: 'Add ABC Traders' }).click()
  await expect(sponsors(page)).toContainText('Food partner')
  await sponsors(page).getByRole('button', { name: 'Add money from ABC Traders' }).click()
  await page.getByLabel('Amount (₹)').fill('10000')
  await page.getByRole('dialog').getByRole('button', { name: 'Add money' }).click()
  await expect(sponsors(page)).toContainText('Gave ₹10,000')
  await expect(syncButton(page)).toHaveAccessibleName('Sync: Offline, 2 changes not sent')
  await syncButton(page).click()
  await expect(page.getByText('Add sponsor ABC Traders')).toBeVisible()
  await page.keyboard.press('Escape')
  expect(writes).toEqual([])

  await context.setOffline(false)
  await expect.poll(() => writes.length).toBe(2)
  expect(requests.filter(request => !request.includes(' get_'))).toEqual(['POST trip_members', 'POST add_funds'])
  expect(writes[0]).toMatchObject({ name: 'ABC Traders', sponsor_label: 'Food partner' })
  expect(writes[1]).toMatchObject({ p_member_id: writes[0]!.id, p_amount_paise: 1000000 })
  await expect(sponsors(page)).toContainText('Gave ₹10,000')
})

test('the shared page names sponsors and does not count them as people', async ({ page }) => {
  const { trip } = await party(page, 1000000)
  trip.expenses = [{ ...sampleTrip.expenses[1]!, title: 'Dinner', amount_paise: 200000, payment_source: 'TRIP_WALLET', paid_by_member_id: null, expense_payers: [],
    expense_splits: sampleTrip.trip_members.map(member => ({ member_id: member.id, amount_paise: 50000 })) }]
  trip.fund_transactions[0]!.amount_paise = 40000
  await page.goto('/shared/goa/sample-share-token')
  await expect(page.getByText('Dinner').first()).toBeVisible()
  await page.getByText('People (4)').click()
  // ₹500 each, and the ₹400 from the sponsor pays ₹100 of it.
  await expect(page.getByRole('region', { name: 'People' }).getByRole('listitem').filter({ hasText: 'Maya' })).toContainText('Owes₹400')
  const list = page.getByRole('listitem').filter({ hasText: 'ABC Traders' })
  await expect(list).toContainText('Sponsor')
  await expect(list).toContainText('₹400')
  await expectAccessible(page)
})
