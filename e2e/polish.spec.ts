import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { sampleTrip, tripId } from './fixtures'
import { messages, messagesReady, setup, syncButton } from './mock-app'

const phone = { width: 390, height: 844 }
const url = (path = '') => `/trips/${tripId}${path}`
const deletions = (requests: string[]) => requests.filter(request => request.startsWith('DELETE'))

async function audit(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
  expect(violations.map(({ id, nodes }) => [id, nodes.map(node => node.failureSummary)])).toEqual([])
}

async function deleteExpense(page: Page, title: string) {
  await page.getByRole('button', { name: `Details for ${title}` }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByRole('button', { name: `Details for ${title}` })).toHaveCount(0)
}

/** Words cut in two anywhere, and short labels and amounts that need a second line. Names people typed themselves may use two. */
const brokenText = (page: Page, typed: string[]) => page.evaluate(async typed => {
  await document.fonts.ready
  const lines = (node: Text, from: number, to: number) => {
    const range = document.createRange()
    range.setStart(node, from)
    range.setEnd(node, to)
    return new Set([...range.getClientRects()].filter(box => box.width > 1).map(box => Math.round(box.top / 6))).size
  }
  const broken: string[] = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    const text = node.data.trim()
    const parent = node.parentElement
    if (!text || !parent?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || parent.closest('.sr-only, option, style, script')) continue
    for (const { 0: word, index } of node.data.matchAll(/\S+/g)) if (word.length <= 16 && lines(node, index, index + word.length) > 1) broken.push(`word: ${word}`)
    if (text.length <= 24 && !typed.includes(text) && parent.closest('button, a, [role="tab"], [role="radiogroup"], .chip, .badge, .tabular-nums, dt, dd, h2, h3') && lines(node, 0, node.length) > 1) broken.push(`label: ${text}`)
  }
  return broken
}, typed)

for (const width of [320, 360, 390, 412, 430]) {
  test(`no word, button or amount breaks onto a second line: ${width}px`, async ({ page }) => {
    test.slow()
    const { trip } = await setup(page)
    // Larger amounts than in the sample, and longer names, need the most room.
    Object.assign(trip.expenses[0]!, { amount_paise: 14500000, expense_splits: trip.trip_members.map(({ id }) => ({ member_id: id, amount_paise: 3625000 })), expense_payers: trip.trip_members.slice(0, 2).map(({ id }) => ({ member_id: id, amount_paise: 7250000 })) })
    trip.trip_members[1]!.name = 'Mayalakshmi'
    trip.expense_categories[2]!.name = 'Accommodation'
    trip.per_head_paise = 725000
    const typed = [...trip.expenses.map(expense => expense.title), ...trip.trip_members.map(member => member.name), ...trip.expense_categories.map(category => category.name), trip.name, trip.note!]
    await page.setViewportSize({ width, height: 844 })
    for (const [path, ready] of [['', 'Who owes what'], ['/expenses', 'Thu, 24 Sep'], ['/members', 'Members'], [`/members/${trip.trip_members[1]!.id}`, 'Mayalakshmi'], ['/funds', 'History'], ['/activity', 'Activity Log'], ['/settings', 'Event settings'], ['/expenses/new', 'Split Between']] as const) {
      await page.goto(url(path))
      await expect(page.getByRole('main').getByRole('heading', { name: ready }).first()).toBeAttached()
      expect.soft(await brokenText(page, typed), path || '/home').toEqual([])
    }
    await page.getByLabel('Total Amount').fill('145000')
    await page.getByText('Custom', { exact: true }).click()
    expect.soft(await brokenText(page, typed), 'custom split').toEqual([])
    await page.getByRole('button', { name: 'Open navigation' }).click()
    await expect(page.getByRole('dialog', { name: 'Event navigation' })).toBeVisible()
    expect.soft(await brokenText(page, typed), 'menu').toEqual([])

    await page.goto(url('/expenses'))
    for (const title of ['Island boat trip', 'Beachside villa']) await page.getByRole('button', { name: `Details for ${title}` }).click()
    expect.soft(await brokenText(page, typed), 'open expenses').toEqual([])
    await page.getByRole('button', { name: 'Select', exact: true }).click()
    await page.getByRole('checkbox', { name: /Beachside villa/ }).check()
    expect.soft(await brokenText(page, typed), 'selecting').toEqual([])
    await page.getByRole('checkbox', { name: /Beachside villa/ }).uncheck()
    await page.getByRole('checkbox', { name: /Island boat trip/ }).check()
    expect.soft(await brokenText(page, typed), 'selecting an estimate').toEqual([])
    await page.getByRole('button', { name: 'Done' }).click()
    for (const [path, names] of [['/expenses', [/^Filters/, 'Export expenses', 'Manage Categories']], ['/funds', ['Add money', 'Withdraw', 'Give money']], ['/members', ['Manage member groups', 'Add member', 'Copy message']], ['/settings', ['Add admin']], ['', ['Share', 'UPI', /^Sync:/]]] as const) {
      await page.goto(url(path))
      const popup = page.getByRole('dialog').or(page.getByRole('menu'))
      for (const name of names) {
        await page.getByRole('button', { name, exact: true }).first().click()
        await expect(popup).toBeVisible()
        expect.soft(await brokenText(page, typed), String(name)).toEqual([])
        await page.keyboard.press('Escape')
        await expect(popup).toHaveCount(0)
      }
    }
  })
}

