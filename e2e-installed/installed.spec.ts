import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { tripId } from '../e2e/fixtures'
import { startServer } from './server'

const PORT = Number(process.env.INSTALLED_PORT || 4199)
const ORIGIN = `http://127.0.0.1:${PORT}`
const LOGIN = 'sb-127-auth-token'
const FOLDER = process.env.INSTALLED_FOLDER || 'tmp/installed'
/** The version people have now, to try an update from it. */
const OLD_FOLDER = process.env.INSTALLED_OLD_FOLDER

let server: Awaited<ReturnType<typeof startServer>>
test.beforeEach(async () => { server = await startServer(PORT, FOLDER) })
test.afterEach(async () => { await server.close() })

const syncButton = (page: Page) => page.getByRole('button', { name: /^Sync:/ }).first()
const added = () => server.state.changes.filter(change => change.path === 'create_expense')

/** Signs in, opens the event once and waits until the app is saved on the device. */
async function install(context: BrowserContext, expiresIn = 3600) {
  const page = await context.newPage()
  await page.goto('/icons/logo.svg')
  await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), [LOGIN, JSON.stringify(server.login(expiresIn, 0))])
  await page.goto(`/trips/${tripId}/expenses`)
  await expect(page.getByRole('button', { name: 'Details for Sunset dinner' })).toBeVisible()
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller) await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }))
  })
  // The trips are saved about a second after they arrive.
  await page.waitForTimeout(1500)
  return page
}

async function addExpense(page: Page, title: string) {
  await page.goto(`/trips/${tripId}/expenses/new`)
  await page.getByLabel('Total Amount').fill('900')
  await page.getByLabel('Description').fill(title)
  await page.getByRole('button', { name: 'Save Expense' }).click()
  await expect(page.getByRole('heading', { name: 'Add Expense' })).toHaveCount(0)
}

/** Does what Chrome does when there is internet again. Chrome itself can take minutes before it tries another time. */
async function wakeServiceWorker(context: BrowserContext) {
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  const registration = new Promise<string>(resolve => cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
    const found = registrations.find(item => item.scopeURL === `${ORIGIN}/` && !item.isDeleted)
    if (found) resolve(found.registrationId)
  }))
  await cdp.send('ServiceWorker.enable')
  await cdp.send('ServiceWorker.dispatchSyncEvent', { origin: ORIGIN, registrationId: await registration, tag: 'splitsync-outbox', lastChance: false })
  await page.close()
}

test('a change made offline is sent after the app is closed, once, and is there when it opens again without internet', async ({ context }) => {
  const page = await install(context)
  await context.setOffline(true)
  server.state.down = true
  await addExpense(page, 'Lunch offline')
  await page.close()
  await context.setOffline(false)
  await wakeServiceWorker(context)
  expect(added()).toHaveLength(0)

  server.state.down = false
  await wakeServiceWorker(context)
  await expect.poll(() => added().map(change => change.body.p_title)).toEqual(['Lunch offline'])

  await context.setOffline(true)
  const again = await context.newPage()
  await again.goto(`/trips/${tripId}/expenses`)
  await expect(again.getByRole('button', { name: 'Details for Lunch offline' })).toBeVisible()
  await expect(syncButton(again)).toHaveAccessibleName('Sync: Offline')
  await context.setOffline(false)
  await expect(syncButton(again)).toHaveAccessibleName('Sync: All saved')
  await again.reload()
  await expect(again.getByRole('button', { name: 'Details for Lunch offline' })).toHaveCount(1)
  await wakeServiceWorker(context)
  await again.waitForTimeout(1000)
  expect(added()).toHaveLength(1)
})

for (const how of ['closing it', 'opening another website']) test(`leaving the app by ${how} right after a save that did not get through still sends it`, async ({ context }) => {
  await context.newPage()
  const page = await install(context)
  // The page itself cannot send it, so only the service worker can.
  await page.addInitScript(() => {
    const send = window.fetch
    window.fetch = (input, init) => String(input).includes('create_expense') ? Promise.reject(new TypeError('Failed to fetch')) : send(input, init)
  })
  await addExpense(page, 'Closed too early')
  // Nobody calls the service worker here: Chrome does it by itself.
  if (how === 'closing it') await page.close()
  else await page.goto('about:blank')
  await expect.poll(() => added().map(change => change.body.p_title)).toEqual(['Closed too early'])
  expect(added()[0]!.from).toMatch(/\/sw\.js$/)
})

