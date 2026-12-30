import { expect, test, type Page } from '@playwright/test'
import { sampleTrip, tripId } from './fixtures'
import { setup } from './mock-app'

const url = (path = '') => `/trips/${tripId}${path}`
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Event pages' }).getByRole('link', { name })
const scroller = (page: Page) => page.locator('[data-page-scroll]')
test.use({ contextOptions: { reducedMotion: 'no-preference' }, viewport: { width: 390, height: 844 } })

async function longEvent(page: Page) {
  const data = await setup(page)
  data.trip.expenses = Array.from({ length: 40 }, (_, index) => ({ ...sampleTrip.expenses[1]!, id: `51000000-0000-4000-8000-${String(index).padStart(12, '0')}`, title: `Expense ${index + 1}` }))
  return data
}

test('the old page stays as it is until the new one is there', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await longEvent(page)
  await page.goto(url())
  await expect(page.getByRole('heading', { name: 'Who owes what' })).toBeVisible()
  await scroller(page).evaluate(element => element.scrollTo(0, 400))
  await page.evaluate(() => {
    const seen: [string, number, number][] = Object.assign(window, { seen: [] }).seen
    const look = () => {
      const content = document.querySelector('.page')?.firstElementChild
      if (content) seen.push([content.querySelector('h1')?.textContent || '', document.querySelector('[data-page-scroll]')!.scrollTop, Number(getComputedStyle(content).opacity)])
      requestAnimationFrame(look)
    }
    look()
  })
  await tab(page, 'Members').click()
  await expect(page.getByRole('heading', { name: 'Members', exact: true })).toBeVisible()
  await page.waitForTimeout(500)
  const seen = await page.evaluate(() => (window as unknown as { seen: [string, number, number][] }).seen)
  // Each page has one place: the old one where it was left, the new one at its top.
  expect([...new Set(seen.map(([title, top]) => `${title} ${top}`))]).toEqual([`${sampleTrip.name} 400`, 'Members 0'])
  // Nobody sees an empty screen in between.
  expect(Math.min(...seen.map(([, , opacity]) => opacity))).toBeGreaterThan(0.5)
  expect(errors).toEqual([])
})

test('going back returns to the place where the page was left', async ({ page }) => {
  await longEvent(page)
  await page.goto(url())
  await expect(page.getByRole('heading', { name: 'Who owes what' })).toBeVisible()
  await scroller(page).evaluate(element => element.scrollTo(0, 300))
  await tab(page, 'Members').click()
  await expect(page.getByRole('heading', { name: 'Members', exact: true })).toBeVisible()
  await expect.poll(() => scroller(page).evaluate(element => element.scrollTop)).toBe(0)
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Who owes what' })).toBeVisible()
  await expect.poll(() => scroller(page).evaluate(element => element.scrollTop)).toBe(300)
  // A tap on the tab is a new visit, which starts at the top.
  await tab(page, 'Members').click()
  await tab(page, 'Home').click()
  await expect(page.getByRole('heading', { name: 'Who owes what' })).toBeVisible()
  await expect.poll(() => scroller(page).evaluate(element => element.scrollTop)).toBe(0)
})

test('a page can be used while it is still moving', async ({ page }) => {
  await longEvent(page)
  await page.goto(url())
  await expect(page.getByRole('heading', { name: 'Who owes what' })).toBeVisible()
  for (const name of ['Expenses', 'Members', 'Funds', 'Home', 'Members']) await tab(page, name).click()
  await expect(page.getByRole('heading', { name: 'Members', exact: true })).toBeVisible()
  await page.getByRole('main').getByRole('listitem').getByRole('link', { name: 'Neha' }).click()
  await expect(page.getByRole('heading', { name: 'Neha' })).toBeVisible()
})

test.describe('pulling a page down', () => {
  test.use({ hasTouch: true })
  test('refreshes it and says how that went', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'Only Chromium can be given real touches')
    const { trip } = await longEvent(page)
    await page.goto(url())
    await expect(page.getByRole('heading', { name: 'Who owes what' })).toBeVisible()
    const session = await context.newCDPSession(page)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number, x = 195) => session.send('Input.dispatchTouchEvent', { type, touchPoints: y === undefined ? [] : [{ x, y }] })
    const pull = async (distance: number, sideways = 0) => {
      await touch('touchStart', 200)
      for (let step = 1; step <= 10; step++) await touch('touchMove', 200 + distance * step / 10, 195 + sideways * step / 10)
    }
    const area = page.locator('[data-refresh]')
    const said = area.getByRole('status')

    await pull(40)
    await expect(area).toHaveAttribute('data-refresh', 'pull')
    await touch('touchEnd')
    await expect(area).toHaveAttribute('data-refresh', 'idle')
    // A row that moves sideways is not a pull.
    await pull(30, 120)
    await expect(area).toHaveAttribute('data-refresh', 'idle')
    await touch('touchEnd')

    trip.trip_members[0]!.name = 'Aarav the first'
    await pull(180)
    await expect(area).toHaveAttribute('data-refresh', 'ready')
    await touch('touchEnd')
    await expect(said).toHaveText('Up to date')
    await expect(page.getByText('Aarav the first').first()).toBeVisible()
    await expect(area).toHaveAttribute('data-refresh', 'idle')

    await context.setOffline(true)
    await pull(180)
    await touch('touchEnd')
    await expect(said).toHaveText('You’re offline')
    await expect(area).toHaveAttribute('data-refresh', 'idle')
  })
})
