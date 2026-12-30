import type { CSSProperties, ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

const TONES = { plain: '', positive: 'text-positive', warning: 'text-warning', negative: 'text-negative' }
type Tone = keyof typeof TONES

/** The one strong card of a page: dark glass with soft light in two corners. `drawing` is a large, faint picture behind the text. */
export function Hero({ label, drawing: Drawing, className, children }: { label: string; drawing?: LucideIcon; className?: string; children: ReactNode }) {
  return (
    <section aria-label={label} className={cn('hero space-y-4 rounded-3xl p-5 md:p-6', className)}>
      {Drawing && <Drawing aria-hidden="true" className="hero-drawing" />}
      {children}
    </section>
  )
}

/** The small spaced words above the large amount. */
export function HeroLabel({ icon: Icon, children }: { icon?: LucideIcon; children: ReactNode }) {
  return <p className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground">{Icon && <Icon aria-hidden="true" className="h-4 w-4" />}{children}</p>
}

/** The large amount. A long one gets smaller instead of using two lines or leaving the card. */
export function HeroAmount({ children, tone = 'plain', as: Tag = 'p' }: { children: string; tone?: Tone; as?: 'p' | 'h2' }) {
  return <Tag style={{ '--letters': Math.max(children.length, 5) } as CSSProperties} className={cn('hero-amount mt-1.5 font-black tabular-nums tracking-tight', TONES[tone])}>{children}</Tag>
}

export interface HeroFigure { label: string; value: string; tone?: Tone; icon?: LucideIcon }

/** Smaller amounts in a box of their own, two beside each other, or all of them where there is room. A very long amount takes the whole line. */
export function HeroFigures({ figures, className }: { figures: HeroFigure[]; className?: string }) {
  return (
    <dl className={cn('flex flex-wrap gap-x-3 gap-y-3 rounded-2xl border border-border/60 bg-muted/50 p-4', className)}>
      {figures.map(({ label, value, tone = 'plain', icon: Icon }) => (
        <div key={label} className={cn('hero-figure', figures.length === 3 && 'hero-third')}>
          <dt className="flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-muted-foreground">{Icon && <Icon aria-hidden="true" className={cn('h-3.5 w-3.5', TONES[tone])} />}{label}</dt>
          <dd className={cn('mt-0.5 text-base font-bold tabular-nums min-[360px]:text-lg', TONES[tone])}>{value}</dd>
        </div>
      ))}
    </dl>
  )
}