test('an expired login is renewed while the app is closed, more than once, and the person stays signed in', async ({ context }) => {
  const page = await install(context)
  await context.setOffline(true)
  await addExpense(page, 'Lunch offline')
  // Hours pass without internet. Both places where the login is kept have the same old one.
  const expire = (page: Page) => page.evaluate(async key => {
    const old = JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!), expires_at: Math.floor(Date.now() / 1000) - 7200 })
    localStorage.setItem(key, old)
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('splitsync-login')
      open.onsuccess = () => { const write = open.result.transaction('login', 'readwrite'); write.objectStore('login').put(old, key); write.oncomplete = () => { open.result.close(); resolve() }; write.onerror = reject }
    })
  }, LOGIN)
  await expire(page)
  await page.close()
  await context.setOffline(false)
  await wakeServiceWorker(context)
  await expect.poll(() => added().map(change => change.login)).toEqual(['access-1'])

  // The page never saw the renewed login. When it opens, it takes that one.
  const again = await context.newPage()
  await again.goto(`/trips/${tripId}/expenses`)
  await expect(again.getByRole('button', { name: 'Details for Lunch offline' })).toBeVisible()
  await expect(syncButton(again)).toHaveAccessibleName('Sync: All saved')
  expect(await again.evaluate(key => JSON.parse(localStorage.getItem(key)!).refresh_token, LOGIN)).toBe(`refresh-${server.state.renewals}`)
  await addExpense(again, 'Dinner')
  await expect.poll(() => added().length).toBe(2)
  await expect(again).not.toHaveURL(/login/)
})

test('after signing out nothing is sent any more', async ({ context }) => {
  const page = await install(context)
  await context.setOffline(true)
  await addExpense(page, 'Lunch offline')
  // First the server, or the change is sent before the login is gone.
  server.state.down = true
  await context.setOffline(false)
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    localStorage.clear()
    const open = indexedDB.open('splitsync-login')
    open.onsuccess = () => { const write = open.result.transaction('login', 'readwrite'); write.objectStore('login').clear(); write.oncomplete = () => { open.result.close(); resolve() }; write.onerror = reject }
  }))
  await page.close()
  server.state.down = false
  await wakeServiceWorker(context)
  await new Promise(resolve => setTimeout(resolve, 1500))
  expect(added()).toHaveLength(0)
})

test('a page that is open sends its own changes, and nothing is sent twice', async ({ context }) => {
  const page = await install(context)
  await context.setOffline(true)
  for (const title of ['One', 'Two', 'Three']) await addExpense(page, title)
  await context.setOffline(false)
  await Promise.all([wakeServiceWorker(context), wakeServiceWorker(context)])
  await expect(syncButton(page)).toHaveAccessibleName('Sync: All saved')
  expect(added().map(change => change.body.p_title)).toEqual(['One', 'Two', 'Three'])
})

test('every page opens without internet', async ({ context }) => {
  const page = await install(context)
  await context.setOffline(true)
  for (const [path, heading] of [['', 'Who owes what'], ['/expenses', 'Expenses'], ['/members', 'Members'], ['/funds', 'Shared wallet'], ['/settings', 'Event settings'], ['/expenses/new', 'Add Expense']]) {
    await page.goto(`/trips/${tripId}${path}`)
    await expect(page.getByRole('main').getByRole('heading', { name: heading, exact: true })).toBeAttached()
  }

  // A new event too, reached from the menu, with a page file that was never opened before.
  await page.getByRole('button', { name: 'Open navigation' }).click()
  await page.getByRole('dialog').getByRole('link', { name: 'New event', exact: true }).click()
  await page.getByLabel('Name', { exact: true }).fill('Beach picnic')
  await page.getByRole('button', { name: 'Create event' }).click()
  await expect(page.getByRole('heading', { name: 'Beach picnic' }).first()).toBeAttached()
  await page.goto('/trips?all=true')
  await expect(page.getByRole('main').getByText('Beach picnic')).toBeVisible()
})

test('updating from an older version keeps the login, the saved events and what is waiting', async ({ context }) => {
  test.skip(!OLD_FOLDER, 'Set INSTALLED_OLD_FOLDER to a build of the older version')
  server.state.folder = OLD_FOLDER!
  const page = await install(context)
  const versionBefore = await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())!.active!.scriptURL)
  await context.setOffline(true)
  server.state.down = true
  await addExpense(page, 'Before the update')
  await page.close()

  server.state.folder = FOLDER
  await context.setOffline(false)
  const again = await context.newPage()
  await again.goto(`/trips/${tripId}/expenses`)
  // Nothing was touched yet, so the new version takes over by itself.
  await expect(again.locator('.hero, [data-sileo-viewport], .menu-foot').first()).toBeAttached({ timeout: 30_000 })
  await expect(again.getByRole('button', { name: 'Details for Before the update' })).toBeVisible()
  await expect(again).not.toHaveURL(/login/)
  expect(await again.evaluate(async () => (await navigator.serviceWorker.getRegistration())!.active!.scriptURL)).toBe(versionBefore)
  // It was not sent yet. The new service worker sends it after the app is closed.
  expect(added()).toHaveLength(0)
  await again.waitForTimeout(500)
  await again.close()
  server.state.down = false
  await wakeServiceWorker(context)
  await expect.poll(() => added().map(change => change.body.p_title)).toEqual(['Before the update'])

  await context.setOffline(true)
  const last = await context.newPage()
  await last.goto(`/trips/${tripId}/expenses`)
  await expect(last.getByRole('button', { name: 'Details for Before the update' })).toBeVisible()
})
