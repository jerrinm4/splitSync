import { eventKind } from '@/lib/event-kinds'
import { format } from 'date-fns'
import { fromDateOnly } from '@/lib/dates'
import { formatMoney } from '@/lib/money'
import { describeAccess } from '@/lib/permissions'
import type { TripDetails } from '@/types/trip'

type Values = Record<string, any>
type Share = { member_id: string; name?: string | null; amount_paise: number; given_paise?: number }

export interface ActivityLog {
  id: string
  trip_id: string
  actor_user_id: string
  actor_email: string
  actor_name?: string | null
  entity_type: string
  entity_id: string
  action: string
  before_data: Values | null
  after_data: Values | null
  created_at: string
}

export type ActivityKind = 'ADDED' | 'CHANGED' | 'DELETED'
export interface ActivityChange { label: string; from: string; to: string }
export interface ActivityDetail { label: string; value: string }
export interface ActivityDescription {
  kind: ActivityKind
  verb: string
  subject: string
  amount?: string
  changes: ActivityChange[]
  details: ActivityDetail[]
  note?: string
}

const EMPTY = 'None'
const TYPE_LABELS: Record<string, string> = {
  EXPENSE: 'Expense', FUND_TRANSACTION: 'Wallet', CASH: 'Money given', MEMBER: 'Member', CATEGORY: 'Category', GROUP: 'Group', TRIP: 'Event', ADMIN: 'Co-admin', UPI: 'UPI',
}
export const activityTypeLabel = (type: string) => TYPE_LABELS[type] || type

export const activityActor = (log: ActivityLog, currentUserId?: string) =>
  log.actor_user_id === currentUserId ? 'You' : log.actor_name || log.actor_email

export const activityKind = (log: ActivityLog): ActivityKind =>
  log.action === 'CREATE' || log.action === 'ADD_FUNDS' || log.action === 'GIVE_CASH' ? 'ADDED'
    : log.action === 'DELETE' || log.action === 'VOID' ? 'DELETED' : 'CHANGED'

const yesNo = (value: unknown) => value ? 'On' : 'Off'
const shownText = (value: unknown) => value ? 'Shown' : 'Hidden'
const text = (value: unknown) => value === null || value === undefined || value === '' ? EMPTY : String(value)

/**
 * Entries written before full snapshots existed hold only a title and amount after a change.
 * The state after one edit is the state before the next, so the missing values can be read from there.
 */
export function completeLogs(logs: ActivityLog[], trip?: TripDetails): ActivityLog[] {
  const laterBefore = new Map<string, Values | null>()
  return [...logs].sort((a, b) => b.created_at.localeCompare(a.created_at)).map(log => {
    if (log.entity_type !== 'EXPENSE') return log
    const known = laterBefore.has(log.entity_id)
      ? laterBefore.get(log.entity_id)
      : trip?.expenses.find(expense => expense.id === log.entity_id) as Values | undefined
    laterBefore.set(log.entity_id, log.before_data)
    if (!log.after_data || log.after_data.splits || !known) return log
    return { ...log, after_data: { ...known, ...log.after_data } }
  })
}

interface Context { trip?: TripDetails; currency?: string }

function shares(values: Values, key: 'splits' | 'payers', context: Context): { id: string; name: string; amount: number; given: number }[] | undefined {
  const list = (values[key] || values[key === 'splits' ? 'expense_splits' : 'expense_payers']) as Share[] | undefined
  if (!Array.isArray(list)) return undefined
  return list.map(share => ({
    id: share.member_id, amount: share.amount_paise, given: share.given_paise || 0,
    name: share.name || context.trip?.trip_members.find(member => member.id === share.member_id)?.name || 'Removed member',
  }))
}

function expenseFields(values: Values, context: Context): Record<string, string> {
  const money = (amount: number) => formatMoney(amount, context.currency)
  const fields: Record<string, string> = {}
  if ('title' in values) fields.Title = text(values.title)
  if (values.amount_paise !== undefined) fields.Amount = money(values.amount_paise)
  if (values.expense_date) fields.Date = format(fromDateOnly(values.expense_date), 'MMM d, yyyy')
  if (typeof values.is_paid === 'boolean') fields.Status = values.is_paid ? 'Paid' : 'Estimate'
  if ('category_id' in values) {
    fields.Category = !values.category_id ? EMPTY
      : values.category_name || context.trip?.expense_categories.find(category => category.id === values.category_id)?.name || 'Removed category'
  }
  if (values.payment_source) {
    const payers = shares(values, 'payers', context) || []
    const given = (payer: { given: number }) => payer.given > 0 ? ` (${money(payer.given)} given money)` : ''
    fields['Paid by'] = values.payment_source === 'TRIP_WALLET' ? values.cash_member_name ? `${values.cash_member_name} (given money)` : 'Shared wallet'
      : payers.length > 1 ? payers.map(payer => `${payer.name} ${money(payer.amount)}${given(payer)}`).join(', ')
        : payers[0] ? `${payers[0].name}${given(payers[0])}` : context.trip?.trip_members.find(member => member.id === values.paid_by_member_id)?.name || 'Removed member'
  }
  if (values.split_method) fields.Split = values.split_method === 'EQUAL' ? 'Equal' : 'Custom'
  if ('note' in values) fields.Note = text(values.note)
  if ('receipt_url' in values) fields.Receipt = values.receipt_url ? 'Attached' : EMPTY
  return fields
}

