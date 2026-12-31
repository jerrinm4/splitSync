import { useCallback, useEffect, useRef, useState } from 'react'
import type { UseFormReturn } from 'react-hook-form'
import type { z } from 'zod'
import { toastWithUndo } from '@/hooks/use-toast'
import { toDateOnly } from '@/lib/dates'
import { writeDraft, writeDraftPhoto } from '@/lib/draft-storage'
import { readDraft, sameSplit, type ExpenseDraft, type SplitState } from '@/lib/expense-draft'
import type { PaidWithChoices } from '@/lib/paid-with'
import type { createExpenseSchema } from '@/lib/validation'

type Values = z.infer<typeof createExpenseSchema>
const FIELDS = ['title', 'amountString', 'paymentSource', 'payerMode', 'paidByMemberId', 'note', 'isPaid', 'categoryId'] as const

/** The form as it opens by itself. Only what is different from this is kept. */
export interface UntouchedExpense { values: Values; split: SplitState; payers: SplitState; paidWith: PaidWithChoices }

/** Keeps an unfinished expense on this device with every change, so leaving the page or a closed app loses nothing. */
export function useExpenseDraft(key: string | undefined, kept: ExpenseDraft | undefined, form: UseFormReturn<Values>, untouched: UntouchedExpense) {
  const [filled, setFilled] = useState(!!kept)
  const now = useRef({ split: kept?.split, payers: kept?.payers, paidWith: kept?.paidWith, photo: kept?.photo })
  const finished = useRef(false)

  const keep = useCallback((change?: Partial<typeof now.current>) => {
    if (!key || finished.current) return
    const { split, payers, paidWith, photo } = Object.assign(now.current, change)
    const values = form.getValues()
    const fields: ExpenseDraft['fields'] = Object.fromEntries(FIELDS.filter(name => (values[name] ?? '') !== (untouched.values[name] ?? '')).map(name => [name, values[name] ?? null]))
    const date = toDateOnly(values.expenseDate)
    if (date !== toDateOnly(untouched.values.expenseDate)) fields.expenseDate = date
    // Everyone equally is how a new expense opens, also when people joined or left meanwhile.
    const isUsual = !split || (split.everyone && split.mode === 'EQUAL') || sameSplit(split, untouched.split)
    const draft: ExpenseDraft = {
      fields,
      ...(!isUsual && { split }),
      ...(payers && values.paymentSource === 'MEMBER' && values.payerMode === 'MULTIPLE' && !sameSplit(payers, untouched.payers) && { payers }),
      ...(paidWith && values.paymentSource === 'MEMBER' && JSON.stringify(paidWith) !== JSON.stringify(untouched.paidWith) && { paidWith }),
      ...(photo && { photo }),
    }
    const any = Object.keys(fields).length > 0 || Object.keys(draft).length > 1
    writeDraft(key, any ? draft : undefined)
    setFilled(any)
  }, [key, form, untouched])
  useEffect(() => form.subscribe({ formState: { values: true }, callback: () => keep() }), [form, keep])

  /** Nothing is unfinished anymore: it was saved or cleared. */
  const finish = () => {
    if (!key) return
    finished.current = true
    writeDraft(key, undefined)
    void writeDraftPhoto(key, undefined)
  }
  /** `open` opens the form again, with what is kept then. */
  const clear = (photo: Blob | null, open: () => void) => {
    if (!key) return
    const before = readDraft(key)
    finish()
    open()
    toastWithUndo('Cleared', 'What you filled in', async () => {
      if (photo) await writeDraftPhoto(key, photo)
      writeDraft(key, before)
      open()
      return true
    })
  }
  return { filled, keep, finish, clear }
}
