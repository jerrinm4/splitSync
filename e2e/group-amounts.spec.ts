import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { tripId } from './fixtures'
import { setup } from './mock-app'

const stamp = '2026-12-01T09:00:00Z'
const groupId = (index: number) => `80000000-0000-4000-8000-00000000000${index}`
const phone = { width: 360, height: 780 }

/** A party with two groups: Aarav drinks, Maya does not, and Neha and Rohan are in no group. */
async function party(page: Page, options: Parameters<typeof setup>[2] = {}) {
  await page.setViewportSize(phone)
  const app = await setup(page, true, options)
  const { trip } = app
  const [aarav, maya] = trip.trip_members.map(member => member.id)
  trip.expenses = []
  trip.fund_transactions = trip.fund_transactions.filter(fund => fund.member_id === aarav && fund.transaction_type === 'ADD').map(fund => ({ ...fund, amount_paise: 50000 }))
  trip.per_head_paise = 30000
  trip.trip_member_groups = [['With alcohol', 120000, aarav], ['Without alcohol', 50000, maya]].map(([name, amount, member], index) => ({
    id: groupId(index + 1), trip_id: tripId, name: String(name), amount_paise: Number(amount), member_ids: [String(member)], created_at: stamp, updated_at: stamp,
  }))
  return app
}

async function expectAccessible(page: Page) {
  for (const mode of ['dark', 'light']) {
    await page.evaluate(theme => { document.documentElement.classList.toggle('dark', theme === 'dark'); document.documentElement.classList.toggle('light', theme === 'light') }, mode)
    await page.waitForTimeout(300)
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
    expect(violations.map(({ id, nodes }) => [mode, id, nodes.map(node => node.target)])).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), `${mode} fits the screen`).toBe(true)
  }
}

test('a new event can start with groups and an amount for each person', async ({ page }) => {
  await page.setViewportSize(phone)
  const { writes } = await setup(page, true, { empty: true })
  await page.goto('/trips/new')
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('New Year party')
  await page.getByLabel('Everyone (₹)').fill('500')
  await page.getByRole('button', { name: 'Add group' }).click()
  await page.getByRole('button', { name: 'Add group' }).click()
  const first = page.getByRole('group', { name: 'Group 1' })
  const second = page.getByRole('group', { name: 'Group 2' })
  await first.getByLabel('Amount (₹)').fill('1200')
  await second.getByLabel('Group name').fill('Car')
  await expect(page.getByLabel('Everyone else (₹)')).toHaveValue('500')
  await page.getByRole('button', { name: 'Create event' }).click()
  await expect(first.getByText('Enter a group name')).toBeVisible()
  expect(writes).toEqual([])
  await expectAccessible(page)

  await first.getByLabel('Group name').fill('With alcohol')
  await page.getByRole('button', { name: 'Create event' }).click()
  await expect(page.getByRole('heading', { name: 'Amount per head' })).toBeVisible()
  await expect.poll(() => writes.length).toBe(3)
  expect(writes[0]).toMatchObject({ name: 'New Year party', per_head_paise: 50000 })
  expect(writes.slice(1).map(({ name, amount_paise, trip_id }) => [name, amount_paise, trip_id])).toEqual([['With alcohol', 120000, writes[0]!.id], ['Car', null, writes[0]!.id]])
  const card = page.getByRole('region', { name: 'Amount per head' })
  await expect(card.getByText('With alcohol')).toBeVisible()
  await expect(card.getByText('Car')).toHaveCount(0)
  await expect(card.getByText('Add people in Members')).toBeVisible()
})