test('going offline does not move anything on the page', async ({ page, context }) => {
  await setup(page)
  await page.setViewportSize(phone)
  await page.goto(url('/funds'))
  const title = page.getByRole('heading', { name: 'Shared wallet' })
  await messagesReady(page)
  const before = await title.boundingBox()
  await context.setOffline(true)
  await expect(messages(page).getByText('You’re offline')).toBeVisible()
  await expect(syncButton(page)).toHaveAccessibleName('Sync: Offline')
  expect(await title.boundingBox()).toEqual(before)
  // It goes away by itself, and the button keeps saying it.
  await expect(messages(page).getByText('You’re offline')).toHaveCount(0)
  await expect(syncButton(page)).toContainText('Offline')
})

test('a message appears above an open pop-up, and touching it keeps the pop-up open', async ({ page, context }) => {
  await setup(page)
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto(url('/funds'))
  await page.getByRole('button', { name: 'Add money' }).click()
  await page.getByLabel('Amount (₹)').fill('750')
  await messagesReady(page)
  await context.setOffline(true)
  const message = messages(page).getByText('You can keep working.')
  await expect(message).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Notification: You’re offline. You can keep working.' })).toHaveCount(1)
  const box = (await page.locator('[data-sileo-toast]').boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(320)
  await message.click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByLabel('Amount (₹)')).toHaveValue('750')
  // The mouse is still on it, so it stays while this runs.
  await audit(page)
  await expect(message).toBeVisible()
})

