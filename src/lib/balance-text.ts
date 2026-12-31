import type { Tone } from '@/components/ui/money'
import { applyRounding, type RoundingMode } from './money'

export interface BalanceText { label: 'Owes' | 'Gets back' | 'Settled'; tone: Tone; amount: number }

/** What someone still has to pay or gets, in words. `amount` is never negative, because the words already say which way the money goes. */
export function describeAmount(toPay: number, toGive: number, roundingMode: RoundingMode = 'PAISE'): BalanceText {
  const [pay, give] = [applyRounding(toPay, roundingMode, 'COLLECT'), applyRounding(toGive, roundingMode, 'RETURN')]
  if (pay > 0) return { label: 'Owes', tone: 'negative', amount: pay }
  if (give > 0) return { label: 'Gets back', tone: 'positive', amount: give }
  // Also when only some paise are left that rounding takes away.
  return { label: 'Settled', tone: 'muted', amount: 0 }
}
