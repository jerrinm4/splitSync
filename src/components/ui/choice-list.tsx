import { useId, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

export interface Choice<T extends string> { value: T; label: string; help?: ReactNode; /** At the right, such as an amount. */ side?: ReactNode; disabled?: boolean; /** A field that belongs to this choice. Only there while it is chosen. */ children?: ReactNode }

/** One choice out of a few that each need a line of text. */
export function ChoiceList<T extends string>({ title, value, onChange, choices }: { title: string; value: T; onChange: (value: T) => void; choices: Choice<T>[] }) {
  const name = useId()
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-sm font-semibold">{title}</legend>
      <div className="divide-y divide-border overflow-hidden rounded-xl border border-border">
        {choices.map(({ value: id, label, help, side, disabled, children }) => (
          <div key={id} className={cn(value === id && 'bg-primary/10')}>
            <label className={cn('flex min-h-12 items-center gap-3 px-3 py-2 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-inset has-[:focus-visible]:ring-ring', disabled ? 'text-muted-foreground' : 'cursor-pointer hover:bg-accent')}>
              <input type="radio" name={name} value={id} checked={value === id} disabled={disabled} onChange={() => onChange(id)} aria-describedby={help ? `${name}-${id}` : undefined} className="peer sr-only" />
              <span aria-hidden="true" className={cn('grid h-5 w-5 shrink-0 place-items-center rounded-full border-2', value === id ? 'border-primary' : 'border-muted-foreground', disabled && 'opacity-50')}>{value === id && <span className="h-2.5 w-2.5 rounded-full bg-primary" />}</span>
              <span className="min-w-0 flex-1"><span className="block font-medium">{label}</span>{help && <span id={`${name}-${id}`} className="block text-xs text-muted-foreground">{help}</span>}</span>
              {side && <span className="shrink-0 font-semibold tabular-nums">{side}</span>}
            </label>
            {value === id && children && <div className="px-3 pb-3 pl-11">{children}</div>}
          </div>
        ))}
      </div>
    </fieldset>
  )
}
