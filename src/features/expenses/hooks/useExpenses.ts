import { toDateOnly } from '@/lib/dates'
import type { ExpenseFields, PendingReceipt } from '@/lib/offline/operations'
import { useQueuedMutation } from '@/lib/offline/useQueuedMutation'
import { useMutation } from '@tanstack/react-query'
import { submitOperation } from '@/lib/offline/outbox'

interface Share { memberId: string; amountPaise: number }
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
  payers?: Share[]
  receiptUrl?: string | null
  /** A new photo, uploaded to `receiptUrl` when the change is sent. */
  receiptFile?: Blob
  isPaid?: boolean
  categoryId?: string | null
}

const toRows = (shares: Share[]) => shares.map(share => ({ member_id: share.memberId, amount_paise: share.amountPaise }))

export function expenseFields(input: ExpenseInput): ExpenseFields {
  const fromMember = input.paymentSource === 'MEMBER'
  const payers = !fromMember ? [] : input.payers?.length ? toRows(input.payers)
    : input.paidByMemberId ? [{ member_id: input.paidByMemberId, amount_paise: input.amountPaise }] : []
  return {
    title: input.title.trim(), amount_paise: input.amountPaise, expense_date: toDateOnly(input.expenseDate), payment_source: input.paymentSource,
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

export function useDeleteExpense() {
  return useQueuedMutation((input: { tripId: string; expenseId: string; title: string; expectedVersion?: number }) => ({
    kind: 'expense.delete', id: input.expenseId, title: input.title, expectedVersion: input.expectedVersion,
  }))
}

export function useResyncExpenses() {
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ tripId, updatedExpenses }: { tripId: string; updatedExpenses: any[] }) => {
      for (const expense of updatedExpenses) {
        await submitOperation(tripId, {
          kind: 'expense.update', id: expense.id, expectedVersion: expense.version,
          fields: {
            title: expense.title, amount_paise: expense.amount_paise, expense_date: expense.expense_date.split('T')[0], payment_source: expense.payment_source,
            paid_by_member_id: expense.paid_by_member_id, split_method: expense.split_method, note: expense.note || '', receipt_url: expense.receipt_url || null,
            is_paid: expense.is_paid, category_id: expense.category_id || null,
            expense_splits: expense.expense_splits.map(({ member_id, amount_paise }: any) => ({ member_id, amount_paise })),
            expense_payers: expense.payment_source !== 'MEMBER' ? [] : expense.expense_payers?.length
              ? expense.expense_payers.map(({ member_id, amount_paise }: any) => ({ member_id, amount_paise }))
              : [{ member_id: expense.paid_by_member_id, amount_paise: expense.amount_paise }],
          },
        })
      }
      return true
    },
  })
}