const OTHER_FIELDS: Record<string, Record<string, [string, (value: any, context: Context) => string]>> = {
  FUND_TRANSACTION: {
    member_name: ['Member', text], amount_paise: ['Amount', (value, context) => formatMoney(value, context.currency)], note: ['Note', text],
  },
  CASH: { amount_paise: ['Amount', (value, context) => formatMoney(value, context.currency)] },
  MEMBER: { name: ['Name', text], sponsor_label: ['Sponsor', text], note: ['Note', text], status: ['Status', value => value === 'INACTIVE' ? 'Disabled' : 'Active'] },
  CATEGORY: {
    name: ['Name', text], color: ['Colour', text],
    estimated_amount_paise: ['Budget', (value, context) => value ? formatMoney(value, context.currency) : EMPTY],
  },
  GROUP: { name: ['Name', text], amount_paise: ['Amount per head', (value, context) => value ? formatMoney(value, context.currency) : EMPTY], members: ['Members', value => value?.length ? value.join(', ') : EMPTY] },
  TRIP: {
    kind: ['Type', value => eventKind(value).label], name: ['Name', text], note: ['Note', text], start_date: ['Start date', text], end_date: ['End date', text], status: ['Status', text],
    share_enabled: ['Sharing', yesNo], has_pin: ['Sharing PIN', value => value ? 'Set' : EMPTY], share_show_split: ['Split on the shared link', shownText], share_show_people: ['People on the shared link', shownText], share_show_per_head: ['Amount per head on the shared link', shownText],
    rounding_mode: ['Rounding', value => value === 'FLOOR' ? 'Floor' : value === 'CEIL' ? 'Ceil' : 'Keep paise'],
    per_head_paise: ['Amount per person', (value, context) => value ? formatMoney(value, context.currency) : EMPTY],
    show_estimated_per_head: ['Estimated per head', shownText], closed_at: ['Event', value => value ? 'Closed' : 'Open'],
  },
  ADMIN: { email: ['Email', text], permissions: ['Access', value => Array.isArray(value) ? describeAccess(value) : EMPTY] },
  UPI: {
    enabled: ['Collection', yesNo], upi_id: ['UPI ID', text], payee_name: ['Payee name', text],
    amount_paise: ['Amount', (value, context) => formatMoney(value, context.currency)], note: ['Note', text],
    allow_amount_edit: ['Visitors can edit amount', yesNo], show_qr: ['QR code', yesNo], show_link: ['Pay button', yesNo],
  },
}

function otherFields(type: string, values: Values, context: Context) {
  const fields: Record<string, string> = {}
  for (const [key, [label, show]] of Object.entries(OTHER_FIELDS[type] || {})) {
    if (key in values) fields[label] = show(values[key], context)
  }
  return fields
}

function shareChanges(before: Values, after: Values, context: Context): ActivityChange[] {
  const from = shares(before, 'splits', context)
  const to = shares(after, 'splits', context)
  if (!from || !to) return []
  const names = new Map([...from, ...to].map(share => [share.id, share.name]))
  const amount = (list: typeof from, id: string) => {
    const share = list.find(item => item.id === id)
    return share ? formatMoney(share.amount, context.currency) : 'Not included'
  }
  return [...names].flatMap(([id, name]) => {
    const change = { label: `${name}'s share`, from: amount(from, id), to: amount(to, id) }
    return change.from === change.to ? [] : [change]
  })
}

