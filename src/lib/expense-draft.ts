import { z } from 'zod'
import { readDraftText } from '@/lib/draft-storage'
import type { ExpenseShare } from '@/types/trip'

const splitSchema = z.object({
  mode: z.enum(['EQUAL', 'CUSTOM']),
  /** Who is ticked. */
  selected: z.array(z.string()),
  /** Who shares what the typed amounts leave. */
  auto: z.array(z.string()),
  /** What was typed for the others. */
  amounts: z.record(z.string(), z.string()),
  /** Nobody was left out, so someone who joins later is not either. */
  everyone: z.boolean().optional(),
})
const draftSchema = z.object({
  /** Only what is different from an untouched form. An untouched date is left out, so it is always today. */
  fields: z.object({
    title: z.string(), amountString: z.string(), expenseDate: z.iso.date(), paymentSource: z.enum(['TRIP_WALLET', 'MEMBER']), payerMode: z.enum(['SINGLE', 'MULTIPLE']),
    paidByMemberId: z.string().nullable(), note: z.string(), isPaid: z.boolean(), categoryId: z.string().nullable(),
    /** Only in drafts from before: whose given money paid. That person is the payer now. */
    cashMemberId: z.string().nullable(),
  }).partial(),
  split: splitSchema.optional(),
  payers: splitSchema.optional(),
  /** Given money or their own pocket, for each person where it was chosen. */
  paidWith: z.record(z.string(), z.object({ mode: z.enum(['GIVEN', 'OWN', 'SPLIT']), field: z.enum(['GIVEN', 'OWN']).optional(), text: z.string().optional() })).optional(),
  /** A photo is kept too, in IndexedDB. */
  photo: z.boolean().optional(),
})
export type SplitState = z.infer<typeof splitSchema>
/** An expense that is filled in but not saved yet. */
export type ExpenseDraft = z.infer<typeof draftSchema>

export function startingSplit(shares: ExpenseShare[], mode: SplitState['mode']): SplitState {
  const ids = shares.map(share => share.member_id)
  return {
    mode, selected: ids, auto: mode === 'EQUAL' ? ids : [],
    amounts: mode === 'CUSTOM' ? Object.fromEntries(shares.map(share => [share.member_id, (share.amount_paise / 100).toFixed(2)])) : {},
  }
}

/** The order in which people were ticked does not matter. */
export function sameSplit(a: SplitState, b: SplitState) {
  const text = ({ mode, selected, auto, amounts }: SplitState) => JSON.stringify([mode, [...selected].sort(), [...auto].sort(), Object.entries(amounts).sort()])
  return text(a) === text(b)
}

/** The people of an event can change while an expense is not saved yet. `ids` are the ones who can be chosen now. */
export function splitForNow(state: SplitState, ids: string[]): SplitState {
  const listed = (list: string[]) => list.filter(id => ids.includes(id))
  const joined = state.everyone ? ids.filter(id => !state.selected.includes(id)) : []
  return { ...state, selected: [...listed(state.selected), ...joined], auto: [...listed(state.auto), ...joined], amounts: Object.fromEntries(Object.entries(state.amounts).filter(([id]) => ids.includes(id))) }
}

export function readDraft(key: string): ExpenseDraft | undefined {
  try {
    const { fields: { cashMemberId, ...fields }, ...draft } = draftSchema.parse(JSON.parse(readDraftText(key) ?? ''))
    return { ...draft, fields: cashMemberId ? { ...fields, paymentSource: 'MEMBER', payerMode: 'SINGLE', paidByMemberId: cashMemberId } : fields }
  } catch { return undefined }
}
