import AxeBuilder from '@axe-core/playwright'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { sampleTrip, tripId } from './fixtures'
import { messages, setup, syncButton } from './mock-app'

/** The installed app keeps every page on the phone. The test server does not, so open each one once while online, without a reload. */
async function openEveryPage(page: Page) {
  await page.goto(`/trips/${tripId}/expenses/new`)
  for (const [link, heading] of [['', 'Add Expense'], ['Members', 'Members'], ['Expenses', 'Expenses'], ['Home', sampleTrip.name], ['All events', 'My events'], ['New event', 'New event']] as const) {
    if (link) await menu(page, link)
    await expect(page.getByRole('heading', { name: heading, exact: true, level: 1 })).toBeAttached({ timeout: 20000 })
  }
}

async function menu(page: Page, name: string) {
  await page.getByRole('button', { name: 'Open navigation' }).click()
  await page.getByRole('dialog', { name: 'Event navigation' }).getByRole('link', { name, exact: true }).click()
}

async function makeEvent(page: Page, context: BrowserContext, name = 'Beach picnic') {
  await page.setViewportSize({ width: 360, height: 780 })
  await openEveryPage(page)
  await context.setOffline(true)
  await page.getByLabel('Name', { exact: true }).fill(name)
  await page.getByRole('button', { name: 'Create event' }).click()
  await expect(page.getByRole('heading', { name })).toBeAttached()
}

