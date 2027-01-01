import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { bought, everyone, party } from '../src/tests/closing-event'
import { ownerId, tripId } from './fixtures'
import { messagesReady, setup, syncButton } from './mock-app'
import type { CashHandover } from '../src/types/trip'

const closing = `/trips/${tripId}/closing`

/** The end of an event: 13 people with drinks, 3 without, and a sponsor. Nobody has settled yet. */
async function end(page: Page, access?: string[]) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { Object.assign(window, { copied: text }) } } })
  })
  await page.setViewportSize({ width: 360, height: 780 })
  const app = await setup(page, true, { access })
  const { owner_id, trip_admins } = app.trip
  Object.assign(app.trip, structuredClone(party), { id: tripId, owner_id: access ? owner_id : ownerId, trip_admins })
  for (const member of app.trip.trip_members) Object.assign(member, { created_at: '2026-12-01T10:00:00Z', trip_id: tripId })
  return app
}

const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const copied = (page: Page) => page.evaluate(() => ((window as unknown as { copied?: string }).copied || '').replace(/\u00a0/g, ' '))

async function expectAccessible(page: Page) {
  for (const mode of ['dark', 'light']) {
    await page.evaluate(theme => { document.documentElement.classList.toggle('dark', theme === 'dark'); document.documentElement.classList.toggle('light', theme === 'light') }, mode)
    await page.waitForTimeout(300)
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
    expect(violations.map(({ id, nodes }) => [mode, id, nodes.map(node => node.failureSummary)])).toEqual([])
    expect(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('main, [role="dialog"]')].every(element => element.scrollWidth <= element.clientWidth + 1)), `${mode} fits the screen`).toBe(true)
  }
}

test('the closing sheet says what it cost, who pays, who gets money back, and that it adds up', async ({ page }) => {
  await end(page)
  await page.goto(`/trips/${tripId}`)
  // ₹41,218 for 16 people: the ₹1,000 from the sponsor is taken off first.
  await expect(page.getByRole('region', { name: 'Wallet and costs' })).toContainText('Per person₹2,577')
  await page.getByRole('link', { name: /^Closing sheet/ }).click()
  await expect(page.getByRole('heading', { name: 'Closing sheet' })).toBeVisible()
  await expect(page.getByText('0 of 16 settled')).toBeVisible()
  const rows = region(page, 'Result').getByRole('row')
  await expect(rows).toHaveText(['WhatExactRounded', 'In the wallet now₹5,084.00₹5,084', 'To collect, 11 people+₹2,336.15+₹2,342', 'To give back, 5 people−₹7,420.15−₹7,417', 'Left at the end₹0.00₹9'])
  await expect(region(page, 'Result')).toContainText('Everything adds up. ₹9 is from rounding.')

  const costs = region(page, 'What it cost')
  await expect(costs).toContainText('₹42,218')
  await expect(costs).toContainText('Sponsors pay ₹1,000 of it.')
  await expect(costs.getByRole('button', { name: /^Drinks · 13 people/ })).toContainText('₹2,738.88 costs − ₹62.50 from sponsors₹2,676.38each')
  await costs.getByRole('button', { name: /^Sponsors/ }).click()
  await expect(costs).toContainText('ShopSponsor₹1,000')

  // No name shows before a line is opened.
  const collect = region(page, 'To collect')
  await expect(collect.getByRole('button')).toHaveText([/^Drinks, paid ₹2,500 · 7 people.*= ₹176\.39₹177each$/, /^Drinks, paid ₹2,000 · 1 person.*₹677$/, /^Dry, paid ₹2,000 · 3 people.*₹142each$/])
  await expect(collect).not.toContainText('Nila')
  await collect.getByRole('button', { name: /^Dry/ }).click()
  for (const name of ['Nila', 'Omar', 'Priya']) await expect(collect.getByRole('link', { name })).toBeVisible()

  const give = region(page, 'To give back')
  await expect(give).toContainText('The wallet has ₹5,084. Collect ₹2,333 first')
  await expect(give.getByRole('listitem')).toHaveText([/^Kiran₹7,050 paid − ₹2,676\.37 share₹4,373/, /^Anil.*₹2,225/, /^Latha.*₹323/, /^Bala.*₹273/, /^Mohan.*₹223/])
  await expect(region(page, 'How the costs grew').getByRole('row')).toHaveText(['DaySpentDrinksDry', '30 Dec₹25,951₹1,722₹1,188', '31 Dec₹8,817₹2,273₹1,739', '1 Jan₹7,450₹2,739₹2,204'])
  await expect(region(page, 'To check first')).toHaveCount(0)
  await expectAccessible(page)
})

