import { readFile } from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { sampleTrip, tripId } from './fixtures'
import { setup } from './mock-app'

const upi = { trip_id: tripId, enabled: true, upi_id: 'maya.trip@okbank', payee_name: 'Maya', amount_paise: 200000, note: 'Goa advance', allow_amount_edit: false, show_qr: true, show_link: true }
const member = (name: string, status = 'ACTIVE') => ({ ...sampleTrip.trip_members[0]!, id: crypto.randomUUID(), name, status })
const others = [
  { ...structuredClone(sampleTrip), id: '90000000-0000-4000-8000-000000000001', name: 'New Year party', kind: 'PARTY' as const, trip_members: [member('Zoya'), member('maya'), member('Farhan')] },
  { ...structuredClone(sampleTrip), id: '90000000-0000-4000-8000-000000000002', name: 'Flat 4B', kind: 'HOME' as const, trip_members: [member('zoya '), member('Kabir'), member('Left Already', 'INACTIVE')] },
]

async function audit(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
  expect(result.violations.map(violation => ({ id: violation.id, nodes: violation.nodes.map(node => node.failureSummary) }))).toEqual([])
  expect(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('main, [role="dialog"]')].every(element => element.scrollWidth <= element.clientWidth + 1)), 'No horizontal overflow').toBe(true)
}

test('people from other events can be added together', async ({ page }) => {
  const { writes } = await setup(page, true, { others })
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto(`/trips/${tripId}/members`)
  await page.getByRole('button', { name: 'Add member' }).click()
  const suggestions = page.getByRole('group', { name: 'People from your other events' })
  await expect(suggestions.getByRole('button')).toHaveText(['Zoya', 'Farhan', 'Kabir'])
  await page.getByLabel('Name', { exact: true }).fill('ka')
  await expect(suggestions.getByRole('button')).toHaveText(['Kabir'])
  await suggestions.getByRole('button', { name: 'Kabir' }).click()
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('')
  await suggestions.getByRole('button', { name: 'Zoya' }).click()
  await page.getByLabel('Name', { exact: true }).fill('zoya')
  await expect(page.getByRole('button', { name: 'Add 2 people' })).toBeVisible()
  await page.getByLabel('Name', { exact: true }).fill('Nila')
  await audit(page)
  await page.getByRole('button', { name: 'Add 3 people' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  for (const name of ['Kabir', 'Zoya', 'Nila']) await expect(page.getByRole('link', { name: new RegExp(name) })).toBeVisible()
  await expect.poll(() => writes.map(write => write.name)).toEqual(['Kabir', 'Zoya', 'Nila'])
})

test('an event can be a wedding, a gift or a party', async ({ page }) => {
  const { writes } = await setup(page, true, { others })
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto('/trips?all=true')
  await expect(page.getByRole('main').getByText('Party ·')).toBeVisible()
  await page.getByRole('main').getByRole('link', { name: 'New event' }).click()
  await page.getByText('Gift', { exact: true }).click()
  await expect(page.getByRole('radio', { name: 'Gift' })).toBeChecked()
  await expect(page.getByLabel('Name', { exact: true })).toHaveAttribute('placeholder', 'Wedding gift for Asha')
  await audit(page)
  await page.getByLabel('Name', { exact: true }).fill('Gift for Asha')
  await page.getByRole('button', { name: 'Create event' }).click()
  await expect(page.getByRole('heading', { name: 'Gift for Asha' })).toBeAttached({ timeout: 20000 })
  await expect.poll(() => writes[0]).toMatchObject({ name: 'Gift for Asha', kind: 'GIFT', currency: 'INR' })
  await expect(page).toHaveURL(new RegExp(`/trips/${writes[0]!.id}$`))

  await page.getByRole('button', { name: 'Event actions' }).click()
  await page.getByRole('menuitem', { name: 'Edit event' }).click()
  await expect(page.getByRole('radio', { name: 'Gift' })).toBeChecked()
  await page.getByText('Wedding', { exact: true }).click()
  await audit(page)
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect.poll(() => writes.at(-1)).toMatchObject({ kind: 'WEDDING' })
})

test('the UPI button sits beside Share, and its separate link works even with sharing off', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { Object.assign(window, { copied: text }) } } })
  })
  const { trip } = await setup(page, true, { upi, pin: true })
  trip.share_enabled = false
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto(`/trips/${tripId}`)
  await expect(page.getByRole('button', { name: 'Share', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'UPI', exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('img', { name: 'UPI QR code to pay ₹2,000 to Maya' })).toBeVisible()
  await audit(page)
  await page.getByRole('button', { name: 'Copy link' }).click()
  const url = await page.evaluate(() => (window as unknown as { copied: string }).copied)
  expect(new URL(url).pathname).toBe('/p/pay0token0123456')

  await page.goto(url)
  const screen = page.getByRole('region', { name: 'Pay by UPI' })
  await expect(screen.getByRole('heading', { name: 'Pay Maya ₹2,000' })).toBeVisible()
  await expect(screen.getByRole('link', { name: 'Pay ₹2,000' })).toHaveAttribute('href', 'upi://pay?pa=maya.trip@okbank&pn=Maya&am=2000.00&cu=INR&tn=Goa%20advance')
  await expect(page.getByText('Sunset dinner')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'See all expenses' })).toHaveCount(0)
  await audit(page)
  await page.goto('/p/0000000000000000')
  await expect(page.getByRole('heading', { name: 'Link unavailable' })).toBeVisible()
})