async function addPeople(page: Page, ...names: string[]) {
  await page.getByRole('navigation', { name: 'Event pages' }).getByRole('link', { name: 'Members' }).click()
  for (const name of names) {
    await page.getByRole('button', { name: 'Add member' }).click()
    await page.getByLabel('Name', { exact: true }).fill(name)
    await page.getByRole('button', { name: `Add ${name}` }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
}

const saves = (requests: string[]) => requests.filter(request => !request.includes(' get_'))
const refusal = (page: Page) => messages(page).getByText('1 change needs you')

async function audit(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
  expect(violations.map(({ id, nodes }) => [id, nodes.map(node => node.failureSummary)])).toEqual([])
}

test('an event made without internet is used at once, and everything is sent once and in order', async ({ page, context }) => {
  test.slow()
  const { created, requests, writes } = await setup(page)
  await makeEvent(page, context)
  await expect(page.getByText('Not sent yet')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Go to Members' })).toBeVisible()
  // There is nobody to split an expense between yet.
  await expect(page.getByRole('link', { name: 'Add expense' })).toHaveCount(0)
  await audit(page)

  await addPeople(page, 'Asha', 'Ben')
  await page.getByRole('link', { name: 'Add expense' }).click()
  await page.getByLabel('Total Amount').fill('900')
  await page.getByLabel('Description').fill('Snacks')
  await page.getByText('Member', { exact: true }).click()
  await page.getByLabel('Who paid?').selectOption({ label: 'Asha' })
  await page.getByRole('button', { name: 'Save Expense' }).click()
  await expect(page.getByRole('main').getByRole('listitem').filter({ hasText: 'Asha' })).toContainText('₹450')
  await expect(syncButton(page)).toHaveAccessibleName('Sync: Offline, 4 changes not sent')
  expect(saves(requests)).toEqual([])

  await menu(page, 'All events')
  const card = page.getByRole('main').getByRole('link', { name: /Beach picnic/ })
  await expect(card).toContainText('2 people')
  await expect(card).toContainText('₹900')
  await expect(card).toContainText('Not sent yet')
  await audit(page)
  await card.click()

  await context.setOffline(false)
  await expect.poll(() => saves(requests)).toEqual(['POST trips', 'POST trip_members', 'POST trip_members', 'POST create_expense'])
  await expect(page.getByText('Not sent yet')).toHaveCount(0)
  await expect(syncButton(page)).toHaveAccessibleName('Sync: All saved')
  await expect(page.getByRole('heading', { name: 'Beach picnic' })).toBeAttached()
  expect(created).toHaveLength(1)
  expect(created[0]).toMatchObject({ id: writes[0]!.id, name: 'Beach picnic', trip_members: [{ name: 'Asha' }, { name: 'Ben' }], expenses: [{ title: 'Snacks', amount_paise: 90000 }] })
  expect(page.url()).toContain(created[0]!.id)
})

test('when the event is refused, nothing inside it is sent until the person decides', async ({ page, context }) => {
  test.slow()
  const { created, requests } = await setup(page)
  let refused = true
  await page.route('**/rest/v1/trips*', route => refused && route.request().method() === 'POST' ? route.fulfill({ status: 400, json: { code: 'P0001', message: 'Event limit reached' } }) : route.fallback())
  await makeEvent(page, context)
  await addPeople(page, 'Asha')
  await context.setOffline(false)
  await expect(refusal(page)).toBeVisible()
  await expect(page.getByRole('link', { name: /Asha/ })).toBeVisible()
  expect(saves(requests)).toEqual([])

  await messages(page).getByRole('button', { name: 'Review' }).click()
  await expect(page.getByRole('alert')).toHaveText('Event limit reached')
  await audit(page)
  await page.getByRole('button', { name: 'Discard mine: Create event Beach picnic' }).click()
  const warning = page.getByRole('dialog', { name: 'Discard this event?' })
  await expect(warning).toContainText('The 1 change inside it is deleted too.')
  await warning.getByRole('button', { name: 'Cancel' }).click()
  refused = false
  await page.getByRole('button', { name: 'Try again: Create event Beach picnic' }).click()
  await expect.poll(() => saves(requests)).toEqual(['POST trips', 'POST trip_members'])
  expect(created[0]!.trip_members.map(member => member.name)).toEqual(['Asha'])
  await expect(refusal(page)).toHaveCount(0)
})

test('discarding a refused event removes it and everything in it, and leaves the other events', async ({ page, context }) => {
  test.slow()
  const { created, requests } = await setup(page)
  await page.route('**/rest/v1/trips*', route => route.request().method() === 'POST' ? route.fulfill({ status: 400, json: { code: 'P0001', message: 'Event limit reached' } }) : route.fallback())
  await makeEvent(page, context)
  await addPeople(page, 'Asha')
  await context.setOffline(false)
  await messages(page).getByRole('button', { name: 'Review' }).click()
  await page.getByRole('button', { name: 'Discard mine: Create event Beach picnic' }).click()
  await page.getByRole('dialog', { name: 'Discard this event?' }).getByRole('button', { name: 'Discard event' }).click()
  await expect(page.getByRole('heading', { name: 'My events' })).toBeVisible()
  await expect(page.getByRole('main').getByRole('link', { name: new RegExp(sampleTrip.name) })).toBeVisible()
  await expect(page.getByText('Beach picnic')).toHaveCount(0)
  await expect(refusal(page)).toHaveCount(0)
  expect(saves(requests)).toEqual([])
  expect(created).toEqual([])
})

test('an event that is not sent yet can be deleted without internet, but not shared', async ({ page, context }) => {
  test.slow()
  const { created, requests } = await setup(page)
  await makeEvent(page, context)
  await page.getByRole('button', { name: 'Share', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('You can share it once it is sent.')
  await expect(page.getByRole('switch', { name: 'Shared link' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await page.getByRole('navigation', { name: 'Event pages' }).getByRole('link', { name: 'Home' }).click()
  await page.getByRole('button', { name: 'Event actions' }).click()
  await page.getByRole('menuitem', { name: 'Delete event' }).click()
  await page.getByRole('dialog').getByPlaceholder('DELETE').fill('DELETE')
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click()
  await expect(page.getByRole('heading', { name: 'My events' })).toBeVisible()
  await expect(page.getByText('Beach picnic')).toHaveCount(0)
  await context.setOffline(false)
  await expect(page.getByRole('button', { name: 'Sync: All saved' })).toBeVisible()
  expect(saves(requests)).toEqual([])
  expect(created).toEqual([])
})

test('an event that cannot be sent is still there after closing the app', async ({ page }) => {
  const { created } = await setup(page)
  let blocked = true
  await page.route('**/rest/v1/trips*', route => blocked && route.request().method() === 'POST' ? route.abort() : route.fallback())
  await page.goto('/trips/new')
  await page.getByLabel('Name', { exact: true }).fill('Beach picnic')
  await page.getByRole('button', { name: 'Create event' }).click()
  await expect(page.getByRole('heading', { name: 'Beach picnic' })).toBeVisible({ timeout: 20000 })
  await expect(syncButton(page)).toHaveAccessibleName('Sync: Waiting, 1 change not sent')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Beach picnic' })).toBeVisible()
  await page.getByRole('button', { name: /^Sync:/ }).first().click()
  await expect(page.getByRole('button', { name: 'Send now' })).toBeVisible()
  // Only now, because the app also tries again by itself.
  blocked = false
  await page.getByRole('button', { name: 'Send now' }).click()
  await expect.poll(() => created.length).toBe(1)
  await expect(page.getByRole('dialog', { name: 'Everything is saved' })).toBeVisible()
})