test('collecting and giving back from the sheet use the amount by the actual cost', async ({ page }) => {
  const { trip, writes } = await end(page)
  // The board of this device counts per head, and this page does not follow it.
  await page.goto(closing)
  const collect = region(page, 'To collect')
  await collect.getByRole('button', { name: /^Drinks, paid ₹2,000/ }).click()
  await collect.getByRole('button', { name: 'Collect from Jaya' }).click()
  await expect(page.getByLabel('Amount (₹)')).toHaveValue('677')
  await page.getByRole('dialog').getByRole('button', { name: 'Add money' }).click()
  await expect(page.getByText('1 of 16 settled')).toBeVisible()
  await expect.poll(() => writes.at(-1)).toMatchObject({ p_member_id: 'Jaya', p_amount_paise: 67700 })
  await region(page, 'To give back').getByRole('button', { name: 'Give back to Mohan' }).click()
  await expect(page.getByLabel('Amount (₹)')).toHaveValue('223')
  await page.getByRole('dialog').getByRole('button', { name: 'Give back', exact: true }).last().click()
  await expect(page.getByText('2 of 16 settled')).toBeVisible()
  await expect.poll(() => trip.fund_transactions.at(-1)).toMatchObject({ member_id: 'Mohan', transaction_type: 'REMOVE', amount_paise: 22300 })
  await page.getByRole('button', { name: /^Settled · 2 people/ }).click()
  await expect(page.getByText('₹2,677 paid, ₹2,676.38 share')).toBeVisible()
})

test('event money that someone still has is settled in one step', async ({ page }) => {
  const { trip, writes } = await end(page)
  trip.cash_handovers = [{ id: 'h', trip_id: tripId, member_id: 'Chand', type: 'GIVE', amount_paise: 80000, note: '', occurred_at: '2026-12-31T10:00:00Z', created_at: '2026-12-31T10:00:00Z' } as unknown as CashHandover]
  await page.goto(closing)
  const hold = region(page, 'Event money to return')
  await expect(hold).toContainText('ChandGot ₹800, spent ₹0₹800')
  await expect(region(page, 'Result')).toContainText('Event money to return, 1 person+₹800.00+₹800')
  await hold.getByRole('button', { name: 'Settle with Chand' }).click()
  await expect(page.getByRole('dialog')).toContainText('Chand gives₹977')
  await page.getByRole('dialog').getByRole('button', { name: 'Settle' }).click()
  await expect(hold).toHaveCount(0)
  await expect.poll(() => writes.map(write => [write.p_type ?? 'FUND', write.p_amount_paise])).toEqual([['RETURN', 80000], ['FUND', 17700]])
})

