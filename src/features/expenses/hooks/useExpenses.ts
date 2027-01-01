import { toDateOnly } from '@/lib/dates'
import { payersOf } from '@/lib/expense-list'
import { calculateEqualSplits } from '@/lib/money'
import type { ExpenseFields, Operation, PendingReceipt } from '@/lib/offline/operations'
import { useQueuedMutation } from '@/lib/offline/useQueuedMutation'
import { useMutation } from '@tanstack/react-query'
import { submitOperations, submitWithUndo } from '@/lib/offline/outbox'
import type { Expense, ExpenseShare, PayerShare } from '@/types/trip'

interface Share { memberId: string; amountPaise: number }
/** `givenPaise`: the part of it that was wallet money they were given. Left out: keep what is saved. */
interface Payer extends Share { givenPaise?: number }
export interface ExpenseInput {
  tripId: string
  title: string
  amountPaise: number
  expenseDate: Date
  paymentSource: string
  paidByMemberId?: string | null
  splitMethod: string
  note?: string
  splits: Share[]
  payers?: Payer[]
  receiptUrl?: string | null
  /** A new photo, uploaded to `receiptUrl` when the change is sent. */
  receiptFile?: Blob
  isPaid?: boolean
  categoryId?: string | null
  /** The member whose given money pays for all of a wallet expense. Null: straight from the wallet. Left out: keep who is saved. */
  cashMemberId?: string | null
}

const toRows = (shares: Share[]) => shares.map(share => ({ member_id: share.memberId, amount_paise: share.amountPaise }))

export function expenseFields(input: ExpenseInput): ExpenseFields {
  const fromMember = input.paymentSource === 'MEMBER'
  // One person who paid everything with given money: that is a wallet expense with their name, as older app versions know it.
  const [only, another] = input.payers || []
  const allGiven = fromMember && only && !another && only.givenPaise === only.amountPaise ? only.memberId : undefined
  const payers: PayerShare[] = !fromMember || allGiven ? []
    : only ? input.payers!.map(({ memberId, amountPaise, givenPaise }) => ({ member_id: memberId, amount_paise: amountPaise, ...(givenPaise === undefined ? {} : { given_paise: givenPaise }) }))
      : input.paidByMemberId ? [{ member_id: input.paidByMemberId, amount_paise: input.amountPaise }] : []
  const holder = allGiven ?? (fromMember ? null : input.cashMemberId)
  return {
    ...(holder === undefined ? {} : { cash_member_id: holder }),
    title: input.title.trim(), amount_paise: input.amountPaise, expense_date: toDateOnly(input.expenseDate), payment_source: allGiven ? 'TRIP_WALLET' : input.paymentSource,
    paid_by_member_id: payers[0]?.member_id ?? null, split_method: input.splitMethod, note: input.note || '', receipt_url: input.receiptUrl || null,
    is_paid: input.isPaid ?? true, category_id: input.categoryId || null, expense_splits: toRows(input.splits), expense_payers: payers,
  }
}

const newReceipt = (input: ExpenseInput): PendingReceipt | undefined =>
  input.receiptFile && input.receiptUrl ? { path: input.receiptUrl, file: input.receiptFile } : undefined

export function useAddExpense() {
  return useQueuedMutation((input: ExpenseInput) => ({ kind: 'expense.create', id: crypto.randomUUID(), fields: expenseFields(input), receipt: newReceipt(input) }))
}

export function useUpdateExpense() {
  return useQueuedMutation((input: ExpenseInput & { expenseId: string; expectedVersion?: number }) => ({
    kind: 'expense.update', id: input.expenseId, fields: expenseFields(input), expectedVersion: input.expectedVersion, receipt: newReceipt(input),
  }))
}

/** An expense exactly as it is now, ready to be sent again with a change. */
export function currentFields(expense: Expense): ExpenseFields {
  const shares = (list: ExpenseShare[] = []) => list.map(({ member_id, amount_paise }) => ({ member_id, amount_paise }))
  return {
    title: expense.title, amount_paise: expense.amount_paise, expense_date: expense.expense_date.slice(0, 10), payment_source: expense.payment_source,
    paid_by_member_id: expense.paid_by_member_id, split_method: expense.split_method, note: expense.note || '', receipt_url: expense.receipt_url || null,
    is_paid: expense.is_paid !== false, category_id: expense.category_id || null,
    ...(expense.cash_member_id === undefined ? {} : { cash_member_id: expense.cash_member_id }),
    expense_splits: shares(expense.expense_splits),
    expense_payers: payersOf(expense).map(({ member_id, amount_paise, given_paise }) => ({ member_id, amount_paise, ...(given_paise === undefined ? {} : { given_paise }) })),
  }
}

export type ExpenseChange = Partial<Pick<ExpenseFields, 'is_paid' | 'category_id'>>

export const deleteExpenses = (tripId: string, expenses: Expense[]) =>
  submitWithUndo(tripId, expenses.map(expense => ({ kind: 'expense.delete', id: expense.id, title: expense.title, expectedVersion: expense.version })))

/** Changes one or more expenses. Each one is saved on its own, so a problem with one does not stop the others. */
export function useChangeExpenses() {
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ tripId, expenses, change }: { tripId: string; expenses: Expense[]; change: ExpenseChange }) => {
      const results = await submitOperations(tripId, expenses.map(expense => (
        { kind: 'expense.update', id: expense.id, fields: { ...currentFields(expense), ...change }, expectedVersion: expense.version })), true)
      return results.flatMap((result, index) => result instanceof Error ? [{ expense: expenses[index]!, message: result.message || 'The change could not be saved.' }] : [])
    },
  })
}

/** The change that splits an expense equally between these people. */
export function resplitOperation(expense: Expense, members: string[]): Operation {
  const fields = { ...currentFields(expense), split_method: 'EQUAL', expense_splits: toRows(calculateEqualSplits(expense.amount_paise, [...new Set(members)])) }
  return { kind: 'expense.update', id: expense.id, expectedVersion: expense.version, fields }
}

/** Splits expenses equally again, after someone was added or taken out. `people` says who shares each one now. */
export function useResplitExpenses() {
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ tripId, expenses, people }: { tripId: string; expenses: Expense[]; people: (current: string[]) => string[] }) => {
      await submitOperations(tripId, expenses.map(expense => resplitOperation(expense, people(expense.expense_splits.map(share => share.member_id)))))
    },
  })
}

export function useResyncExpenses() {
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ tripId, updatedExpenses }: { tripId: string; updatedExpenses: Expense[] }) => {
      const results = await submitOperations(tripId, updatedExpenses.map(expense => ({ kind: 'expense.update', id: expense.id, expectedVersion: expense.version, fields: currentFields(expense) })), true)
      const refused = results.find(result => result instanceof Error)
      if (refused) throw refused
      return true
    },
  })
}
