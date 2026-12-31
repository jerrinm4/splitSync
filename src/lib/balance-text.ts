import type { Tone } from '@/components/ui/money'
import { applyRounding, type RoundingMode } from './money'

export interface BalanceText { label: 'Owes' | 'Gets back' | 'Settled'; tone: Tone; amount: number }

/** What someone still has to pay or gets, in words. `amount` is never negative, because the words already say which way the money goes. */
export function describeAmount(toPay: number, toGive: number, roundingMode: RoundingMode = 'PAISE'): BalanceText {
  if (toPay > 0) return { label: 'Owes', tone: 'negative', amount: applyRounding(toPay, roundingMode, 'COLLECT') }
  if (toGive > 0) return { label: 'Gets back', tone: 'positive', amount: applyRounding(toGive, roundingMode, 'RETURN') }
  return { label: 'Settled', tone: 'muted', amount: 0 }
}