test('the message names nobody until names are turned on, and the PDF has them', async ({ page }) => {
  await end(page)
  await page.goto(closing)
  await page.getByRole('button', { name: 'Copy closing message' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('switch', { name: 'Show names' })).not.toBeChecked()
  await expectAccessible(page)
  await dialog.getByRole('button', { name: 'Copy', exact: true }).click()
  await expect.poll(() => copied(page)).toContain('Drinks, paid ₹2,500: ₹177 each (7 people)')
  const plain = await copied(page)
  for (const name of [...everyone, 'Shop']) expect(plain).not.toContain(name)
  expect(plain).toContain('*Total to give back: ₹7,417*')

  await page.getByRole('button', { name: 'Copy closing message' }).click()
  await dialog.getByRole('switch', { name: 'Show names' }).click()
  await dialog.getByRole('button', { name: 'Copy', exact: true }).click()
  await expect.poll(() => copied(page)).toContain('1. Kiran - ₹4,373')

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download closing sheet as PDF' }).click()
  expect((await download).suggestedFilename()).toMatch(/^party-closing.*\.pdf$/i)
})

test('a closed event locks the expenses, keeps the payments, and can be opened again', async ({ page }) => {
  test.slow() // Many pages.
  const { trip, writes } = await end(page)
  await page.goto(closing)
  await page.getByRole('button', { name: 'Close event' }).click()
  await expect(page.getByRole('dialog')).toContainText('16 people are not settled yet')
  await page.getByRole('dialog').getByRole('button', { name: 'Close event' }).click()
  await expect(page.getByText(/^Closed on/).first()).toBeVisible()
  await expect.poll(() => writes.at(-1)).toEqual({ closed_at: expect.stringMatching(/^\d{4}-/) })
  await expect(page.getByRole('button', { name: /^More for/ })).toHaveCount(0)
  await expect(region(page, 'To give back').getByRole('button', { name: 'Give back to Mohan' })).toBeVisible()
  await expectAccessible(page)

  await page.goto(`/trips/${tripId}/expenses`)
  await expect(page.getByRole('link', { name: /^Closed on/ })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Add expense' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Details for Cake' }).click()
  await expect(page.getByRole('link', { name: /^Edit/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Delete/ })).toHaveCount(0)
  for (const path of ['new', 'Cake/edit']) {
    await page.goto(`/trips/${tripId}/expenses/${path}`)
    await expect(page.getByRole('heading', { name: 'This event is closed' })).toBeVisible()
  }
  // Every page counts by the actual cost now, so none of them says something else than the sheet.
  await page.goto(`/trips/${tripId}/members`)
  await expect(page.getByText('Per head', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Add money from Shop' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /To collect/ })).toContainText('₹2,342')
  await page.goto(`/trips/${tripId}/members/Chand`)
  await expect(page.getByRole('button', { name: 'Add money' })).toBeVisible()
  await page.getByRole('button', { name: 'Member actions' }).click()
  await expect(page.getByRole('menuitem')).toHaveText(['Edit Details', 'Delete Member'])
  await page.keyboard.press('Escape')
  await page.goto(`/trips/${tripId}/members/Shop`)
  await expect(page.getByRole('heading', { name: 'Shop' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Add money|Give back/ })).toHaveCount(0)

  await page.goto(closing)
  await page.getByRole('button', { name: 'Open again' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Open again' }).click()
  await expect(page.getByRole('button', { name: 'Close event' })).toBeVisible()
  await expect.poll(() => trip.closed_at).toBeNull()
})

test('an expense that waited on a phone is refused when the event was closed in between', async ({ page, context }) => {
  const { trip, requests } = await end(page)
  await page.goto(`/trips/${tripId}/expenses`)
  await messagesReady(page)
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Details for Cake' }).click()
  await page.getByRole('button', { name: /^Delete/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: /^Delete/ }).click()
  await expect(page.getByRole('button', { name: 'Details for Cake' })).toHaveCount(0)
  trip.closed_at = '2027-01-01T18:00:00Z'
  await page.waitForTimeout(7500)
  await context.setOffline(false)
  await expect.poll(() => requests.filter(request => request.startsWith('refused')).length).toBeGreaterThan(0)
  await expect(syncButton(page)).toHaveAccessibleName(/^Sync: Check/)
  await syncButton(page).click()
  await expect(page.getByText(/This event is closed\. Open it again/).first()).toBeVisible()
  expect(trip.expenses.map(({ id }) => id)).toContain('Cake')
})

test('what is still wrong shows at the top, with a way to it', async ({ page }) => {
  const { trip } = await end(page)
  trip.expenses.push({ ...bought('Firewood', 500, '2027-01-01', everyone), is_paid: false }, { ...bought('Ice', 90, '2027-01-01', everyone), expense_splits: [] })
  await page.goto(closing)
  const checks = region(page, 'To check first')
  await expect(checks).toContainText('1 estimated expense, ₹500, is not counted.')
  await expect(checks).toContainText('₹90 of the expenses is in the share of nobody')
  await expect(region(page, 'Result')).toContainText('This does not add up. ₹90 was spent that nobody has to pay for.')
  await expectAccessible(page)
  await checks.getByRole('link', { name: 'See them' }).click()
  await expect(page.getByRole('button', { name: 'Details for Firewood' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Details for Cake' })).toHaveCount(0)
})

test('a co-admin who may only look sees the sheet without buttons', async ({ page }) => {
  await end(page, [])
  await page.goto(closing)
  await expect(region(page, 'Result')).toContainText('Everything adds up.')
  await region(page, 'To collect').getByRole('button', { name: /^Dry/ }).click()
  await expect(page.getByText('Nila')).toBeVisible()
  await expect(page.getByRole('button', { name: /^(Collect|Give back|Settle|More for|Close event)/ })).toHaveCount(0)
})

test('a server without the update has no close button, and the sheet still works', async ({ page }) => {
  const { trip } = await end(page)
  delete trip.closed_at
  delete trip.share_show_split
  delete trip.share_show_people
  delete trip.share_show_per_head
  await page.goto(closing)
  await expect(region(page, 'Result')).toContainText('Everything adds up.')
  await expect(page.getByRole('button', { name: 'Close event' })).toHaveCount(0)
  await page.goto(`/trips/${tripId}`)
  await page.getByRole('button', { name: 'Share', exact: true }).click()
  await expect(page.getByRole('switch', { name: 'Shared link' })).toBeVisible()
  await expect(page.getByRole('switch', { name: 'Split of every expense' })).toHaveCount(0)
})
