import { setup } from './mock-app'
import { test, expect } from '@playwright/test'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { tripId, sampleTrip } from './fixtures'

test('signed-out visitors can reach login and protected routes redirect', async ({ page }) => {
  await setup(page, false)
  await page.goto(`/trips/${tripId}`)
  await expect(page).toHaveURL(/login/)
  await expect(page.getByLabel('Email Address')).toBeVisible()
})

test('search filters notes and CSV contains only matching expenses', async ({ page }) => {
  await setup(page)
  await page.goto(`/trips/${tripId}/expenses`)
  await page.getByRole('searchbox', { name: 'Search expenses' }).fill('waterfront')
  await expect(page.getByText('1 of 4 expenses')).toBeVisible()
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export expenses' }).click()
  await page.getByRole('menuitem', { name: 'CSV for Excel' }).click()
  const download = await downloadPromise
  const csv = await readFile((await download.path())!, 'utf8')
  expect(csv).toContain('Sunset dinner')
  expect(csv).not.toContain('Beachside villa')
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page.getByText('4 of 4 expenses')).toBeVisible()
})

test('editing preserves multiple payers and a local calendar date', async ({ page }) => {
  const { writes } = await setup(page)
  await page.goto(`/trips/${tripId}/expenses/${sampleTrip.expenses[0]!.id}/edit`)
  await page.getByLabel('Description', { exact: true }).fill('Villa updated')
  await page.getByLabel('Date', { exact: true }).fill('2026-09-26')
  await page.getByRole('button', { name: 'Update Expense', exact: true }).click()
  await expect.poll(() => writes.length).toBe(1)
  expect(writes[0]?.p_expense_date).toBe('2026-09-26')
  expect(writes[0]?.p_payers).toHaveLength(2)
  expect(writes[0]?.p_expected_version).toBe(1)
})

test('changing the total or the payers of a saved expense shares it out again', async ({ page }) => {
  const { writes } = await setup(page)
  await page.goto(`/trips/${tripId}/expenses/${sampleTrip.expenses[0]!.id}/edit`)
  await page.getByLabel('Total Amount').fill('9000')
  await page.getByRole('checkbox', { name: 'Include Neha in Who Paid' }).click()
  await page.getByRole('button', { name: 'Update Expense', exact: true }).click()
  await expect.poll(() => writes.length).toBe(1)
  expect(writes[0]?.p_payers).toEqual(sampleTrip.trip_members.slice(0, 3).map(member => ({ member_id: member.id, amount_paise: 300000, given_paise: 0 })))
})

test('adding a category from the expense form does not save the expense', async ({ page }) => {
  const { requests, writes } = await setup(page)
  await page.goto(`/trips/${tripId}/expenses/new?prefillMemberId=${sampleTrip.trip_members[1]!.id}`)
  await page.getByLabel('Description', { exact: true }).fill('Cake')
  await page.getByLabel('Total Amount').fill('2950')
  // Opened from a member's page, so that member is already chosen as the payer.
  await expect(page.getByLabel('Who paid?')).toHaveValue(sampleTrip.trip_members[1]!.id)
  await page.getByRole('button', { name: 'Manage', exact: true }).click()
  await page.getByLabel('Category Name').fill('Cakes')
  await page.getByLabel('Category Name').press('Enter')
  // Reading in the background also uses POST, for calls named get_…
  await expect.poll(() => requests.filter(request => !request.includes(' get_'))).toEqual(['POST expense_categories'])
  await expect(page.getByRole('dialog')).toHaveCount(1)
  await expect(page.getByRole('dialog').getByText('Cakes', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: 'Save Expense' }).click()
  await expect.poll(() => writes.at(-1)).toMatchObject({ p_title: 'Cake', p_payment_source: 'MEMBER', p_paid_by_member_id: sampleTrip.trip_members[1]!.id })
})

test('backup downloads without sharing secrets', async ({ page }) => {
  await setup(page)
  await page.goto(`/trips/${tripId}/settings`)
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download backup' }).click()
  const download = await downloadPromise
  const backup = JSON.parse(await readFile((await download.path())!, 'utf8'))
  expect(backup.trip.expenses).toHaveLength(4)
  expect(backup.trip.share_token).toBeUndefined()
})

for (const report of [
  { name: 'expenses', route: `/trips/${tripId}/expenses`, button: 'Export expenses', item: 'PDF report' },
  { name: 'member-balances', route: `/trips/${tripId}/members`, button: 'Export member balances as PDF' },
  { name: 'member-statement', route: `/trips/${tripId}/members/${sampleTrip.trip_members[0]!.id}`, button: 'Export PDF' },
]) {
  test(`${report.name} PDF downloads`, async ({ page }) => {
    await setup(page)
    await page.goto(report.route)
    await page.getByRole('button', { name: report.button, exact: true }).click()
    if (report.item) await page.getByRole('menuitem', { name: report.item }).click()
    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download PDF', exact: true }).click()
    const download = await downloadPromise
    const contents = await readFile((await download.path())!)
    expect(contents.subarray(0, 5).toString()).toBe('%PDF-')
    expect(download.suggestedFilename()).toMatch(/\.pdf$/)
    await expect(page.getByRole('dialog')).not.toBeVisible()
    if (process.env.CAPTURE_PDFS) {
      await mkdir('output/pdf', { recursive: true })
      await writeFile(`output/pdf/${report.name}.pdf`, contents)
    }
  })
}

