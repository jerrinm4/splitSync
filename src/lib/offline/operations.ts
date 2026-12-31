import type { EventKind } from '@/lib/event-kinds'
import { formatMoney } from '@/lib/money'
import type { CashHandover, Category, Expense, ExpenseShare, FundTransaction, PayerShare, TripDetails, TripMember, Trip, UpiSettings } from '@/types/trip'

/** Expense values in the same shape as a database row, so they can be shown and sent unchanged. */
export type ExpenseFields = Pick<Expense, 'title' | 'amount_paise' | 'expense_date' | 'payment_source' | 'paid_by_member_id'
  | 'split_method' | 'note' | 'receipt_url' | 'is_paid' | 'category_id' | 'cash_member_id'> & { expense_splits: ExpenseShare[]; expense_payers: PayerShare[] }
export interface PendingReceipt { path: string; file: Blob }

/** Every change that can be made without internet. Sharing and co-admins are not here on purpose: other people see those at once. */
export type Operation =
  | { kind: 'trip.create'; id: string; name: string; eventKind: EventKind; note?: string; currency: string; perHeadPaise: number | null }
  | { kind: 'expense.create'; id: string; fields: ExpenseFields; receipt?: PendingReceipt }
  | { kind: 'expense.update'; id: string; fields: ExpenseFields; expectedVersion?: number; receipt?: PendingReceipt }
  | { kind: 'expense.delete'; id: string; title: string; expectedVersion?: number }
  | { kind: 'fund'; id: string; action: 'ADD' | 'REMOVE'; memberId: string; amountPaise: number; note: string }
  | { kind: 'cash'; id: string; action: CashHandover['type']; memberId: string; amountPaise: number; note: string }
  | { kind: 'member.create'; id: string; name: string; note?: string; /** Only for a sponsor. */ sponsorLabel?: string }
  | { kind: 'member.update'; id: string; changes: Partial<Pick<TripMember, 'name' | 'note' | 'status' | 'sponsor_label'>> }
  | { kind: 'member.delete'; id: string }
  | { kind: 'category.create'; id: string; name: string; color: string; estimatedAmountPaise: number }
  | { kind: 'category.update'; id: string; changes: Pick<Category, 'name' | 'color' | 'estimated_amount_paise'> }
  | { kind: 'category.delete'; id: string }
  | { kind: 'group.create'; id: string; name: string; memberIds: string[]; /** Missing on changes queued before groups had amounts. */ amountPaise?: number | null }
  | { kind: 'group.update'; id: string; changes: { name?: string; member_ids?: string[]; amount_paise?: number | null } }
  | { kind: 'group.delete'; id: string }
  | { kind: 'trip.update'; id: string; changes: Partial<Trip> }
  | { kind: 'upi.save'; id: string; values: Omit<UpiSettings, 'trip_id'> }

/** Changes the server may refuse for a reason this phone cannot know, such as too little money in the wallet. */
export const needsAnswer = (op: Operation) => op.kind === 'trip.update' || op.kind === 'upi.save' || op.kind === 'cash' || op.kind.endsWith('.delete') || (op.kind === 'fund' && op.action === 'REMOVE')

export interface OutboxEntry {
  /** Also sent to the server, which uses it to ignore a repeated request. */
  id: string
  order: number
  userId: string
  tripId: string
  operation: Operation
  createdAt: string
  /** Not sent before this moment, so a deletion can still be taken back. Shown on the page at once. */
  sendAfter?: number
  /** `sent` is only used by the service worker: the server has it, but the saved copy of the event on this device does not yet. */
  status: 'pending' | 'failed' | 'sent'
  attempts: number
  error?: string
  conflict?: boolean
}

export const UNDO_MS = 7_000
/** A clock that was turned back must not hold a change for hours. */
export const isHeld = (entry: OutboxEntry, now = Date.now()) => !!entry.sendAfter && entry.sendAfter > now && entry.sendAfter <= now + UNDO_MS

const upsert = <T extends { id: string }>(list: T[], item: T) =>
  list.some(existing => existing.id === item.id) ? list.map(existing => existing.id === item.id ? item : existing) : [...list, item]
const change = <T extends { id: string }>(list: T[], id: string, values: Partial<NoInfer<T>>): T[] =>
  list.map(item => item.id === id ? { ...item, ...values } : item)
const defined = <T extends object>(values: T) => Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)) as Partial<T>

