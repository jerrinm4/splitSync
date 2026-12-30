import { formatMoney } from '@/lib/money'
import { cn } from '@/lib/utils'

const TONES = { plain: '', positive: 'text-positive', warning: 'text-warning', negative: 'text-negative', muted: 'text-muted-foreground' }
export type Tone = keyof typeof TONES

/** Digits of equal width, so amounts below each other line up, and never split over two lines. */
export function Money({ paise, currency, tone = 'plain', sign, className }: { paise: number; currency?: string; tone?: Tone; /** Put in front, for money that comes in or goes out. */ sign?: '+' | '−'; className?: string }) {
  return <span className={cn('whitespace-nowrap tabular-nums', TONES[tone], className)}>{sign}{formatMoney(paise, currency)}</span>
}