test('PDF font download failure can be retried', async ({ page }) => {
  await setup(page)
  await page.route('**/fonts/*.ttf', route => route.fulfill({ status: 503, body: '' }))
  await page.goto(`/trips/${tripId}/expenses`)
  await page.getByRole('button', { name: 'Export expenses' }).click()
  await page.getByRole('menuitem', { name: 'PDF report' }).click()
  await page.getByRole('button', { name: 'Download PDF' }).click()
  await expect(page.getByRole('alert')).toContainText('PDF fonts could not load')
  await page.unroute('**/fonts/*.ttf')
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download PDF' }).click()
  expect((await downloadPromise).suggestedFilename()).toMatch(/\.pdf$/)
})

test('PDF handles long names, multi-page rows and filtered totals', async ({ page }) => {
  await setup(page)
  await page.goto(`/trips/${tripId}/expenses`)
  await expect(page.getByRole('heading', { name: 'Expenses', exact: true })).toBeVisible()
  const result = await page.evaluate(async trip => {
    const modulePath = '/src/lib/pdf.ts'
    const { buildExpensesPDF, buildMemberPDF } = await import(/* @vite-ignore */ modulePath)
    trip.name = 'A long weekend with friends along the beautiful Konkan coast and beyond'
    trip.trip_members[0]!.name = 'Alexandra Marie Fernández-Silva'
    const expenses = Array.from({ length: 35 }, (_, index) => ({ ...trip.expenses[0]!, id: `test-${index}`, title: `Expense ${index + 1}: shared beachside accommodation`, note: 'A detailed note for the group. '.repeat(20) }))
    const doc = await buildExpensesPDF({ ...trip, expenses }, expenses)
    const filtered = await buildExpensesPDF(trip, [trip.expenses[1]!])
    // Include an expense paid by this member even when none of its cost is assigned to them.
    const payerOnly = { ...trip.expenses[0]!, expense_splits: trip.expenses[0]!.expense_splits.slice(1) }
    const statement = await buildMemberPDF({ ...trip, expenses: [payerOnly], fund_transactions: [] }, trip.trip_members[0]!, 'ACTUAL')
    // Someone who bought with given money, and has no share: the table of given money is the last one.
    const buyer = trip.trip_members[0]!.id
    const holder = await buildMemberPDF({
      ...trip, fund_transactions: [], expenses: [{ ...payerOnly, payment_source: 'TRIP_WALLET', cash_member_id: buyer, expense_payers: [] }],
      cash_handovers: [{ id: 'given', trip_id: trip.id, member_id: buyer, type: 'GIVE', amount_paise: 2000000, note: '', occurred_at: '2026-01-01T05:00:00Z' }],
    }, trip.trip_members[0]!, 'ACTUAL')
    return {
      given: holder.lastAutoTable.body.map((row: { cells: Record<string, { text: string[] }> }) => [2, 3].map(cell => row.cells[cell]!.text.join(' '))),
      pages: doc.getNumberOfPages(), report: doc.output('datauristring').split(',')[1],
      rows: filtered.lastAutoTable.body.map((row: { cells: Record<string, { text: string[] }> }) => row.cells[1]!.text.join(' ')),
      memberRows: statement.lastAutoTable.body.length,
    }
  }, structuredClone(sampleTrip))
  expect(result.pages).toBeGreaterThan(2)
  expect(result.rows).toHaveLength(1)
  expect(result.rows[0]).toContain('Sunset dinner')
  expect(result.memberRows).toBe(1)
  expect(result.given).toEqual([['+₹20,000.00', '₹20,000.00'], ['-₹12,000.00', '₹8,000.00']])
  if (process.env.CAPTURE_PDFS) {
    await mkdir('tmp/pdfs', { recursive: true })
    await writeFile('tmp/pdfs/stress.pdf', Buffer.from(result.report, 'base64'))
  }
})