/** An event as it looks right after it is made, before the server has seen it. */
export function newTrip({ operation: op, userId, createdAt }: OutboxEntry): TripDetails | undefined {
  if (op.kind !== 'trip.create') return undefined
  return {
    id: op.id, name: op.name, kind: op.eventKind, note: op.note ?? null, currency: op.currency, per_head_paise: op.perHeadPaise, owner_id: userId, status: 'ACTIVE',
    start_date: null, end_date: null, created_at: createdAt, updated_at: createdAt, share_enabled: false, share_pin: null, share_token: null,
    trip_admins: [], trip_members: [], trip_member_groups: [], expense_categories: [], expenses: [], fund_transactions: [], cash_handovers: [],
  }
}

/** The change that makes this event, while it is still waiting on this device. */
export const creationOf = (entries: OutboxEntry[], tripId: string) => entries.find(entry => entry.operation.kind === 'trip.create' && entry.tripId === tripId)

/** Shows one change on top of the trip. Applying it to a trip that already contains it gives the same result. */
export function applyOperation(trip: TripDetails, entry: OutboxEntry, pending = true): TripDetails {
  const { operation: op, createdAt, userId } = entry
  const mark = pending ? { pending: true } : {}
  switch (op.kind) {
    case 'expense.create': {
      const existing = trip.expenses.find(expense => expense.id === op.id)
      const expense = {
        trip_id: trip.id, created_at: createdAt, updated_at: createdAt, created_by: userId, idempotency_key: entry.id, status: 'ACTIVE', version: 1,
        ...existing, ...op.fields, ...mark, id: op.id,
      } as Expense
      return { ...trip, expenses: upsert(trip.expenses, expense) }
    }
    case 'expense.update': {
      const existing = trip.expenses.find(expense => expense.id === op.id)
      if (!existing) return trip
      return { ...trip, expenses: change(trip.expenses, op.id, { ...op.fields, ...mark, version: (op.expectedVersion ?? existing.version) + 1 }) }
    }
    case 'expense.delete': return { ...trip, expenses: trip.expenses.filter(expense => expense.id !== op.id) }
    case 'fund': {
      if (trip.fund_transactions.some(fund => fund.idempotency_key === entry.id)) return trip
      const fund = {
        id: op.id, trip_id: trip.id, member_id: op.memberId, transaction_type: op.action, amount_paise: op.amountPaise, note: op.note,
        occurred_at: createdAt, created_at: createdAt, status: 'ACTIVE', created_by: userId, idempotency_key: entry.id, ...mark,
      } as FundTransaction
      return { ...trip, fund_transactions: [...trip.fund_transactions, fund] }
    }
    case 'cash': {
      const handovers = trip.cash_handovers || []
      if (handovers.some(handover => handover.idempotency_key === entry.id)) return trip
      const handover: CashHandover = {
        id: op.id, trip_id: trip.id, member_id: op.memberId, type: op.action, amount_paise: op.amountPaise, note: op.note,
        occurred_at: createdAt, created_at: createdAt, created_by: userId, idempotency_key: entry.id, ...mark,
      }
      return { ...trip, cash_handovers: [...handovers, handover] }
    }
    case 'member.create': {
      const member = { id: op.id, trip_id: trip.id, name: op.name, note: op.note ?? null, sponsor_label: op.sponsorLabel ?? null, status: 'ACTIVE', created_at: createdAt, updated_at: createdAt, ...mark } as TripMember
      return trip.trip_members.some(item => item.id === op.id) ? trip : { ...trip, trip_members: [...trip.trip_members, member] }
    }
    case 'member.update': return { ...trip, trip_members: change(trip.trip_members, op.id, { ...defined(op.changes), ...mark }) }
    case 'member.delete': return { ...trip, trip_members: trip.trip_members.filter(member => member.id !== op.id) }
    case 'category.create': {
      const category = { id: op.id, trip_id: trip.id, name: op.name, color: op.color, estimated_amount_paise: op.estimatedAmountPaise, created_at: createdAt } as Category
      return trip.expense_categories.some(item => item.id === op.id) ? trip : { ...trip, expense_categories: [...trip.expense_categories, category] }
    }
    case 'category.update': return { ...trip, expense_categories: change(trip.expense_categories, op.id, op.changes) }
    case 'category.delete': return {
      ...trip, expense_categories: trip.expense_categories.filter(category => category.id !== op.id),
      expenses: trip.expenses.map(expense => expense.category_id === op.id ? { ...expense, category_id: null } : expense),
    }
    case 'group.create': {
      const group = { id: op.id, trip_id: trip.id, name: op.name, member_ids: op.memberIds, amount_paise: op.amountPaise ?? null, created_at: createdAt, updated_at: createdAt }
      return trip.trip_member_groups.some(item => item.id === op.id) ? trip : { ...trip, trip_member_groups: [...trip.trip_member_groups, group] }
    }
    case 'group.update': return { ...trip, trip_member_groups: change(trip.trip_member_groups, op.id, defined(op.changes)) }
    case 'group.delete': return { ...trip, trip_member_groups: trip.trip_member_groups.filter(group => group.id !== op.id) }
    case 'trip.create': return pending ? { ...trip, pending: true } : trip
    case 'trip.update': return { ...trip, ...op.changes }
    case 'upi.save': return trip
  }
}