for (const theme of ['light', 'dark']) {
  test(`the UPI QR image can be downloaded, even with the shared link off: ${theme}`, async ({ page }) => {
    await setup(page, true, { upi, theme }).then(app => { app.trip.share_enabled = false })
    await page.setViewportSize({ width: 320, height: 740 })
    await page.goto(`/trips/${tripId}`)
    await page.getByRole('button', { name: 'UPI', exact: true }).click()
    const picture = page.getByRole('dialog').getByRole('img', { name: 'UPI QR code to pay ₹2,000 to Maya' })
    await expect(picture).toBeVisible()
    await audit(page)
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download' }).click()])
    expect(download.suggestedFilename()).toMatch(/^Goa-Long-weekend-UPI-QR-\d{4}-\d{2}-\d{2}\.png$/)
    const file = await readFile(await download.path())
    expect(file.subarray(1, 4).toString()).toBe('PNG')
    expect(file.readUInt32BE(16)).toBe(1080)
    expect(await picture.evaluate((image: HTMLImageElement) => [image.naturalWidth, image.naturalHeight])).toEqual([1080, file.readUInt32BE(20)])
  })
}

test('the QR image and link can be sent from a phone, with every button on one line', async ({ page }) => {
  await page.addInitScript(() => {
    const shared: unknown[] = []
    Object.assign(window, { shared })
    Object.defineProperty(navigator, 'canShare', { value: () => true })
    Object.defineProperty(navigator, 'share', { value: async ({ files, text }: ShareData) => { shared.push([files?.[0]?.name, files?.[0]?.type, (files?.[0]?.size ?? 0) > 1000, text]) } })
  })
  await setup(page, true, { upi })
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto(`/trips/${tripId}`)
  await page.getByRole('button', { name: 'UPI', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Download' })).toBeEnabled()
  const boxes = await Promise.all(['Copy link', 'Share', 'Download'].map(name => page.getByRole('dialog').getByRole('button', { name, exact: true }).boundingBox()))
  expect(new Set(boxes.map(box => box!.y)).size).toBe(1)
  await page.getByRole('dialog').getByRole('button', { name: 'Share', exact: true }).click()
  const [name, ...rest] = await page.evaluate(() => (window as unknown as { shared: unknown[][] }).shared[0] ?? [])
  expect(name).toMatch(/-UPI-QR-.+\.png$/)
  expect(rest).toEqual(['image/png', true, expect.stringMatching(/^Pay ₹2,000 for Goa advance: http.+\/p\/pay0token0123456\nUPI: maya\.trip@okbank$/)])
  await audit(page)
})

test('each group with its own amount has its own QR code and link, and any other amount can be typed', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { Object.assign(window, { copied: text }) } } })
  })
  const { trip, writes } = await setup(page, true, { upi: { ...upi, allow_amount_edit: true } })
  const group = (id: number, name: string, amount_paise: number, member: number) => ({ id: `80000000-0000-4000-8000-00000000000${id}`, trip_id: tripId, name, amount_paise, member_ids: [trip.trip_members[member]!.id], created_at: `2026-09-0${id}T10:00:00Z`, updated_at: `2026-09-0${id}T10:00:00Z` })
  trip.trip_member_groups = [group(1, 'With alcohol', 120000, 0), group(2, 'Without alcohol', 80000, 1)]
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto(`/trips/${tripId}/settings`)
  await expect(page.getByText('Each group with its own amount also has its own QR code and link.')).toBeVisible()
  await page.getByRole('button', { name: 'QR and link' }).click()
  const dialog = page.getByRole('dialog', { name: 'UPI payment' })
  const amounts = dialog.getByRole('group', { name: 'Amount', exact: true }).getByRole('button')
  const picture = dialog.getByRole('img')
  const link = async () => {
    await dialog.getByRole('button', { name: 'Copy link' }).click()
    return page.evaluate(() => { const { copied } = window as unknown as { copied: string }; const { pathname, search } = new URL(copied); return pathname + search })
  }
  await expect(amounts).toHaveText(['₹2,000', 'With alcohol', 'Without alcohol', 'No amount', 'Custom'])
  await expect(picture).toHaveAccessibleName('UPI QR code to pay ₹2,000 to Maya')
  expect(await link()).toBe('/p/pay0token0123456')
  await audit(page)

  // Only the one in view counts, however someone got there.
  await amounts.nth(2).click()
  await expect(picture).toHaveAccessibleName('UPI QR code to pay ₹800 to Maya')
  await expect(picture).toBeInViewport({ ratio: 1 })
  await expect(amounts.nth(2)).toHaveAttribute('aria-pressed', 'true')
  const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Download' }).click()])
  expect(download.suggestedFilename()).toMatch(/^Goa-Long-weekend-Without-alcohol-UPI-QR-.+\.png$/)
  await dialog.getByRole('group', { name: 'Without alcohol' }).evaluate(track => { track.scrollTo({ left: track.scrollLeft - track.clientWidth * 0.7, behavior: 'instant' }) })
  await expect(amounts.nth(1)).toHaveAttribute('aria-pressed', 'true')
  await expect(picture).toHaveAccessibleName('UPI QR code to pay ₹1,200 to Maya')
  expect(await link()).toBe('/p/pay0token0123456?amount=1200')

  // One without an amount, for people to type it themselves.
  await amounts.nth(3).click()
  await expect(picture).toHaveAccessibleName('UPI QR code to pay any amount to Maya')
  expect(await link()).toBe('/p/pay0token0123456?amount=any')
  const [open] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Download' }).click()])
  expect(open.suggestedFilename()).toMatch(/^Goa-Long-weekend-No-amount-UPI-QR-.+\.png$/)
  await audit(page)

  await amounts.nth(4).click()
  await expect(dialog.getByRole('button', { name: 'Copy link' })).toBeDisabled()
  const typed = dialog.getByLabel('Any amount (₹)')
  await typed.fill('0')
  await expect(dialog.getByRole('alert')).toContainText('at least ₹1')
  await audit(page)
  await typed.fill('650.50')
  await expect(picture).toHaveAccessibleName('UPI QR code to pay ₹650.50 to Maya')
  await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled()
  await audit(page)
  expect(await link()).toBe('/p/pay0token0123456?amount=650.50')
  expect(writes).toEqual([])

  // The page behind the link asks for that amount. Anything else in the address is ignored.
  await page.goto(await page.evaluate(() => (window as unknown as { copied: string }).copied))
  await expect(page.getByRole('heading', { name: 'Pay Maya ₹650.50' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Pay ₹650.50' })).toHaveAttribute('href', /&am=650\.50&/)
  await expect(page.getByText('Maya asked for')).toHaveCount(0)
  for (const wrong of ['0', '-5', 'abc', '99999999', '{"a":1}']) {
    await page.goto(`/p/pay0token0123456?amount=${encodeURIComponent(wrong)}`)
    await expect(page.getByRole('heading', { name: 'Pay Maya ₹2,000' })).toBeVisible()
  }
})

test('the popup has no QR image when the QR code is off', async ({ page }) => {
  await setup(page, true, { upi: { ...upi, show_qr: false } })
  await page.goto(`/trips/${tripId}`)
  await page.getByRole('button', { name: 'UPI', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible()
  await expect(page.getByRole('dialog')).toContainText('₹2,000')
  await expect(page.getByRole('button', { name: 'Download' })).toHaveCount(0)
  await expect(page.getByRole('img', { name: /QR code/ })).toHaveCount(0)
})

test('the UPI popup keeps its link separate from event sharing', async ({ page }) => {
  const { trip, writes } = await setup(page, true)
  trip.share_enabled = false
  await page.goto(`/trips/${tripId}`)
  await page.getByRole('button', { name: 'UPI', exact: true }).click()
  await audit(page)
  await page.getByRole('link', { name: 'Set up UPI' }).click()
  await expect(page.getByRole('heading', { name: 'UPI collection' })).toBeInViewport()

  await setup(page, true, { upi }).then(app => { app.trip.share_enabled = false })
  await page.goto(`/trips/${tripId}`)
  await page.getByRole('button', { name: 'UPI', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Turn on link' })).toHaveCount(0)
  await expect(page.getByText('Only shows payment details.')).toBeVisible()
  expect(writes).toHaveLength(0)
})

test('a pop-up can be closed after scrolling down', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 320, height: 420 })
  await page.goto(`/trips/${tripId}/expenses`)
  await page.getByRole('button', { name: 'Manage categories' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.evaluate(element => element.scrollTo(0, element.scrollHeight))
  expect(await dialog.evaluate(element => element.scrollTop)).toBeGreaterThan(100)
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeInViewport({ ratio: 1 })
  await audit(page)
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toHaveCount(0)
})

test('a legacy shared payment link still asks for the PIN, and a disabled separate link says payments are off', async ({ page }) => {
  await setup(page, false, { pin: true, upi, theme: 'light' })
  await page.goto('/p/samplesharetoken')
  await page.getByLabel('PIN').fill('0000')
  await page.getByRole('button', { name: 'Unlock' }).click()
  await expect(page.getByRole('alert')).toContainText('Wrong PIN')
  await page.getByLabel('PIN').fill('1234')
  await page.getByRole('button', { name: 'Unlock' }).click()
  await expect(page.getByRole('heading', { name: 'Pay Maya ₹2,000' })).toBeVisible()

  await setup(page, false, { upi: { ...upi, enabled: false }, theme: 'light' })
  await page.goto('/p/pay0token0123456')
  await expect(page.getByText('Payments are not being collected right now.')).toBeVisible()
  await audit(page)
})

for (const { name, route, open, field, last } of [
  { name: 'adding people', route: 'members', open: 'Add member', field: 'Name', last: 'Add Member' },
  { name: 'categories', route: 'expenses', open: 'Manage categories', field: 'Category Name', last: '' },
  { name: 'member groups', route: 'members', open: 'Manage member groups', field: '', last: '' },
]) test(`an open phone keyboard does not cover the pop-up for ${name}`, async ({ page }) => {
  await page.addInitScript(() => {
    const viewport = Object.assign(new EventTarget(), { height: innerHeight, width: innerWidth, offsetTop: 0, offsetLeft: 0, scale: 1 })
    Object.defineProperty(window, 'visualViewport', { value: viewport })
    Object.assign(window, { openKeyboard: (height: number, offsetTop: number) => { Object.assign(viewport, { height, offsetTop }); viewport.dispatchEvent(new Event('resize')) } })
  })
  await setup(page, true, { others })
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto(`/trips/${tripId}/${route}`)
  await page.getByRole('button', { name: new RegExp(open, 'i') }).first().click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  if (field) await dialog.getByLabel(field, { exact: true }).focus()
  const box = () => dialog.evaluate(element => { const { top, bottom } = element.getBoundingClientRect(); return { top: Math.round(top), bottom: Math.round(bottom) } })

  // 390px stay visible; iOS also moves the visible part down the page.
  for (const offset of [0, 90]) {
    await page.evaluate(offset => (window as unknown as { openKeyboard: (height: number, top: number) => void }).openKeyboard(390, offset), offset)
    await expect.poll(async () => { const { top, bottom } = await box(); return top >= offset && bottom <= offset + 390 }).toBe(true)
    if (field) {
      const input = await dialog.getByLabel(field, { exact: true }).evaluate(element => element.getBoundingClientRect().bottom)
      expect(input).toBeLessThanOrEqual(offset + 390)
    }
    const end = last ? dialog.getByRole('button', { name: last, exact: true }) : dialog.getByRole('button').last()
    await dialog.evaluate(element => element.scrollTo(0, element.scrollHeight))
    if (last) expect(await end.evaluate(element => element.getBoundingClientRect().bottom)).toBeLessThanOrEqual(offset + 390)
  }
  await page.evaluate(() => (window as unknown as { openKeyboard: (height: number, top: number) => void }).openKeyboard(740, 0))
  // Pop-ups sit at the bottom of a phone screen.
  await expect.poll(async () => Math.abs(740 - (await box()).bottom)).toBeLessThanOrEqual(1)
})

test('copying makes a group message about what is left or who has paid, and remembers the choice', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { Object.assign(window, { copied: text }) } } })
  })
  const copied = () => page.evaluate(() => (window as unknown as { copied?: string }).copied || '')
  const { trip } = await setup(page)
  trip.fund_transactions = trip.fund_transactions.filter(fund => fund.member_id !== trip.trip_members[3]!.id)
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto(`/trips/${tripId}/members`)
  // With the keyboard: the last message can still be above the button, and a mouse that rests on a message keeps it open.
  const open = () => page.getByRole('button', { name: 'Copy message' }).press('Enter')
  await open()
  const dialog = page.getByRole('dialog', { name: 'Copy message' })
  const who = dialog.getByRole('group', { name: 'Who to include' }).getByRole('button')
  const message = dialog.getByRole('region', { name: 'Message' })
  const copy = () => dialog.getByRole('button', { name: 'Copy', exact: true }).click()
  await expect(who).toHaveText(['Left to pay 2', 'Gets back 2', 'Got back 1', 'Has event money 0', 'Everyone 4'])
  await expect(message).toContainText('Neha - ₹1,900 🚨')
  await dialog.getByRole('switch', { name: 'Show paid and share' }).click()
  await expect(message).toContainText('Paid ₹2,000, share ₹3,900')
  await audit(page)
  await copy()
  await expect(dialog).toHaveCount(0)
  // Neha owes ₹1,900 on the page too. Rohan has put nothing in here.
  expect((await copied()).replace(/\u00a0/g, ' ')).toMatch(/^\*🚨 Left To Pay 🚨\*\n-+\n1\. Neha - ₹1,900 🚨\n {4}• Paid ₹2,000, share ₹3,900\n2\. Rohan - ₹3,900 🚨\n {4}• Paid ₹0, share ₹3,900\n-+\n\*Total left to pay: ₹5,800\*\n-+$/)

  await open()
  await dialog.getByText('Payments', { exact: true }).click()
  await expect(who).toHaveText(['Everyone 4', 'Paid 3', 'Not paid yet 1'])
  await dialog.getByRole('switch', { name: 'Show every payment' }).click()
  await audit(page)
  await copy()
  await expect.poll(copied).toMatch(/1\. Aarav - ₹7,900✅\n {4}• 20 Sep: ₹2,000 to wallet\n {4}• 20 Sep: ₹100 taken back\n {4}• 21 Sep: ₹6,000 for Beachside villa\n/)
  await open()
  await dialog.getByRole('button', { name: 'Not paid yet' }).click()
  await copy()
  await expect(page.getByText('Not paid yet: 1 person', { exact: true })).toBeVisible()
  expect(await copied()).toMatch(/1\. Rohan 🚨\n-+\n\*Paid so far: 3 of 4\*/)
  expect(await copied()).not.toMatch(/Aarav|Maya|Neha/)

  await page.reload()
  await page.getByPlaceholder('Search members...').fill('Aarav')
  await open()
  await expect(dialog.getByRole('button', { name: 'Not paid yet' })).toHaveAttribute('aria-pressed', 'true')
})

