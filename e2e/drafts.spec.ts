import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { sampleTrip, tripId } from './fixtures'
import { messages, messagesReady, setup, syncButton } from './mock-app'

const phone = { width: 390, height: 844 }
const url = (path = '') => `/trips/${tripId}${path}`
const clear = (page: Page) => page.getByRole('button', { name: 'Clear', exact: true })
const photo = (page: Page) => page.getByRole('img', { name: 'Receipt preview' })
const width = (page: Page) => photo(page).evaluate((image: HTMLImageElement) => image.decode().then(() => image.naturalWidth))
const kept = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('splitsync-draft/')).length)

/** A photo as large as a phone makes them. */
async function bigPhoto(page: Page) {
  const data = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 4000
    canvas.height = 3000
    const context = canvas.getContext('2d')!
    for (let row = 0; row < 3000; row += 50) for (let column = 0; column < 4000; column += 50) {
      context.fillStyle = `hsl(${(row * 7 + column * 3) % 360} 70% 60%)`
      context.fillRect(column, row, 50, 50)
    }
    return canvas.toDataURL('image/jpeg', 0.95).split(',')[1]!
  })
  return { name: 'IMG_2044.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(data, 'base64') }
}
/** Taps the button like a person does, which also puts the focus on the hidden field. */
async function choosePhoto(page: Page, file: Awaited<ReturnType<typeof bigPhoto>>) {
  const picker = page.waitForEvent('filechooser')
  await page.locator('label[for="receipt-image"]').click()
  await (await picker).setFiles(file)
}

test('adding a photo of the bill never moves the page out of view', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 390, height: 700 })
  for (const path of ['/expenses/new', `/expenses/${sampleTrip.expenses[0]!.id}/edit`]) {
    await page.goto(url(path))
    await choosePhoto(page, await bigPhoto(page))
    await expect(photo(page)).toBeInViewport()
    // The last row sits right above the tabs again, with the form above it.
    const bar = await page.locator('[data-action-bar]').boundingBox()
    const tabs = await page.getByRole('navigation', { name: 'Event pages' }).boundingBox()
    expect(Math.abs(bar!.y + bar!.height - tabs!.y)).toBeLessThan(2)
  }
})

test('no hidden field on any page can scroll the page out of view', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 390, height: 600 })
  for (const path of ['', '/expenses', '/expenses/new', '/members', '/funds', '/settings', '/activity']) {
    await page.goto(url(path))
    await expect(page.getByRole('heading', { level: 1 })).toBeAttached()
    await expect(page.locator('main button, main a').first()).toBeVisible()
    expect(await page.evaluate(() => {
      const moved: string[] = []
      for (const field of document.querySelectorAll<HTMLElement>('main :is(a, button, input, select, textarea)')) {
        field.focus()
        for (let box: HTMLElement | null = field; box; box = box.parentElement) {
          if (getComputedStyle(box).overflowY === 'hidden' && box.scrollTop) moved.push(field.outerHTML.slice(0, 120))
        }
      }
      return moved
    }), path).toEqual([])
  }
})

test('a photo is made small on the device, stays after a reload, and is sent with the expense', async ({ page }) => {
  const { writes, requests } = await setup(page)
  await page.setViewportSize(phone)
  await page.goto(url('/expenses/new'))
  const file = await bigPhoto(page)
  await page.getByLabel('Total Amount').fill('450')
  await page.getByLabel('Description').fill('Petrol')
  await choosePhoto(page, file)
  expect(await width(page)).toBe(1920)
  await expect(page.getByText('Getting the photo ready...')).toHaveCount(0)
  // A phone can close the page behind its camera. Then it opens like this.
  await page.reload()
  await expect(page.getByLabel('Total Amount')).toHaveValue('450')
  expect(await width(page)).toBe(1920)
  await page.getByRole('button', { name: 'Save Expense' }).click()
  await expect(page.getByText('Expense added successfully').first()).toBeVisible()
  await expect.poll(() => writes.length).toBe(1)
  expect(writes[0]).toMatchObject({ p_title: 'Petrol', p_amount_paise: 45000 })
  expect(writes[0]!.p_receipt_url).toMatch(new RegExp(`^${tripId}/[0-9a-f-]+\\.jpg$`))
  expect(requests.some(request => request === `POST ${String(writes[0]!.p_receipt_url).split('/')[1]}`)).toBe(true)
  // The app goes back to the event first. Another page opened meanwhile would be stopped by that.
  await expect(page.getByRole('region', { name: 'Wallet and costs' })).toBeVisible()
  await page.goto(url('/expenses/new'))
  await expect(page.getByLabel('Total Amount')).toHaveValue('')
  await expect(photo(page)).toHaveCount(0)
  await expect(clear(page)).toHaveCount(0)
})

