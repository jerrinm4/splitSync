import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** One line of a list: a picture, what it is, and its amount. The amount moves below when the name needs the space. */
export function ListRow({ leading, title, detail, trailing, className }: { leading?: ReactNode; title: ReactNode; detail?: ReactNode; trailing?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex min-h-14 items-center gap-3 py-2.5', className)}>
      {leading}
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
        <div className="min-w-0 flex-[1_1_8rem]">
          <div className="text-sm font-semibold leading-snug">{title}</div>
          {detail && <div className="mt-0.5 text-xs text-muted-foreground">{detail}</div>}
        </div>
        {trailing && <div className="shrink-0 text-right text-sm font-semibold">{trailing}</div>}
      </div>
    </div>
  )
}
