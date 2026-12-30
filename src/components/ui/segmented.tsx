import { useId, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

interface SegmentedProps<T extends string> {
  /** Read out by screen readers, and shown nowhere. */
  label: string
  value: T
  onChange: (value: T) => void
  options: readonly { value: T; label: string; icon?: ReactNode }[]
  className?: string
  disabled?: boolean
}

/** One choice out of a few that all fit on the screen. All are equally wide where that fits, and a word is never split. */
export function Segmented<T extends string>({ label, value, onChange, options, className, disabled }: SegmentedProps<T>) {
  const name = useId()
  return (
    <div role="radiogroup" aria-label={label} className={cn('grid grid-flow-col auto-cols-[minmax(max-content,1fr)] gap-1 rounded-xl bg-muted p-1', className)}>
      {options.map(option => (
        <label key={option.value} className={cn(
          'relative flex min-h-9 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1 text-sm font-medium leading-tight text-muted-foreground transition-colors max-[359px]:px-1 max-[359px]:text-xs md:min-h-8',
          "after:absolute after:inset-x-0 after:-inset-y-1 after:content-[''] hover:text-foreground has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
          value === option.value && 'bg-card text-foreground shadow-sm ring-1 ring-border',
          disabled && 'pointer-events-none opacity-50',
        )}>
          <input type="radio" className="sr-only" name={name} value={option.value} checked={value === option.value} disabled={disabled} onChange={() => onChange(option.value)} />
          {option.icon}
          {option.label}
        </label>
      ))}
    </div>
  )
}
