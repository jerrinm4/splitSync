import { expect, test, type Page } from '@playwright/test'
import { sampleTrip, tripId } from './fixtures'
import { messages, messagesReady, setup } from './mock-app'

const phone = { width: 320, height: 640 }
const url = (path = '') => `/trips/${tripId}${path}`
const addButton = (page: Page) => page.getByRole('main').getByRole('link', { name: 'Add expense', exact: true })

test('the sync button always answers whether everything is saved', async ({ page, context }) => {
  const { writes } = await setup(page)
  await page.setViewportSize(phone)
  await page.goto(url('/funds'))
  const button = page.getByRole('button', { name: /^Sync:/ })
  await expect(button).toHaveAccessibleName('Sync: All saved')
  await messagesReady(page)
  await context.setOffline(true)
  await expect(button).toHaveAccessibleName('Sync: Offline')
  await expect(messages(page).getByText('You can keep working.')).toBeVisible()
  await page.getByRole('button', { name: 'Add money' }).click()
  await page.getByLabel('Member').selectOption({ label: 'Maya' })
  await page.getByLabel('Amount (₹)').fill('750')
  await page.getByRole('dialog').getByRole('button', { name: 'Add money' }).click()
  await expect(button).toHaveAccessibleName('Sync: Offline, 1 change not sent')

  await button.click()
  const sheet = page.getByRole('dialog', { name: 'You’re offline' })
  await expect(sheet.getByRole('list', { name: 'Changes not sent yet' })).toContainText('Add ₹750 for Maya')
  await expect(sheet).toContainText('Last updated')
  await expect(sheet.getByRole('button', { name: 'Needs internet' })).toBeDisabled()
  await context.setOffline(false)
  await expect(page.getByRole('dialog', { name: 'Everything is saved' })).toBeVisible()
  await expect.poll(() => writes.length).toBe(1)
  await page.keyboard.press('Escape')
  await expect(button).toHaveAccessibleName('Sync: All saved')
})

test('a new expense is shared by all active people and saved with one tap', async ({ page }) => {
  const { trip, writes } = await setup(page)
  trip.trip_members[3]!.status = 'INACTIVE'
  await page.setViewportSize(phone)
  await page.goto(url('/expenses/new'))
  for (const name of ['Aarav', 'Maya', 'Neha']) await expect(page.getByRole('checkbox', { name: `Include ${name} in Split Between` })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Include Rohan in Split Between' })).toHaveCount(0)
  await page.getByLabel('Total Amount').fill('900')
  await page.getByLabel('Description').fill('Lunch')
  await expect(page.getByText('Split by 3 · ₹300 each')).toBeVisible()
  // Two quick taps are still one expense.
  await page.getByRole('button', { name: 'Save Expense' }).dblclick()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).not.toHaveURL(/new$/)
  await expect.poll(() => writes.length).toBe(1)
  expect(writes[0]).toMatchObject({ p_title: 'Lunch', p_amount_paise: 90000, p_payment_source: 'TRIP_WALLET', p_split_method: 'EQUAL' })
  expect(writes[0]!.p_splits).toEqual(trip.trip_members.slice(0, 3).map(member => ({ member_id: member.id, amount_paise: 30000 })))
})

test('the form says what is missing instead of saving', async ({ page }) => {
  const { requests } = await setup(page)
  await page.setViewportSize(phone)
  await page.goto(url('/expenses/new'))
  await page.getByRole('button', { name: 'Save Expense' }).click()
  await expect(page.getByLabel('Description')).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByLabel('Total Amount')).toHaveAttribute('aria-invalid', 'true')
  expect(requests.filter(request => request.includes('expense'))).toEqual([])
})