test('a file that is not a photo is refused, and the photo from before stays', async ({ page }) => {
  await setup(page)
  await page.goto(url('/expenses/new'))
  await choosePhoto(page, await bigPhoto(page))
  await expect(photo(page)).toBeVisible()
  await choosePhoto(page, { name: 'broken.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not a photo') })
  await expect(page.getByText('This photo cannot be used').first()).toBeVisible()
  await expect(photo(page)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save Expense' })).toBeEnabled()
})

test('an unfinished expense is still there after leaving the page, a reload and offline', async ({ page, context }) => {
  const [first, second, third] = [...sampleTrip.trip_members].sort((a, b) => a.name.localeCompare(b.name))
  await setup(page)
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto(url('/expenses'))
  await page.getByRole('link', { name: 'Add expense' }).click()
  await expect(clear(page)).toHaveCount(0)
  await page.getByLabel('Total Amount').fill('900')
  await expect(clear(page)).toBeVisible()
  await page.getByLabel('Description').fill('Boat tickets')
  await page.getByLabel('Date').fill('2026-12-20')
  await page.getByLabel('Note').fill('Two boats')
  await page.getByText('Estimated', { exact: true }).click()
  await page.getByRole('radiogroup', { name: 'Paid by' }).getByText('Member').click()
  await page.getByText('Several people').click()
  await page.getByLabel(`Include ${first!.name} in Who Paid`).click()
  await page.getByRole('radiogroup', { name: 'How to share: Split Between' }).getByText('Custom').click()
  await page.getByLabel(`Include ${third!.name} in Split Between`).click()
  await page.getByLabel(`Amount for ${second!.name} in Split Between`, { exact: true }).fill('250')

  const check = async () => {
    await expect(page.getByText('Kept from before, not saved yet')).toBeVisible()
    await expect(page.getByLabel('Total Amount')).toHaveValue('900')
    await expect(page.getByLabel('Description')).toHaveValue('Boat tickets')
    await expect(page.getByLabel('Date')).toHaveValue('2026-12-20')
    await expect(page.getByLabel('Note')).toHaveValue('Two boats')
    await expect(page.getByRole('radio', { name: 'Estimated' })).toBeChecked()
    await expect(page.getByRole('radio', { name: 'Several people' })).toBeChecked()
    await expect(page.getByLabel(`Include ${first!.name} in Who Paid`)).toBeChecked()
    await expect(page.getByLabel(`Include ${second!.name} in Who Paid`)).not.toBeChecked()
    await expect(page.getByLabel(`Include ${third!.name} in Split Between`)).not.toBeChecked()
    await expect(page.getByLabel(`Amount for ${second!.name} in Split Between`, { exact: true })).toHaveValue('250')
  }
  await page.getByRole('button', { name: 'Cancel expense editing' }).click()
  await page.getByRole('link', { name: 'Add expense' }).click()
  await check()
  await page.reload()
  await check()
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
  expect(violations.map(({ id, nodes }) => [id, nodes.map(node => node.failureSummary)])).toEqual([])
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Cancel expense editing' }).click()
  await page.getByRole('link', { name: 'Add expense' }).click()
  await check()
  await page.getByRole('button', { name: 'Save Expense' }).click()
  await expect(syncButton(page)).toHaveAccessibleName(/1 change/)
  expect(await kept(page)).toBe(0)
})