/** Explains one history entry in words, with the values that were added, changed or removed. */
export function describeActivity(log: ActivityLog, trip?: TripDetails): ActivityDescription {
  const context: Context = { trip, currency: trip?.currency }
  const kind = activityKind(log)
  const before = log.before_data || {}
  const after = log.after_data || {}
  const isExpense = log.entity_type === 'EXPENSE'
  const show = (values: Values) => isExpense ? expenseFields(values, context) : otherFields(log.entity_type, values, context)
  const current = kind === 'DELETED' && log.before_data ? before : after
  const currentFields = show(current)

  if (log.entity_type === 'FUND_TRANSACTION') {
    const member = current.member_name || trip?.trip_members.find(item => item.id === (current.member_id
      || trip.fund_transactions.find(fund => fund.id === log.entity_id)?.member_id))?.name
    return {
      kind: log.action === 'REMOVE_FUNDS' ? 'DELETED' : kind,
      verb: log.action === 'ADD_FUNDS' ? 'added to the wallet' : log.action === 'REMOVE_FUNDS' ? 'gave money back' : 'deleted a wallet entry',
      subject: member ? `${log.action === 'REMOVE_FUNDS' ? 'to' : 'for'} ${member}` : '', amount: currentFields.Amount, changes: [],
      details: current.note ? [{ label: 'Note', value: current.note }] : [],
    }
  }

  if (log.entity_type === 'CASH') {
    const gave = log.action === 'GIVE_CASH'
    return {
      kind, verb: gave ? 'gave wallet money' : 'took back wallet money', subject: `${gave ? 'to' : 'from'} ${after.member_name || 'a removed member'}`,
      amount: currentFields.Amount, changes: [], details: after.note ? [{ label: 'Note', value: after.note }] : [],
    }
  }

  const noun = log.entity_type === 'ADMIN' ? 'co-admin' : log.entity_type === 'UPI' ? 'UPI collection' : activityTypeLabel(log.entity_type).toLowerCase()
  const subject = text(current.title || current.name || current.email || current.payee_name || before.title || before.name)
  const result: ActivityDescription = {
    kind, verb: `${kind === 'ADDED' ? 'added' : kind === 'DELETED' ? 'deleted' : 'changed'} ${noun}`,
    subject: subject === EMPTY ? '' : subject,
    amount: isExpense || log.entity_type === 'UPI' ? currentFields.Amount : undefined, changes: [], details: [],
  }

  if (kind === 'CHANGED') {
    if (log.entity_type === 'TRIP' && 'closed_at' in after && !before.closed_at !== !after.closed_at) result.verb = after.closed_at ? 'closed event' : 'opened again event'
    const legacy = isExpense && !Array.isArray(before.splits)
    const from = show(before)
    // Older entries name one payer only, so compare that and not the full list.
    const to = legacy ? show({ ...after, payers: undefined, expense_payers: undefined }) : currentFields
    result.changes = Object.keys(to).flatMap(label =>
      label in from && from[label] !== to[label] ? [{ label, from: from[label]!, to: to[label]! }] : [])
    if (isExpense) result.changes.push(...shareChanges(before, after, context))
    if (after.share_link_changed) result.changes.push({ label: 'Sharing link', from: 'Old link', to: 'New link' })
    if (after.pay_link_changed) result.changes.push({ label: 'Payment link', from: 'Old link', to: 'New link' })
    if (after.share_pin_changed && before.has_pin === after.has_pin) result.changes.push({ label: 'Sharing PIN', from: 'Old PIN', to: 'New PIN' })
    if (legacy) {
      result.note = result.changes.length ? 'Older entry: changes to shares and payers were not recorded.' : 'Older entry: what changed was not recorded.'
    } else if (!result.changes.length) result.note = 'No visible values changed.'
    return result
  }

  result.details = Object.entries(currentFields).flatMap(([label, value]) =>
    value === EMPTY || value === subject || label === 'Amount' && result.amount ? [] : [{ label, value }])
  if (isExpense) {
    const split = shares(current, 'splits', context)
    if (split?.length) {
      result.details = result.details.filter(detail => detail.label !== 'Split')
      result.details.push({ label: `Split (${current.split_method === 'CUSTOM' ? 'custom' : 'equal'})`, value: split.map(share => `${share.name} ${formatMoney(share.amount, context.currency)}`).join(', ') })
    }
    if (log.after_data && !Array.isArray(log.after_data.splits)) result.note = 'Older entry: some details come from the expense as it was later.'
  }
  return result
}

export function activityMatches(log: ActivityLog, description: ActivityDescription, query: string) {
  const words = [log.actor_email, log.actor_name, activityTypeLabel(log.entity_type), description.verb, description.subject, description.amount,
    ...description.changes.flatMap(change => [change.label, change.from, change.to]), ...description.details.flatMap(detail => [detail.label, detail.value])]
  return words.join(' ').toLowerCase().includes(query.trim().toLowerCase())
}
