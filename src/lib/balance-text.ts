import type { Tone } from '@/components/ui/money'
import { applyRounding, type RoundingMode } from './money'

export interface BalanceText { label: 'Owes' | 'Gets back' | 'Settled'; tone: Tone; amount: number }

/** A final balance in words. `amount` is never negative, because the words already say which way the money goes. */
export function describeBalance(finalBalance: number, roundingMode: RoundingMode = 'PAISE'): BalanceText {
  if (finalBalance < 0) return { label: 'Owes', tone: 'negative', amount: applyRounding(-finalBalance, roundingMode, 'COLLECT') }
  if (finalBalance > 0) return { label: 'Gets back', tone: 'positive', amount: applyRounding(finalBalance, roundingMode, 'RETURN') }
  return { label: 'Settled', tone: 'muted', amount: 0 }
}