test('a new event without amounts looks the same as before', async ({ page }) => {
  await page.setViewportSize(phone)
  const { writes } = await setup(page)
  await page.goto('/trips/new')
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Simple party')
  await page.getByRole('button', { name: 'Add group' }).click()
  await page.getByRole('button', { name: 'Remove group 1' }).click()
  await page.getByRole('button', { name: 'Create event' }).click()
  await expect(page.getByText('Wallet balance')).toBeVisible()
  // The event is on the screen before the server has it.
  await expect.poll(() => writes).toEqual([expect.objectContaining({ name: 'Simple party', per_head_paise: null })])
  await expect(page.getByRole('heading', { name: 'Amount per head' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Members', exact: true }).first().click()
  await page.getByRole('button', { name: 'Add member' }).click()
  await page.getByLabel('Name', { exact: true }).fill('Zoya')
  await page.getByRole('button', { name: 'Add Zoya' }).click()
  await expect(page.getByRole('link', { name: /Zoya/ })).toBeVisible()
  await expect(page.getByText(/^Expected ₹/)).toHaveCount(0)
})

test('the event and members pages show what is expected, paid and left', async ({ page }) => {
  await party(page)
  await page.goto(`/trips/${tripId}`)
  const card = page.getByRole('region', { name: 'Amount per head' })
  // 1,200 + 500 + 300 + 300, and Aarav has put in 500.
  await expect(card).toContainText('₹500 of ₹2,300 · ₹1,800 left')
  await expect(card.getByRole('listitem').filter({ hasText: 'With alcohol' }).first()).toContainText('₹1,200 × 1 person')
  await expect(card.getByRole('listitem').filter({ hasText: 'Everyone else' })).toContainText('₹300 × 2 people')
  await expectAccessible(page)
  await card.getByRole('link', { name: 'See who has paid' }).click()
  const person = (name: string) => page.getByRole('main').getByRole('listitem').filter({ hasText: name })
  for (const text of ['With alcohol', 'Expected ₹1,200', 'Paid ₹500', 'Left ₹700']) await expect(person('Aarav').getByText(text, { exact: true })).toBeVisible()
  await expect(person('Rohan').getByText('Left ₹300', { exact: true })).toBeVisible()
  await expectAccessible(page)
})

test('new people join a group, and moving someone leaves only one amount', async ({ page }) => {
  const { trip } = await party(page)
  const [aarav, maya] = trip.trip_members.map(member => member.id)
  const members = (index: number) => trip.trip_member_groups[index]!.member_ids
  await page.goto(`/trips/${tripId}/members`)
  await page.getByRole('button', { name: 'Add member' }).click()
  await page.getByLabel('Name', { exact: true }).fill('Kiran')
  await page.getByLabel('Group (Optional)').selectOption({ label: 'With alcohol · ₹1,200' })
  await page.getByRole('button', { name: 'Add Kiran' }).click()
  await expect(page.getByRole('main').getByRole('listitem').filter({ hasText: 'Kiran' }).getByText('Left ₹1,200', { exact: true })).toBeVisible()
  await expect.poll(() => members(0).length).toBe(2)
  expect(members(0)[0]).toBe(aarav)

  await page.getByRole('button', { name: 'Manage member groups' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('2 members · ₹1,200 per head')).toBeVisible()
  await dialog.getByRole('button', { name: 'Edit group Without alcohol' }).click()
  await expect(dialog.getByLabel('Amount per head (₹, optional)')).toHaveValue('500')
  await expect(dialog.getByText('Now in With alcohol')).toHaveCount(2)
  await expectAccessible(page)
  await dialog.getByRole('checkbox', { name: /Aarav/ }).click()
  await dialog.getByRole('button', { name: 'Save Changes' }).click()
  await expect(page.getByText('1 person moved here from another group.', { exact: true })).toBeVisible()
  await expect.poll(() => [members(0).includes(aarav!), members(1)]).toEqual([false, [maya, aarav]])
})

test('a co-admin who can only add people cannot take someone out of another group', async ({ page }) => {
  await party(page, { access: ['members.add'] })
  await page.goto(`/trips/${tripId}/members`)
  await page.getByRole('button', { name: 'Manage member groups' }).click()
  const dialog = page.getByRole('dialog')
  const aarav = dialog.getByRole('checkbox', { name: /Aarav/ })
  await expect(aarav).toBeEnabled()
  await dialog.getByLabel('Amount per head (₹, optional)').fill('900')
  await expect(aarav).toBeDisabled()
  await expect(dialog.getByRole('checkbox', { name: /Neha/ })).toBeEnabled()
})

test('the wallet fills in what is left, and the reminder lists part-paid people', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { Object.assign(window, { copied: text }) } } })
  })
  const { trip, writes } = await party(page)
  await page.goto(`/trips/${tripId}/members`)
  await page.getByRole('button', { name: 'Copy message' }).click()
  await page.getByRole('dialog').getByText('Payments', { exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Not paid yet' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Copy', exact: true }).click()
  const copied = () => page.evaluate(() => ((window as unknown as { copied?: string }).copied || '').replace(/\u00a0/g, ' '))
  await expect.poll(copied).toContain('1. Aarav - ₹500, ₹700 left 🚨')
  expect(await copied()).toContain('Paid so far: 0 of 4')

  await page.goto(`/trips/${tripId}/funds`)
  await page.getByRole('button', { name: 'Add money', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Member').selectOption(trip.trip_members[0]!.id)
  await dialog.getByRole('button', { name: 'Fill ₹700 left' }).click()
  await expect(dialog.getByLabel('Amount (₹)')).toHaveValue('700')
  await dialog.getByRole('button', { name: 'Add money' }).click()
  await expect.poll(() => writes.at(-1)).toMatchObject({ p_member_id: trip.trip_members[0]!.id, p_amount_paise: 70000 })
  await page.goto(`/trips/${tripId}/members/${trip.trip_members[0]!.id}`)
  await expect(page.getByText('Fully paid')).toBeVisible()
})

test('the amount for everyone else can be changed and cleared', async ({ page }) => {
  const { writes } = await party(page)
  await page.goto(`/trips/${tripId}`)
  const edit = async (value: string) => {
    await page.getByRole('button', { name: 'Event actions' }).click()
    await page.getByRole('menuitem', { name: 'Edit event' }).click()
    await page.getByLabel('Amount for everyone else (₹, optional)').fill(value)
    await page.getByRole('button', { name: 'Save changes' }).click()
  }
  await edit('0')
  await expect(page.getByRole('alert')).toHaveText('Enter an amount above 0, or leave it empty.')
  await page.keyboard.press('Escape')
  await edit('450.50')
  await expect.poll(() => writes.at(-1)).toMatchObject({ per_head_paise: 45050 })
  await expect(page.getByRole('region', { name: 'Amount per head' })).toContainText('₹450.50 × 2 people')
  await edit('')
  await expect.poll(() => writes.at(-1)).toMatchObject({ per_head_paise: null })
  await expect(page.getByRole('region', { name: 'Amount per head' }).getByText('Everyone else')).toHaveCount(0)
})
