import type { Expense, TripDetails } from '@/types/trip'

/** What the owner can allow a co-admin to change. Same list and order as trip_permission_keys() in the database. */
export const PERMISSIONS = [
  'expenses.add', 'expenses.edit', 'expenses.edit_own', 'expenses.delete', 'expenses.delete_own',
  'members.add', 'members.edit', 'members.delete',
  'categories.add', 'categories.edit', 'categories.delete',
  'wallet.add', 'wallet.withdraw', 'settings', 'sharing',
] as const
export type Permission = typeof PERMISSIONS[number]

export interface AccessPreset { id: string; label: string; help: string; permissions: Permission[] }

const ALL_EXPENSES: Permission[] = ['expenses.add', 'expenses.edit', 'expenses.delete']

export const PRESETS: AccessPreset[] = [
  { id: 'full', label: 'Full access', help: 'Everything a co-admin can do.', permissions: PERMISSIONS.filter(key => !key.endsWith('_own')) },
  {
    id: 'money', label: 'Expenses and wallet', help: 'All expenses, categories and wallet money.',
    permissions: [...ALL_EXPENSES, 'categories.add', 'categories.edit', 'categories.delete', 'wallet.add', 'wallet.withdraw'],
  },
  { id: 'expenses', label: 'Expenses only', help: 'Add, edit and delete any expense.', permissions: ALL_EXPENSES },
  { id: 'own', label: 'Own expenses only', help: 'Add expenses, and change only those.', permissions: ['expenses.add', 'expenses.edit_own', 'expenses.delete_own'] },
  { id: 'people', label: 'People and settings', help: 'People, groups, settings and the shared link.', permissions: ['members.add', 'members.edit', 'members.delete', 'settings', 'sharing'] },
  { id: 'view', label: 'View only', help: 'See everything, change nothing.', permissions: [] },
]
export const DEFAULT_ACCESS = PRESETS.find(preset => preset.id === 'expenses')!.permissions

/** `own` is the narrower version of `key`: only the expenses this person added. */
export interface AccessAction { label: string; key: Permission; own?: Permission }
export interface AccessArea { label: string; help?: string; actions: AccessAction[] }

export const ACCESS_AREAS: AccessArea[] = [
  {
    label: 'Expenses', actions: [
      { label: 'Add', key: 'expenses.add' },
      { label: 'Edit', key: 'expenses.edit', own: 'expenses.edit_own' },
      { label: 'Delete', key: 'expenses.delete', own: 'expenses.delete_own' },
    ],
  },
  { label: 'People and groups', actions: [{ label: 'Add', key: 'members.add' }, { label: 'Edit', key: 'members.edit' }, { label: 'Delete', key: 'members.delete' }] },
  { label: 'Categories and budgets', actions: [{ label: 'Add', key: 'categories.add' }, { label: 'Edit', key: 'categories.edit' }, { label: 'Delete', key: 'categories.delete' }] },
  { label: 'Shared wallet', help: 'Give money is for buying things and for giving back. Add money also allows taking money back.', actions: [{ label: 'Add money', key: 'wallet.add' }, { label: 'Give money', key: 'wallet.withdraw' }] },
  { label: 'Event settings', help: 'Name, type, note, rounding, estimates and closing the event', actions: [{ label: 'Can change', key: 'settings' }] },
  { label: 'Shared link and PIN', actions: [{ label: 'Can change', key: 'sharing' }] },
]

/** Known permissions in a fixed order, without an "own" one that the full one already covers. */
export const tidyAccess = (permissions: readonly string[]): Permission[] =>
  PERMISSIONS.filter(key => permissions.includes(key) && !(key.endsWith('_own') && permissions.includes(key.slice(0, -'_own'.length))))

export function matchPreset(permissions: readonly string[]): AccessPreset | undefined {
  const wanted = tidyAccess(permissions).join()
  return PRESETS.find(preset => tidyAccess(preset.permissions).join() === wanted)
}

/** A preset's name, or everything a custom choice allows. */
export function describeAccess(permissions: readonly string[]): string {
  const preset = matchPreset(permissions)
  if (preset) return preset.label
  const areas = ACCESS_AREAS.flatMap(({ label, actions }) => {
    const allowed = actions.flatMap(action => permissions.includes(action.key) ? [action.label.toLowerCase()]
      : action.own && permissions.includes(action.own) ? [`${action.label.toLowerCase()} own`] : [])
    return !allowed.length ? [] : [actions.length === 1 ? label : `${label} (${allowed.join(', ')})`]
  })
  return `Custom: ${areas.join('; ')}`
}

export interface TripAccess {
  isOwner: boolean
  /** The event is closed, so nobody can change an expense or sponsor money, whatever they are allowed to do. */
  closed: boolean
  can: (permission: Permission) => boolean
  canEditExpense: (expense: Pick<Expense, 'created_by'>) => boolean
  canDeleteExpense: (expense: Pick<Expense, 'created_by'>) => boolean
}

/**
 * What this person may change, used to decide which buttons to show. The database makes the real decision,
 * so when a saved copy does not say (it is from before permissions existed), the buttons are shown.
 */
export function tripAccess(trip: Pick<TripDetails, 'owner_id' | 'trip_admins' | 'closed_at'> | null | undefined, userId: string | null): TripAccess {
  const isOwner = !!trip && !!userId && trip.owner_id === userId
  const own = trip?.trip_admins?.find(admin => admin.user_id === userId)
  const known = !!own?.permissions || (!!trip?.trip_admins && !own)
  const closed = !!trip?.closed_at
  const can = (permission: Permission) => !(closed && permission.startsWith('expenses.')) && (isOwner || !known || !!own?.permissions?.includes(permission))
  const canChange = (action: 'edit' | 'delete', createdBy: string) =>
    can(`expenses.${action}`) || (createdBy === userId && can(`expenses.${action}_own`))
  return {
    isOwner, closed, can,
    canEditExpense: expense => canChange('edit', expense.created_by),
    canDeleteExpense: expense => canChange('delete', expense.created_by),
  }
}