/** Changes still on their way: a change waits when an earlier one to the same item needs attention. Nothing can be sent for an event that could not be made. */
export function activeEntries(entries: OutboxEntry[]): OutboxEntry[] {
  const blocked = new Set<string>()
  return entries.filter(entry => {
    if (entry.status === 'failed') blocked.add(entry.operation.kind === 'trip.create' ? entry.tripId : entry.operation.id)
    return entry.status === 'pending' && !blocked.has(entry.operation.id) && !blocked.has(entry.tripId)
  })
}

export function applyEntries(trip: TripDetails, entries: OutboxEntry[]): TripDetails {
  // An event that was refused exists only here, so everything in it stays visible until the person decides.
  const own = entries.filter(entry => entry.tripId === trip.id).map(entry => entry.status === 'sent' || entry.operation.kind === 'trip.create' ? { ...entry, status: 'pending' as const } : entry)
  return activeEntries(own).reduce((result, entry) => applyOperation(result, entry), trip)
}

/** The event with everything this person changed on this device, whether or not the server knows the event yet. */
export function localTrip(saved: TripDetails | null | undefined, entries: OutboxEntry[], tripId: string): TripDetails | undefined {
  const creation = creationOf(entries, tripId)
  const trip = saved ?? (creation && newTrip(creation))
  return trip && applyEntries(trip, entries)
}

/** Changes to try again or drop together: everything inside an event that is not made yet, or later changes to the same item. */
export const relatedEntries = (entries: OutboxEntry[], entry: OutboxEntry) => entry.operation.kind === 'trip.create'
  ? entries.filter(item => item.tripId === entry.tripId)
  : entries.filter(item => item.operation.id === entry.operation.id && item.order >= entry.order)

export function describeOperation(entry: OutboxEntry, trip?: TripDetails): string {
  const op = entry.operation
  const name = (list: { id: string; name: string }[] | undefined, id: string, fallback: string) => list?.find(item => item.id === id)?.name || fallback
  switch (op.kind) {
    case 'trip.create': return `Create event ${op.name}`
    case 'expense.create': return `Add expense ${op.fields.title}, ${formatMoney(op.fields.amount_paise)}`
    case 'expense.update': return `Change expense ${op.fields.title}, ${formatMoney(op.fields.amount_paise)}`
    case 'expense.delete': return `Delete expense ${op.title}`
    case 'fund': return `${op.action === 'ADD' ? 'Add' : 'Give back'} ${formatMoney(op.amountPaise)} ${op.action === 'ADD' ? 'for' : 'to'} ${name(trip?.trip_members, op.memberId, 'a member')}`
    case 'cash': {
      const person = name(trip?.trip_members, op.memberId, 'a member')
      return op.action === 'GIVE' ? `Give ${formatMoney(op.amountPaise)} to ${person}` : `Take back ${formatMoney(op.amountPaise)} from ${person}`
    }
    case 'member.create': return `Add ${op.sponsorLabel ? 'sponsor' : 'member'} ${op.name}`
    case 'member.update': return `Change member ${op.changes.name || name(trip?.trip_members, op.id, '')}`
    case 'member.delete': return `Delete member ${name(trip?.trip_members, op.id, '')}`
    case 'category.create': return `Add category ${op.name}`
    case 'category.update': return `Change category ${op.changes.name}`
    case 'category.delete': return `Delete category ${name(trip?.expense_categories, op.id, '')}`
    case 'group.create': return `Add group ${op.name}`
    case 'group.update': return `Change group ${op.changes.name || name(trip?.trip_member_groups, op.id, '')}`
    case 'group.delete': return `Delete group ${name(trip?.trip_member_groups, op.id, '')}`
    case 'trip.update': return 'Change event settings'
    case 'upi.save': return 'Change UPI collection'
  }
}