for (const [path, content] of [['', /^Expense \d+$/], ['/expenses', /^Expense \d+$/], ['/members', 'Friend 15'], ['/funds', 'History']] as const) {
  test(`the round Add button never covers the end of the page: ${path || '/home'}`, async ({ page }) => {
    const { trip } = await setup(page)
    trip.expenses = Array.from({ length: 25 }, (_, index) => ({ ...sampleTrip.expenses[1]!, id: `51000000-0000-4000-8000-${String(index).padStart(12, '0')}`, title: `Expense ${index + 1}` }))
    trip.trip_members = Array.from({ length: 15 }, (_, index) => ({ ...sampleTrip.trip_members[0]!, id: index < 4 ? sampleTrip.trip_members[index]!.id : `31000000-0000-4000-8000-${String(index).padStart(12, '0')}`, name: `Friend ${index + 1}` }))
    await page.setViewportSize(phone)
    await page.goto(url(path))
    await expect(addButton(page)).toBeVisible()
    await expect(page.getByRole('main').getByText(content).first()).toBeVisible()
    const gap = await page.evaluate(async () => {
      const main = document.querySelector('main')!
      const scroller = [...main.querySelectorAll('div')].find(element => element.scrollHeight > element.clientHeight + 50)!
      // Rows get their real height once they are on the screen, so the end can move a few times while scrolling there. On a slow computer that takes a moment.
      for (let height = 0, still = 0, tries = 0; tries < 60 && still < 4; tries++) {
        still = scroller.scrollHeight === height ? still + 1 : 0
        height = scroller.scrollHeight
        scroller.scrollTo(0, height)
        await new Promise(done => setTimeout(() => requestAnimationFrame(done), 50))
      }
      const last = [...scroller.querySelectorAll('li, a, button')].reduce((bottom, element) => Math.max(bottom, element.getBoundingClientRect().bottom), 0)
      return main.querySelector('[data-fab]')!.getBoundingClientRect().top - last
    })
    expect(gap).toBeGreaterThanOrEqual(0)
  })
}

test('the round Add button stays away from forms, selecting and people who may not add', async ({ page }) => {
  const { trip } = await setup(page)
  await page.setViewportSize(phone)
  await page.goto(url('/expenses'))
  await expect(addButton(page)).toBeVisible()
  await page.getByRole('button', { name: 'Select', exact: true }).click()
  await expect(addButton(page)).toBeHidden()
  await page.getByRole('button', { name: 'Done' }).click()
  await addButton(page).click()
  await expect(page.getByRole('heading', { name: 'Add Expense' })).toBeVisible()
  await expect(addButton(page)).toHaveCount(0)
  await page.goto(url('/settings'))
  await expect(page.getByRole('heading', { name: 'Event settings' })).toBeVisible()
  await expect(addButton(page)).toHaveCount(0)
  trip.trip_members = []
  await page.goto(url())
  await expect(page.getByText('No people yet')).toBeVisible()
  await expect(addButton(page)).toHaveCount(0)
})

test('the home screen shortcut opens a new expense in the event used last', async ({ page }) => {
  await setup(page)
  await page.goto('/trips?add=expense')
  await expect(page.getByRole('heading', { name: 'My events' })).toBeVisible()
  await page.goto(url())
  await expect(page.getByRole('heading', { name: sampleTrip.name })).toBeVisible()
  await page.goto('/trips?add=expense')
  await expect(page.getByRole('heading', { name: 'Add Expense' })).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`${tripId}/expenses/new$`))
})

test('the event name in the top bar switches between events', async ({ page }) => {
  const party = { ...structuredClone(sampleTrip), id: '20000000-0000-4000-8000-000000000002', name: 'New Year party' }
  await setup(page, true, { others: [party] })
  await page.setViewportSize(phone)
  await page.goto(url())
  await page.getByRole('button', { name: /^Switch event/ }).click()
  await page.getByRole('menuitem', { name: 'New Year party' }).click()
  await expect(page).toHaveURL(new RegExp(party.id))
  await expect(page.getByRole('button', { name: 'Switch event, now New Year party' })).toBeVisible()
})

test('the theme can follow the device', async ({ page }) => {
  await setup(page)
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto(url())
  const html = page.locator('html')
  await expect(html).toHaveClass(/dark/)
  await page.getByRole('button', { name: 'Theme and colour' }).click()
  await page.getByRole('menuitemradio', { name: 'Same as device' }).click()
  await expect(html).toHaveClass(/light/)
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(html).toHaveClass(/dark/)
})

test('the side menu stays closed after going back to the page it was opened on', async ({ page }) => {
  await setup(page)
  await page.setViewportSize(phone)
  await page.goto(url('/members'))
  await page.getByRole('button', { name: 'Open navigation' }).click()
  await page.getByRole('dialog', { name: 'Event navigation' }).getByRole('link', { name: 'Activity' }).click()
  await expect(page.getByRole('heading', { name: 'Activity Log' })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Members', exact: true })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})