test('a message that comes while messages are still loading is in the right place too', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 320, height: 640 })
  let load = () => {}
  const wait = new Promise<void>(resolve => { load = resolve })
  await page.route(/show-toast/, async route => { const response = await route.fetch(); await wait; await route.fulfill({ response }) })
  await page.goto(url('/funds'))
  await page.getByRole('button', { name: 'Add money' }).click()
  await page.getByLabel('Member').selectOption({ label: 'Maya' })
  await page.getByLabel('Amount (₹)').fill('750')
  await page.getByRole('dialog').getByRole('button', { name: 'Add money' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  load()
  await expect(messages(page).getByText('₹750 added to the wallet')).toBeVisible()
  const box = (await page.locator('[data-sileo-toast]').boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(320)
})

test('coming back online never reloads a page with something typed on it', async ({ page, context }) => {
  await setup(page)
  await page.setViewportSize(phone)
  // Even when the part that shows messages could never be loaded.
  await page.route(/show-toast|sileo/, route => route.abort())
  await page.goto(url('/expenses/new'))
  await page.getByLabel('Description').fill('Lunch')
  await context.setOffline(true)
  await expect(syncButton(page)).toHaveAccessibleName('Sync: Offline')
  await context.setOffline(false)
  await expect(syncButton(page)).toHaveAccessibleName('Sync: All saved')
  await page.waitForTimeout(1500)
  await expect(page.getByLabel('Description')).toHaveValue('Lunch')
})

test('changes that had to wait are announced when they are sent', async ({ page, context }) => {
  await setup(page)
  await page.setViewportSize(phone)
  await page.goto(url('/funds'))
  await expect(page.getByRole('heading', { name: 'Shared wallet' })).toBeVisible()
  await messagesReady(page)
  await context.setOffline(true)
  await expect(messages(page).getByText('You’re offline')).toBeVisible()
  await page.getByRole('button', { name: 'Add money' }).click()
  await page.getByLabel('Member').selectOption({ label: 'Maya' })
  await page.getByLabel('Amount (₹)').fill('750')
  await page.getByRole('dialog').getByRole('button', { name: 'Add money' }).click()
  await expect(messages(page).getByText('₹750 added to the wallet')).toBeVisible()
  // The new message took the place of the last one, which was shown for longer than this.
  await expect(page.locator('[data-sileo-toast]')).toHaveCount(1, { timeout: 2000 })
  await context.setOffline(false)
  await expect(messages(page).getByText('All saved')).toBeVisible()
  await expect(messages(page).getByText('All saved')).toHaveCount(0)
})

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
  test.describe(`deleting with movement: ${reducedMotion}`, () => {
    test.use({ contextOptions: { reducedMotion } })

    test('a deleted expense can be brought back, and then nothing was sent', async ({ page }) => {
      const { trip, requests } = await setup(page)
      await page.setViewportSize(phone)
      await page.goto(url('/expenses'))
      await deleteExpense(page, 'Sunset dinner')
      await expect(messages(page).getByText('Sunset dinner, ₹2,400')).toBeVisible()
      await messages(page).getByRole('button', { name: 'Undo' }).click()
      await expect(page.getByRole('button', { name: 'Details for Sunset dinner' })).toBeVisible()
      await expect(messages(page).getByText('Brought back')).toBeVisible()
      await expect(syncButton(page)).toHaveAccessibleName('Sync: All saved')
      // Longer than a deletion waits.
      await page.waitForTimeout(8000)
      expect(deletions(requests)).toEqual([])
      expect(trip.expenses).toHaveLength(4)
    })
  })
}

test('a message with a button is accessible, and stays while the mouse is on it', async ({ page }) => {
  await setup(page)
  await page.goto(url('/expenses'))
  await deleteExpense(page, 'Sunset dinner')
  await messages(page).getByText('Sunset dinner, ₹2,400').hover()
  // Longer than it is shown otherwise.
  await page.waitForTimeout(7000)
  await expect(messages(page).getByRole('button', { name: 'Undo' })).toBeVisible()
  await audit(page)
})

