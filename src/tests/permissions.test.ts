import { describe, expect, it } from 'vitest'
import { describeActivity, type ActivityLog } from '@/lib/activity'
import { ACCESS_AREAS, PERMISSIONS, PRESETS, describeAccess, matchPreset, tidyAccess, tripAccess } from '@/lib/permissions'

const me = 'me'
const mine = { created_by: me }
const theirs = { created_by: 'someone-else' }
const coAdmin = (permissions?: string[]) => tripAccess({ owner_id: 'owner', trip_admins: [{ user_id: me, permissions }] }, me)

describe('access presets', () => {
  it('each preset is recognised as itself, in any order', () => {
    for (const preset of PRESETS) expect(matchPreset([...preset.permissions].reverse())?.id).toBe(preset.id)
  })

  it('co-admins from before permissions, who hold every key, show as full access', () => {
    expect(describeAccess(PERMISSIONS)).toBe('Full access')
  })

  it('names what a custom choice allows', () => {
    expect(matchPreset(['settings'])).toBeUndefined()
    expect(describeAccess(['settings'])).toBe('Custom: Event settings')
    expect(describeAccess(['wallet.add', 'expenses.add', 'expenses.edit_own'])).toBe('Custom: Expenses (add, edit own); Shared wallet (add money)')
    expect(describeAccess(['wallet.withdraw'])).toBe('Custom: Shared wallet (give money)')
  })

  it('drops "own" when everything is allowed, and anything unknown', () => {
    expect(tidyAccess(['sharing', 'expenses.edit_own', 'expenses.edit', 'made.up'])).toEqual(['expenses.edit', 'sharing'])
  })

  it('every permission can be chosen on the screen', () => {
    const shown = ACCESS_AREAS.flatMap(area => area.actions.flatMap(action => action.own ? [action.key, action.own] : [action.key]))
    expect([...shown].sort()).toEqual([...PERMISSIONS].sort())
  })
})

describe('what a person may change', () => {
  it('the owner may do everything', () => {
    const access = tripAccess({ owner_id: me, trip_admins: [] }, me)
    expect(access.isOwner).toBe(true)
    expect(PERMISSIONS.every(access.can)).toBe(true)
    expect(access.canDeleteExpense(theirs)).toBe(true)
  })

  it('"own" covers only the expenses this person added', () => {
    const access = coAdmin(['expenses.add', 'expenses.edit_own', 'expenses.delete_own'])
    expect([access.canEditExpense(mine), access.canDeleteExpense(mine)]).toEqual([true, true])
    expect([access.canEditExpense(theirs), access.canDeleteExpense(theirs)]).toEqual([false, false])
    expect(access.can('members.add')).toBe(false)
  })

  it('edit and delete are separate', () => {
    const access = coAdmin(['expenses.edit', 'expenses.delete_own'])
    expect(access.canEditExpense(theirs)).toBe(true)
    expect(access.canDeleteExpense(theirs)).toBe(false)
    expect(access.canDeleteExpense(mine)).toBe(true)
  })

  it('an empty list allows nothing', () => {
    const access = coAdmin([])
    expect(PERMISSIONS.some(access.can)).toBe(false)
    expect(access.canEditExpense(mine)).toBe(false)
  })

  it('a saved copy without permissions leaves the decision to the server', () => {
    expect(coAdmin(undefined).can('settings')).toBe(true)
    const older = tripAccess({ owner_id: 'owner' }, me)
    expect(older.can('settings')).toBe(true)
    expect(older.isOwner).toBe(false)
  })

  it('someone who is not in the list may change nothing', () => {
    expect(tripAccess({ owner_id: 'owner', trip_admins: [] }, me).can('expenses.add')).toBe(false)
  })
})

it('history shows how access changed', () => {
  const log: ActivityLog = {
    id: '1', trip_id: 't', actor_user_id: 'owner', actor_email: 'owner@example.test', entity_type: 'ADMIN', entity_id: me, action: 'UPDATE', created_at: '2026-12-27T10:00:00Z',
    before_data: { email: 'asha@example.test', permissions: [...PERMISSIONS] }, after_data: { email: 'asha@example.test', permissions: [] },
  }
  const { verb, subject, changes } = describeActivity(log)
  expect([verb, subject]).toEqual(['changed co-admin', 'asha@example.test'])
  expect(changes).toEqual([{ label: 'Access', from: 'Full access', to: 'View only' }])
})