test('Clear empties the form, and Undo brings everything back', async ({ page }) => {
  await setup(page)
  await page.setViewportSize(phone)
  await page.goto(url('/expenses/new'))
  await messagesReady(page)
  await page.getByLabel('Total Amount').fill('450')
  await page.getByLabel('Description').fill('Petrol')
  await choosePhoto(page, await bigPhoto(page))
  await expect(photo(page)).toBeVisible()
  await clear(page).click()
  await expect(page.getByLabel('Total Amount')).toHaveValue('')
  await expect(page.getByLabel('Total Amount')).toBeFocused()
  await expect(page.getByLabel('Description')).toHaveValue('')
  await expect(photo(page)).toHaveCount(0)
  await expect(clear(page)).toHaveCount(0)
  expect(await kept(page)).toBe(0)
  await messages(page).getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByLabel('Total Amount')).toHaveValue('450')
  await expect(page.getByLabel('Description')).toHaveValue('Petrol')
  await expect(photo(page)).toBeVisible()
  // Emptying the fields by hand leaves nothing to clear.
  await page.getByRole('button', { name: 'Remove selected image' }).click()
  await page.getByLabel('Total Amount').fill('')
  await page.getByLabel('Description').fill('')
  await expect(clear(page)).toHaveCount(0)
  expect(await kept(page)).toBe(0)
})

test('a copy and an expense for one person start fresh and leave the unfinished one alone', async ({ page }) => {
  await setup(page)
  const { id, title } = sampleTrip.expenses[0]!
  await page.goto(url('/expenses/new'))
  await page.getByLabel('Description').fill('Boat tickets')
  await page.goto(url(`/expenses/new?copy=${id}`))
  await expect(page.getByLabel('Description')).toHaveValue(title)
  await expect(clear(page)).toHaveCount(0)
  await page.getByLabel('Description').fill('Second night')
  await clear(page).click()
  await expect(page.getByLabel('Description')).toHaveValue(title)
  await page.goto(url(`/expenses/new?prefillMemberId=${sampleTrip.trip_members[1]!.id}`))
  await expect(page.getByLabel('Who paid?')).toHaveValue(sampleTrip.trip_members[1]!.id)
  await expect(page.getByLabel('Description')).toHaveValue('')
  await page.goto(url('/expenses/new'))
  await expect(page.getByLabel('Description')).toHaveValue('Boat tickets')
})

test('an unfinished expense forgets people and categories that are gone, and goes away when signing out', async ({ page }) => {
  const { trip } = await setup(page)
  const [first] = trip.trip_members
  await page.goto(url('/expenses/new'))
  await page.getByLabel('Total Amount').fill('900')
  await page.getByLabel('Category').selectOption({ index: 1 })
  await page.getByRole('radiogroup', { name: 'Paid by' }).getByText('Member').click()
  await page.getByLabel('Who paid?').selectOption(first!.id)
  await page.getByRole('radiogroup', { name: 'How to share: Split Between' }).getByText('Custom').click()
  await page.getByLabel(`Amount for ${first!.name} in Split Between`, { exact: true }).fill('250')
  first!.status = 'INACTIVE'
  trip.expense_categories = []
  await page.reload()
  await expect(page.getByLabel(`Include ${first!.name} in Split Between`)).toHaveCount(0)
  await expect(page.getByLabel('Total Amount')).toHaveValue('900')
  await expect(page.getByText(`Split by ${trip.trip_members.length - 1}`)).toBeVisible()
  await expect(page.getByLabel('Who paid?')).toHaveValue('')
  await expect(page.getByLabel('Category')).toHaveValue('')
  expect(await kept(page)).toBe(1)
  // Signing out ends with a full reload. These tests sign in again on every load, so the address says nothing afterwards.
  const reloaded = page.waitForEvent('load')
  await page.getByRole('button', { name: 'Sign out' }).click()
  await reloaded
  expect(await kept(page)).toBe(0)
})

test('an expense begun before the last update is still there, with the person whose given money paid', async ({ page }) => {
  await setup(page)
  await page.setViewportSize(phone)
  await page.goto(url('/expenses/new'))
  await page.getByLabel('Description').fill('Snacks')
  const maya = sampleTrip.trip_members[1]!.id
  // Older versions named it like this. Changing the name would lose what people have not saved yet.
  const names = await page.evaluate(person => Object.keys(localStorage).filter(key => key.startsWith('splitsync-draft/')).map(key => {
    localStorage.setItem(key, JSON.stringify({ fields: { title: 'Snacks', amountString: '320', cashMemberId: person } }))
    return key.split('/').at(-1)
  }), maya)
  expect(names).toEqual([',,'])
  await page.reload()
  await expect(page.getByLabel('Description')).toHaveValue('Snacks')
  await expect(page.getByLabel('Total Amount')).toHaveValue('320')
  await expect(page.getByLabel('Who paid?')).toHaveValue(maya)
})