test('a deletion is sent once when nobody takes it back, and the next change sends it at once', async ({ page }) => {
  const { trip, requests } = await setup(page)
  await page.setViewportSize(phone)
  await page.goto(url('/expenses'))
  await deleteExpense(page, 'Sunset dinner')
  expect(deletions(requests)).toEqual([])
  await expect.poll(() => deletions(requests), { timeout: 15_000 }).toEqual(['DELETE expenses'])
  await expect(messages(page).getByRole('button', { name: 'Undo' })).toHaveCount(0)

  await deleteExpense(page, 'Airport transfers')
  await deleteExpense(page, 'Island boat trip')
  // The second one takes the place of the first Undo button.
  await expect.poll(() => deletions(requests).length, { timeout: 4000 }).toBe(2)
  await messages(page).getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByRole('button', { name: 'Details for Island boat trip' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Details for Airport transfers' })).toHaveCount(0)
  expect(trip.expenses.map(expense => expense.title)).toEqual(['Beachside villa', 'Island boat trip'])
})

test('without internet a deletion can be taken back too', async ({ page, context }) => {
  const { trip, requests } = await setup(page)
  await page.setViewportSize(phone)
  await page.goto(url('/expenses'))
  await expect(page.getByRole('button', { name: 'Details for Sunset dinner' })).toBeVisible()
  await messagesReady(page)
  await deleteExpense(page, 'Sunset dinner')
  await expect(messages(page).getByRole('button', { name: 'Undo' })).toBeVisible()
  // The message about the connection does not take the place of the button.
  await context.setOffline(true)
  await expect(syncButton(page)).toHaveAccessibleName('Sync: Offline, 1 change not sent')
  await expect(page.getByRole('status').filter({ hasText: 'You’re offline' })).toHaveCount(1)
  await expect(page.locator('[data-sileo-toast]')).toHaveCount(1)
  await messages(page).getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByRole('button', { name: 'Details for Sunset dinner' })).toBeVisible()
  await expect(syncButton(page)).toHaveAccessibleName('Sync: Offline')
  await context.setOffline(false)
  await expect(syncButton(page)).toHaveAccessibleName('Sync: All saved')
  expect(deletions(requests)).toEqual([])
  expect(trip.expenses).toHaveLength(4)
})

test('a deletion that is still waiting when the app closes is sent the next time', async ({ page }) => {
  const { requests } = await setup(page)
  await page.goto(url('/expenses'))
  await deleteExpense(page, 'Sunset dinner')
  await page.reload()
  await expect(page.getByRole('button', { name: 'Details for Airport transfers' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Details for Sunset dinner' })).toHaveCount(0)
  await expect.poll(() => deletions(requests), { timeout: 40_000 }).toEqual(['DELETE expenses'])
})

test('Settle on Home fills in who pays and how much', async ({ page }) => {
  const { trip, writes } = await setup(page)
  await page.setViewportSize(phone)
  await page.goto(url())
  // Only people who owe money have the button.
  await expect(page.getByRole('button', { name: /^Settle for/ })).toHaveCount(2)
  await page.getByRole('button', { name: 'Settle for Neha' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Amount (₹)')).toHaveValue('1900')
  await audit(page)
  await dialog.getByRole('button', { name: 'Add money' }).click()
  await expect(page.getByRole('button', { name: 'Settle for Neha' })).toHaveCount(0)
  await expect.poll(() => writes.length).toBe(1)
  expect(writes[0]).toMatchObject({ p_member_id: trip.trip_members[2]!.id, p_amount_paise: 190000 })
})

test('Settle and the quick buttons are only for people who may use them', async ({ page }) => {
  await setup(page, true, { access: ['expenses.add'] })
  await page.setViewportSize(phone)
  await page.goto(url())
  await expect(page.getByRole('heading', { name: 'Who owes what' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Settle|^Add money|^Withdraw/ })).toHaveCount(0)
})

test('an expense can be added again with the same details and today’s date', async ({ page }) => {
  const { trip, writes } = await setup(page, true, { receipt: true })
  await page.setViewportSize(phone)
  await page.goto(url('/expenses'))
  await page.getByRole('button', { name: 'Details for Beachside villa' }).click()
  await page.getByRole('link', { name: 'Add again' }).click()
  await expect(page.getByRole('heading', { name: 'Add Expense' })).toBeVisible()
  await expect(page.getByLabel('Total Amount')).toHaveValue('12000.00')
  await expect(page.getByLabel('Description')).toHaveValue('Beachside villa')
  await expect(page.getByLabel('Category').locator('option:checked')).toHaveText('Stay')
  await expect(page.getByLabel('Date')).toHaveValue(await page.evaluate(() => new Date().toLocaleDateString('en-CA')))
  await expect(page.getByText('Add photo')).toBeVisible()
  await page.getByRole('button', { name: 'Save Expense' }).click()
  await expect.poll(() => writes.length).toBe(1)
  const original = trip.expenses[0]!
  expect(writes[0]).toMatchObject({ p_title: 'Beachside villa', p_amount_paise: 1200000, p_payment_source: 'MEMBER', p_payers: original.expense_payers, p_splits: original.expense_splits, p_receipt_url: null })
  expect(writes[0]!.p_id).not.toBe(original.id)
})

test('the important part of a new expense fits on one phone screen', async ({ page }) => {
  await setup(page)
  await page.setViewportSize(phone)
  await page.goto(url('/expenses/new'))
  for (const field of [page.getByLabel('Total Amount'), page.getByLabel('Description'), page.getByLabel('Category'), page.getByLabel('Date'), page.getByText('Member', { exact: true })]) await expect(field).toBeInViewport({ ratio: 1 })
  const [category, date] = [await page.getByLabel('Category').boundingBox(), await page.getByLabel('Date').boundingBox()]
  expect(Math.abs(category!.y - date!.y)).toBeLessThan(3)
  // The note grows with what is typed.
  const note = page.getByRole('textbox', { name: 'Note' })
  const height = (await note.boundingBox())!.height
  await note.fill('One\nTwo\nThree\nFour\nFive\nSix')
  expect((await note.boundingBox())!.height).toBeGreaterThan(height + 20)
})

test('a custom split has one line per person, and an amount can go back to automatic', async ({ page }) => {
  const { trip, writes } = await setup(page)
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto(url('/expenses/new'))
  await page.getByLabel('Total Amount').fill('1000')
  await page.getByLabel('Description').fill('Lunch')
  await page.getByText('Custom', { exact: true }).click()
  const amount = (name: string) => page.getByRole('spinbutton', { name: `Amount for ${name} in Split Between` })
  for (const name of ['Aarav', 'Maya', 'Neha', 'Rohan']) {
    const line = (await page.getByRole('listitem').filter({ has: amount(name) }).boundingBox())!
    expect(line.height).toBeLessThanOrEqual(60)
  }
  await amount('Maya').fill('400')
  for (const name of ['Aarav', 'Neha', 'Rohan']) await expect(amount(name)).toHaveValue('200.00')
  await audit(page)
  await page.getByRole('button', { name: 'Automatic amount for Maya in Split Between' }).click()
  for (const name of ['Aarav', 'Maya', 'Neha', 'Rohan']) await expect(amount(name)).toHaveValue('250.00')
  // Emptying a field means the same.
  await amount('Neha').fill('700')
  await amount('Neha').fill('')
  await amount('Neha').blur()
  await expect(amount('Neha')).toHaveValue('250.00')
  await amount('Rohan').fill('100')
  await page.getByRole('button', { name: 'Save Expense' }).click()
  await expect.poll(() => writes.length).toBe(1)
  const shares = Object.fromEntries((writes[0]!.p_splits as { member_id: string; amount_paise: number }[]).map(share => [share.member_id, share.amount_paise]))
  expect(shares).toEqual(Object.fromEntries(trip.trip_members.map(({ id }, index) => [id, index === 3 ? 10000 : 30000])))
})

test('the menu shows the open event with its six pages, and the other events below', async ({ page }) => {
  const party = { ...structuredClone(sampleTrip), id: '20000000-0000-4000-8000-000000000002', name: 'New Year party' }
  await setup(page, true, { others: [party] })
  await page.setViewportSize(phone)
  await page.goto(url())
  await page.getByRole('button', { name: 'Open navigation' }).click()
  const menu = page.getByRole('dialog', { name: 'Event navigation' })
  await expect(menu.getByRole('region', { name: 'Open event' }).getByRole('listitem')).toHaveText(['Home', 'Expenses', 'Members', 'Funds', 'Activity', 'Settings'])
  await expect(menu.getByRole('region', { name: 'Other events' }).getByRole('listitem')).toHaveText(['New Year party'])
  // It floats, with room around it.
  const box = (await menu.boundingBox())!
  expect(box.x).toBeGreaterThan(0)
  expect(box.y).toBeGreaterThan(0)
  expect(box.x + box.width).toBeLessThan(phone.width)
  expect(box.y + box.height).toBeLessThan(phone.height)
  await menu.getByRole('link', { name: 'Funds' }).click()
  await expect(page.getByRole('heading', { name: 'Shared wallet' })).toBeVisible()
  await expect(menu).toHaveCount(0)
})