test('the shared link shows only the expenses, until an admin turns on the split', async ({ page }) => {
  const { trip } = await setup(page, false)
  await page.goto('/shared/goa/sample-share-token')
  await expect(page.getByRole('heading', { name: sampleTrip.name })).toBeVisible()
  const main = page.locator('body')
  await expect(main).toContainText('Beachside villa')
  await expect(main).toContainText('Two nights near the beach')
  await expect(main).toContainText('Paid by Aarav')
  // Nothing about what one person has to pay, and nothing to open that would show it.
  await expect(page.getByText(/Members|Per person|Expected each|split by|Owes|Gets back|'s share/i)).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Beachside villa/ })).toHaveCount(0)
  await page.getByText('Categories', { exact: true }).click()
  await expect(page.getByRole('region', { name: 'Categories' })).toContainText('1 expense')
  await expect(page.getByText(/per person/)).toHaveCount(0)

  trip.share_show_split = true
  await page.reload()
  await page.getByText('Members (4)').click()
  await expect(page.getByRole('button', { name: /^Maya/ })).toBeVisible()
  await expect(page.getByText('Per person', { exact: true })).toBeVisible()
})

test('the split on the shared link is turned on in the share window', async ({ page }) => {
  const { writes } = await setup(page)
  await page.goto(`/trips/${tripId}`)
  await page.getByRole('button', { name: 'Share', exact: true }).click()
  const dialog = page.getByRole('dialog')
  const split = dialog.getByRole('switch', { name: 'Show the split' })
  await expect(split).not.toBeChecked()
  await expect(dialog).toContainText('but not what each person has to pay')
  await split.click()
  await expect(split).toBeChecked()
  await expect(dialog).toContainText('and what each person has to pay')
  expect(writes.at(-1)).toEqual({ share_show_split: true })
})

test('shared trip shows paid balances and offers no write actions', async ({ page }) => {
  await setup(page, false)
  await page.goto('/shared/goa/sample-share-token')
  await expect(page.getByRole('heading', { name: sampleTrip.name })).toBeVisible()
  await expect(page.getByText('₹4,300', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /delete|edit|add expense/i })).toHaveCount(0)
})

test('mobile expenses fit the viewport and expand with the keyboard', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`/trips/${tripId}/expenses`)
  const detail = page.getByRole('button', { name: 'Details for Sunset dinner' })
  await detail.focus()
  await page.keyboard.press('Enter')
  await expect(detail).toHaveAttribute('aria-expanded', 'true')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test('capture documentation screenshots', async ({ page }) => {
  test.skip(!process.env.CAPTURE_SCREENSHOTS, 'Run pnpm screenshots to refresh the README images')
  await setup(page)
  await mkdir('docs/screenshots', { recursive: true })
  const prepareShot = async () => {
    await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' })
    await page.evaluate(async () => {
      await document.fonts.ready
      document.querySelectorAll('main .overflow-y-auto').forEach(element => element.scrollTo(0, 0))
    })
  }
  const shots = [
    ['dashboard', `/trips/${tripId}`, sampleTrip.name],
    ['expenses', `/trips/${tripId}/expenses`, 'Expenses'],
  ]
  for (const [name, url, title] of shots) {
    await page.goto(url!)
    await expect(page.getByRole('heading', { name: title!, exact: true })).toBeVisible()
    await prepareShot()
    await page.screenshot({ path: `docs/screenshots/${name}.png`, animations: 'disabled' })
  }
  await page.evaluate(() => { document.documentElement.classList.add('light'); document.documentElement.classList.remove('dark') })
  await prepareShot()
  await page.screenshot({ path: 'docs/screenshots/expenses-light.png', animations: 'disabled' })
  await page.evaluate(() => { document.documentElement.classList.add('dark'); document.documentElement.classList.remove('light') })
  // Phones show this one before installing the app.
  await mkdir('public/screenshots', { recursive: true })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`/trips/${tripId}`)
  await expect(page.getByRole('heading', { name: sampleTrip.name })).toBeVisible()
  await prepareShot()
  await page.screenshot({ path: 'public/screenshots/desktop.png', animations: 'disabled' })
})

test('capture phone screenshots', async ({ browser, baseURL }) => {
  test.skip(!process.env.CAPTURE_SCREENSHOTS, 'Run pnpm screenshots to refresh the README images')
  await mkdir('public/screenshots', { recursive: true })
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, timezoneId: 'Asia/Kolkata', reducedMotion: 'reduce' })
  const page = await context.newPage()
  await setup(page)
  const shot = (path: string) => page.screenshot({ path, animations: 'disabled' })
  await page.goto(`/trips/${tripId}`)
  await expect(page.getByRole('heading', { name: 'Who owes what' })).toBeVisible()
  await shot('public/screenshots/home.png')
  await shot('docs/screenshots/mobile-home.png')
  await page.goto(`/trips/${tripId}/expenses`)
  await expect(page.getByText('4 of 4 expenses')).toBeVisible()
  await shot('public/screenshots/expenses.png')
  await page.goto(`/trips/${tripId}/expenses/new`)
  await page.getByLabel('Total Amount').fill('2400')
  await page.getByLabel('Description').fill('Lunch by the beach')
  await page.getByLabel('Category').selectOption({ label: 'Food' })
  await shot('public/screenshots/add-expense.png')
  await shot('docs/screenshots/mobile-add.png')
  await page.goto(`/trips/${tripId}/funds`)
  await expect(page.getByRole('heading', { name: 'Shared wallet' })).toBeVisible()
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Add money' }).click()
  await page.getByLabel('Member').selectOption({ label: 'Neha' })
  await page.getByLabel('Amount (₹)').fill('750')
  await page.getByRole('dialog').getByRole('button', { name: 'Add money' }).click()
  await expect(page.getByText('+₹750')).toBeVisible()
  await expect(page.locator('[data-sileo-toast]')).toHaveCount(0)
  await shot('docs/screenshots/mobile-offline.png')
  await context.close()
})
