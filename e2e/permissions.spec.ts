import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { PRESETS } from '../src/lib/permissions'
import { sampleTrip, tripId } from './fixtures'
import { setup } from './mock-app'

const preset = (id: string) => [...PRESETS.find(item => item.id === id)!.permissions]
const [own, other] = sampleTrip.expenses as [typeof sampleTrip.expenses[0], typeof sampleTrip.expenses[0]]

async function audit(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
  expect(violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(node => node.target) }))).toEqual([])
}

test('the owner picks a preset for a new admin, then changes single permissions', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  const { writes } = await setup(page)
  await page.goto(`/trips/${tripId}/settings`)
  await page.getByRole('button', { name: 'Add admin' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add an admin' })
  await expect(dialog.getByRole('radio', { name: 'Expenses only', exact: false }).first()).toBeChecked()
  await dialog.getByLabel('Email address').fill('asha@example.test')
  await dialog.getByText('Own expenses only', { exact: true }).click()
  await audit(page)
  await dialog.getByRole('button', { name: 'Add admin' }).click()
  await expect(dialog).toHaveCount(0)
  expect(writes.at(-1)).toMatchObject({ p_email: 'asha@example.test', p_permissions: ['expenses.add', 'expenses.edit_own', 'expenses.delete_own'] })
  await expect(page.getByText('Own expenses only · Admin since')).toBeVisible()

  await page.getByRole('button', { name: 'Change access for asha@example.test' }).click()
  const change = page.getByRole('dialog', { name: 'Change access' })
  await expect(change.getByRole('radio', { name: 'Own expenses only' })).toBeChecked()
  await change.getByRole('button', { name: 'Choose exactly' }).click()
  await expect(change.getByRole('group', { name: 'Expenses', exact: true }).getByLabel('Edit')).toHaveValue('own')
  await change.getByRole('group', { name: 'Expenses', exact: true }).getByLabel('Delete').selectOption('No')
  await change.getByRole('group', { name: 'Event settings' }).getByRole('checkbox').check()
  await expect(change.getByRole('radio', { checked: true })).toHaveCount(0)
  await expect(change.getByRole('button', { name: 'Choose exactly · Custom' })).toBeVisible()
  await audit(page)
  expect(await change.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
  await change.getByRole('button', { name: 'Save access' }).click()
  await expect(change).toHaveCount(0)
  expect(writes.at(-1)).toEqual({ permissions: ['expenses.add', 'expenses.edit_own', 'settings'] })
  await expect(page.getByText('Custom: Expenses (add, edit own); Event settings · Admin since')).toBeVisible()
})

test('own expenses only: change what they added, nothing else', async ({ page }) => {
  await setup(page, true, { access: preset('own') })
  await page.goto(`/trips/${tripId}/expenses`)
  await expect(page.getByRole('link', { name: 'Add expense' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Manage Categories' })).toHaveCount(0)
  await page.getByRole('button', { name: `Details for ${own.title}` }).click()
  await expect(page.getByRole('link', { name: 'Edit', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Delete', exact: true })).toBeVisible()
  await page.getByRole('button', { name: `Details for ${other.title}` }).click()
  await expect(page.getByRole('link', { name: 'History' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Edit', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0)

  await page.goto(`/trips/${tripId}/expenses/${other.id}/edit`)
  await expect(page.getByRole('heading', { name: 'You cannot edit this expense' })).toBeVisible()
  await audit(page)
  await page.getByRole('link', { name: 'Back to expenses' }).click()
  await expect(page.getByRole('heading', { name: 'Expenses', exact: true })).toBeVisible()
})

test('expenses only: any expense, but not members, wallet, settings or sharing', async ({ page }) => {
  const { requests } = await setup(page, true, { access: preset('expenses') })
  await page.goto(`/trips/${tripId}/expenses`)
  await page.getByRole('button', { name: `Details for ${other.title}` }).click()
  await expect(page.getByRole('link', { name: 'Edit', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Delete', exact: true })).toBeVisible()

  await page.goto(`/trips/${tripId}/members`)
  await expect(page.getByRole('button', { name: 'Copy message' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add member' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Manage member groups' })).toHaveCount(0)
  await page.goto(`/trips/${tripId}/members/${sampleTrip.trip_members[0]!.id}`)
  await expect(page.getByRole('button', { name: 'Export PDF' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Member actions' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Withdraw' })).toHaveCount(0)
  await page.goto(`/trips/${tripId}/funds`)
  await expect(page.getByRole('heading', { name: 'Shared wallet' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Add|Withdraw/ })).toHaveCount(0)

  await page.goto(`/trips/${tripId}/settings`)
  await expect(page.getByText('Some settings are locked for you.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Edit event' })).toBeDisabled()
  await expect(page.getByRole('switch', { name: 'Include estimates per person' })).toBeDisabled()
  await expect(page.getByRole('radio', { name: 'Exact' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Fix rounding' })).toBeEnabled()
  await expect(page.getByText('Expenses only · Admin since')).toBeVisible()
  await expect(page.getByRole('button', { name: /Change access|Add admin|Remove admin/ })).toHaveCount(0)
  await audit(page)
  await page.getByRole('button', { name: 'View link' }).click()
  await expect(page.getByRole('switch', { name: 'Shared link' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Copy', exact: true })).toBeVisible()
  await expect(page.getByLabel('Sharing PIN (optional)')).toHaveCount(0)
  await audit(page)
  expect(requests.filter(request => /PATCH|DELETE/.test(request))).toEqual([])
})

test('view only: everything is visible and nothing can be changed', async ({ page }) => {
  await setup(page, true, { access: [] })
  await page.goto(`/trips/${tripId}`)
  await expect(page.getByRole('heading', { name: sampleTrip.name })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Event actions' })).toHaveCount(0)
  await expect(page.getByRole('main').getByRole('link', { name: 'Add', exact: true })).toHaveCount(0)
  await audit(page)
  await page.goto(`/trips/${tripId}/expenses`)
  await expect(page.getByRole('button', { name: `Details for ${own.title}` })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Add expense' })).toHaveCount(0)
  await page.goto(`/trips/${tripId}/expenses/new`)
  await expect(page.getByRole('heading', { name: 'You cannot add expenses' })).toBeVisible()
})

test('a co-admin with full access edits the event but is not offered to delete it', async ({ page }) => {
  await setup(page, true, { access: preset('full') })
  await page.goto(`/trips/${tripId}`)
  await page.getByRole('button', { name: 'Event actions' }).click()
  await expect(page.getByRole('menuitem', { name: 'Edit event' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: /Delete event/ })).toHaveCount(0)
})
