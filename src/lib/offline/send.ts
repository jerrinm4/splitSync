import type { SupabaseClient } from '@supabase/supabase-js'
import type { OutboxEntry, PendingReceipt } from './operations'

/** `later`: no connection, no valid login or a busy server. `rejected`: the server understood and refused. */
export class SendError extends Error {
  outcome: 'later' | 'rejected'
  conflict: boolean
  offline: boolean
  constructor(message: string, outcome: 'later' | 'rejected', conflict = false, offline = false) {
    super(message)
    this.outcome = outcome
    this.conflict = conflict
    this.offline = offline
  }
}

const NOT_ALLOWED = 'You do not have permission to do this, or it was deleted.'

interface ServerError { message?: string; code?: string; status?: number | string; statusCode?: number | string }

export const isConnectionError = (error: { message?: string }) => /failed to fetch|networkerror|load failed|fetch failed|network request/i.test(error.message || '')

export function toSendError(error: ServerError, httpStatus?: number): SendError {
  const message = error.message || 'The change could not be saved.'
  const status = Number(httpStatus || error.status || error.statusCode || 0)
  // PostgREST reports a version conflict as a server error, so check the code first.
  if (error.code === '40001') return new SendError(message, 'rejected', true)
  if (error.code === '42501') return new SendError(NOT_ALLOWED, 'rejected')
  if (!status || isConnectionError(error)) return new SendError(message, 'later', false, true)
  if (status === 401 || status === 408 || status === 429) return new SendError(message, 'later', false, true)
  return new SendError(message, status >= 500 ? 'later' : 'rejected')
}

function check(result: { error: ServerError | null; status?: number }, alreadyDone?: string) {
  if (result.error && result.error.code !== alreadyDone) throw toSendError(result.error, result.status)
}

async function uploadReceipt(supabase: SupabaseClient, receipt?: PendingReceipt) {
  if (!receipt) return
  const { error } = await supabase.storage.from('receipts').upload(receipt.path, receipt.file, { contentType: receipt.file.type || undefined })
  const failure = error as (ServerError & { error?: string }) | null
  // The same path means an earlier attempt already uploaded this file.
  if (failure && String(failure.statusCode) !== '409' && failure.error !== 'Duplicate') throw toSendError(failure)
}

const DUPLICATE = '23505'

/** An update that matches no row reports success, so ask which rows changed. */
async function updateRow(supabase: SupabaseClient, table: string, id: string, changes: object) {
  const result = await supabase.from(table).update(changes).eq('id', id).select('id')
  check(result)
  if (!result.data?.length) throw new SendError(NOT_ALLOWED, 'rejected')
}

async function deleteRow(supabase: SupabaseClient, table: string, id: string, expectedVersion?: number) {
  const request = supabase.from(table).delete().eq('id', id)
  const result = await (expectedVersion === undefined ? request : request.eq('version', expectedVersion)).select('id')
  check(result)
  if (result.data?.length) return
  // Nothing deleted: either it is already gone, which is what was wanted, or the server kept it.
  const current = await supabase.from(table).select('id').eq('id', id)
  check(current)
  if (current.data?.length) {
    throw expectedVersion === undefined ? new SendError('You do not have permission to delete this.', 'rejected')
      : new SendError('This expense was changed by someone else before you deleted it.', 'rejected', true)
  }
}

/** Sends one queued change. Every call is safe to repeat if the reply was lost. The service worker has a client of its own, so it is passed in. */
export async function sendOperation({ id: requestId, tripId, userId, operation: op }: OutboxEntry, supabase: SupabaseClient): Promise<void> {
  switch (op.kind) {
    // The ID is made on the device, so a repeat after a lost reply finds the event that is already there.
    case 'trip.create': return check(await supabase.from('trips').insert({
      id: op.id, name: op.name, kind: op.eventKind, note: op.note, currency: op.currency, per_head_paise: op.perHeadPaise, owner_id: userId,
    }), DUPLICATE)
    case 'expense.create':
    case 'expense.update': {
      await uploadReceipt(supabase, op.receipt)
      const { fields } = op
      const values = {
        p_title: fields.title, p_amount_paise: fields.amount_paise, p_expense_date: fields.expense_date, p_payment_source: fields.payment_source,
        p_paid_by_member_id: fields.paid_by_member_id, p_split_method: fields.split_method, p_note: fields.note || '', p_splits: fields.expense_splits,
        p_payers: fields.expense_payers.length ? fields.expense_payers : null, p_receipt_url: fields.receipt_url, p_is_paid: fields.is_paid, p_category_id: fields.category_id,
        // Not sent when unknown, and then the server keeps the person that is saved. The same goes for `given_paise` of a payer.
        p_cash_member_id: fields.cash_member_id,
      }
      return check(op.kind === 'expense.create'
        ? await supabase.rpc('create_expense', { ...values, p_trip_id: tripId, p_id: op.id, p_idempotency_key: requestId })
        : await supabase.rpc('update_expense', { ...values, p_expense_id: op.id, p_expected_version: op.expectedVersion ?? null, p_mutation_id: requestId }))
    }
    case 'expense.delete': return deleteRow(supabase, 'expenses', op.id, op.expectedVersion)
    case 'fund': return check(await supabase.rpc(op.action === 'ADD' ? 'add_funds' : 'remove_funds', {
      p_trip_id: tripId, p_member_id: op.memberId, p_amount_paise: op.amountPaise, p_note: op.note, p_idempotency_key: requestId,
    }))
    case 'cash': return check(await supabase.rpc('move_cash', {
      p_trip_id: tripId, p_member_id: op.memberId, p_type: op.action, p_amount_paise: op.amountPaise, p_note: op.note, p_idempotency_key: requestId,
    }))
    case 'member.create': return check(await supabase.from('trip_members').insert({ id: op.id, trip_id: tripId, name: op.name, note: op.note, ...(op.sponsorLabel ? { sponsor_label: op.sponsorLabel } : {}) }), DUPLICATE)
    case 'member.update': return updateRow(supabase, 'trip_members', op.id, op.changes)
    case 'member.delete': return deleteRow(supabase, 'trip_members', op.id)
    case 'category.create': return check(await supabase.from('expense_categories').insert({
      id: op.id, trip_id: tripId, name: op.name, color: op.color, estimated_amount_paise: op.estimatedAmountPaise,
    }), DUPLICATE)
    case 'category.update': return updateRow(supabase, 'expense_categories', op.id, op.changes)
    case 'category.delete': return deleteRow(supabase, 'expense_categories', op.id)
    case 'group.create': return check(await supabase.from('trip_member_groups').insert({ id: op.id, trip_id: tripId, name: op.name, member_ids: op.memberIds, amount_paise: op.amountPaise ?? null }), DUPLICATE)
    case 'group.update': return updateRow(supabase, 'trip_member_groups', op.id, op.changes)
    case 'group.delete': return deleteRow(supabase, 'trip_member_groups', op.id)
    case 'trip.update': return updateRow(supabase, 'trips', op.id, op.changes)
    case 'upi.save': return check(await supabase.from('trip_upi_settings').upsert({ ...op.values, trip_id: tripId }, { onConflict: 'trip_id' }))
  }
}
