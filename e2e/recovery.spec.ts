import { setup } from './mock-app'
import { test, expect, type Page } from '@playwright/test'

/** The app's first file crashes, as in a release built without its settings. */
async function breakApp(page: Page) {
  await page.route('**/src/main.tsx*', route => route.fulfill({ contentType: 'text/javascript', body: "throw new Error('broken release')" }))
}

test('an app that cannot start gets the newest version by itself and keeps saved data', async ({ page }) => {
  await setup(page, false)
  await breakApp(page)
  await page.addInitScript(() => localStorage.setItem('kept', 'yes'))
  let versionChecks = 0
  // The server has a working version by the time the page asks for it.
  await page.route('**/sw.js', async route => {
    versionChecks++
    await page.unroute('**/src/main.tsx*')
    await route.fulfill({ contentType: 'text/javascript', body: '' })
  })
  await page.goto('/login')
  await expect(page.getByLabel('Email Address')).toBeVisible({ timeout: 20_000 })
  expect(versionChecks).toBe(1)
  expect(await page.evaluate(() => localStorage.getItem('kept'))).toBe('yes')
})

test('an app that still cannot start asks the person instead of reloading forever', async ({ page }) => {
  await setup(page, false)
  await breakApp(page)
  let versionChecks = 0
  await page.route('**/sw.js', route => { versionChecks++; return route.fulfill({ contentType: 'text/javascript', body: '' }) })
  await page.goto('/login')
  const retry = page.getByRole('button', { name: 'Try again' })
  await expect(retry).toBeVisible({ timeout: 20_000 })
  await page.waitForTimeout(3000)
  expect(versionChecks).toBe(1)
  await page.unroute('**/src/main.tsx*')
  await retry.click()
  await expect(page.getByLabel('Email Address')).toBeVisible({ timeout: 20_000 })
})

test('a saved app that cannot start is kept while there is no internet', async ({ page }) => {
  await setup(page, false)
  await breakApp(page)
  await page.route('**/sw.js', route => route.abort('internetdisconnected'))
  await page.goto('/login')
  await expect(page.getByRole('alert')).toContainText('Check your internet', { timeout: 20_000 })
  expect(await page.evaluate(() => sessionStorage.getItem('splitsync-recovered-at'))).toBeNull()
})
