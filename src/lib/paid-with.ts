import { amountText, formatMoney, parseMoneyToPaise } from './money'
import type { PayerShare } from '@/types/trip'

/**
 * Which money one person paid with. GIVEN: wallet money they were given, as far as it goes. OWN: only their own pocket.
 * SPLIT: one of the two amounts is typed, and the other one is the rest. Until something is typed it is the same as GIVEN.
 */
export interface PaidWith { mode: 'GIVEN' | 'OWN' | 'SPLIT'; field?: 'GIVEN' | 'OWN'; text?: string }
export type PaidWithChoices = Record<string, PaidWith>

export interface PaidParts { mode: PaidWith['mode']; given: number; own: number; /** Why it cannot be saved like this. */ problem?: 'TYPED' | 'TOO_MUCH' | 'NOT_LEFT' }

/** What is paid with given money and what from their own pocket. `left` is the given money they have without this expense. */
export function paidParts(choice: PaidWith | undefined, amount: number, left: number): PaidParts {
  const mode = choice?.mode ?? 'GIVEN'
  const split = (given: number, problem?: PaidParts['problem']): PaidParts => ({ mode, given, own: amount - given, problem })
  if (mode === 'OWN') return split(0)
  if (mode === 'GIVEN' || !choice?.field) return split(Math.min(amount, Math.max(left, 0)))
  const text = (choice.text ?? '').trim()
  const typed = parseMoneyToPaise(text)
  // Nothing and zero are fine here, everything else that is not an amount is not.
  if (!typed && !/^0*(?:\.0{0,2})?$/.test(text)) return split(0, 'TYPED')
  if (typed > amount) return split(choice.field === 'GIVEN' ? amount : 0, 'TOO_MUCH')
  const given = choice.field === 'GIVEN' ? typed : amount - typed
  return split(given, given > left ? 'NOT_LEFT' : undefined)
}

export const paidWithProblem = (problem: NonNullable<PaidParts['problem']>, name: string, amount: number, left: number, currency: string) => ({
  TYPED: 'Enter an amount with at most two decimal places.',
  TOO_MUCH: `This is more than ${name} paid (${formatMoney(amount, currency)}).`,
  NOT_LEFT: `${name} has only ${formatMoney(left, currency)} of given money left.`,
})[problem]

/** How a saved expense opens again. */
export function savedChoice({ amount_paise, given_paise = 0 }: PayerShare, left: number): PaidWith {
  if (given_paise <= 0) return { mode: 'OWN' }
  // The rest was not a choice when there was no more given money.
  return given_paise >= Math.min(amount_paise, left) ? { mode: 'GIVEN' } : { mode: 'SPLIT', field: 'GIVEN', text: amountText(given_paise) }
}
