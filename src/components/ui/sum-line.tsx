import { Money } from '@/components/ui/money'
import { cn } from '@/lib/utils'

/** One line of a sum, inside a `dl`. A strong line is a result. */
export function SumLine({ label, paise, currency, signed, strong }: { label: string; paise: number; currency?: string; /** Shows a plus or minus in front. */ signed?: boolean; strong?: boolean }) {
  const minus = paise < 0
  return (
    <div className={cn('flex justify-between gap-3 py-1.5', strong && 'border-t border-border font-bold')}>
      <dt className={cn('min-w-0 break-words', !strong && 'text-muted-foreground')}>{label}</dt>
      <dd className="shrink-0"><Money paise={Math.abs(paise)} currency={currency} sign={minus ? '−' : signed ? '+' : undefined} /></dd>
    </div>
  )
}