test('the account block in the menu is short and still does everything', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto(`/trips/${tripId}`)
  await page.getByRole('button', { name: 'Open navigation' }).click()
  const menu = page.getByRole('dialog', { name: 'Event navigation' })
  const buttons = ['Theme and colour', 'Sign out', 'Check for updates'].map(name => menu.getByRole('button', { name, exact: true }))
  for (const button of buttons) await expect(button).toBeInViewport({ ratio: 1 })
  const panel = (await menu.boundingBox())!
  expect(panel.y + panel.height - (await buttons[0]!.boundingBox())!.y).toBeLessThan(105)
  await audit(page)
  await buttons[1]!.click()
  await expect(page).toHaveURL(/\/login/)
})

test('nothing in the menu is cut off with wide letters', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto(`/trips/${tripId}`)
  await page.addStyleTag({ content: '* { letter-spacing: 0.12em !important }' })
  await page.getByRole('button', { name: 'Open navigation' }).click()
  const menu = page.getByRole('dialog', { name: 'Event navigation' })
  for (const name of ['Theme and colour', 'Sign out', 'Check for updates']) await expect(menu.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 })
  expect(await menu.evaluate(panel => panel.scrollWidth <= panel.clientWidth + 1)).toBe(true)
})

test('settings are grouped, and the UPI form stays folded away', async ({ page }) => {
  const { writes } = await setup(page, true, { upi })
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto(`/trips/${tripId}/settings`)
  for (const name of ['Event', 'Sharing and payments', 'Who can manage', 'Amounts', 'Data']) await expect(page.getByRole('region', { name, exact: true })).toBeVisible()
  await expect(page.getByText('₹2,000 per person to maya.trip@okbank')).toBeVisible()
  await expect(page.getByRole('img', { name: /QR code/ })).toHaveCount(0)
  await expect(page.getByLabel('UPI ID', { exact: true })).toHaveCount(0)
  await page.getByText('Round up', { exact: true }).click()
  await expect(page.getByRole('radio', { name: /Round up/ })).toBeChecked()
  await page.getByRole('switch', { name: 'Collect by UPI' }).click()
  await expect.poll(() => writes.length).toBe(2)
  expect(writes[0]).toEqual({ rounding_mode: 'CEIL' })
  expect(writes[1]).toMatchObject({ enabled: false, upi_id: 'maya.trip@okbank', amount_paise: 200000 })
  await audit(page)
})
