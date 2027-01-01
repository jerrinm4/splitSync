import { useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'

/** One line of the sheet. With more to show it opens with a tap, so the page stays short. */
export function Fold({ title, count, detail, value, unit, children }: { title: ReactNode; /** Beside the title, such as how many people. */ count?: string; detail?: ReactNode; value?: ReactNode; /** Below the value. */ unit?: string; children?: ReactNode }) {
  const [open, setOpen] = useState(false)
  const line = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block break-words text-sm font-semibold leading-snug">{title}{count && <span className="font-normal text-muted-foreground"> · {count}</span>}</span>
        {detail && <span className="mt-0.5 block text-xs text-muted-foreground">{detail}</span>}
      </span>
      {value && <span className="shrink-0 text-right text-sm font-bold">{value}{unit && <span className="block text-xs font-normal text-muted-foreground">{unit}</span>}</span>}
    </>
  )
  if (!children) return <li className="flex items-center gap-3 py-2.5">{line}</li>
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="-mx-2 flex min-h-12 w-[calc(100%+1rem)] items-center gap-2 rounded-xl px-2 py-2.5 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {line}<ChevronDown aria-hidden="true" className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      {open && <div className="pb-3">{children}</div>}
    </li>
  )
}
