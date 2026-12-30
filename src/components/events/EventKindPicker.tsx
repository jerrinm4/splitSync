import { cn } from '@/lib/utils'
import { EVENT_KINDS, eventKind, type EventKind } from '@/lib/event-kinds'

export function EventKindPicker({ value, onChange }: { value: EventKind; onChange: (kind: EventKind) => void }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">What is it for?</legend>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {EVENT_KINDS.map(({ id, label, icon: Icon }) => (
          <label key={id} className={cn('relative flex min-h-16 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border px-1 py-2 text-sm font-medium transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring', value === id ? 'border-primary bg-primary/10' : 'border-border text-muted-foreground hover:bg-accent')}>
            <input type="radio" name="event-kind" value={id} checked={value === id} onChange={() => onChange(id)} className="sr-only" />
            <Icon aria-hidden="true" className={cn('h-5 w-5', value === id && 'text-primary')} />{label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function EventKindIcon({ kind, className }: { kind: string | null | undefined; className?: string }) {
  const Icon = eventKind(kind).icon
  return <Icon aria-hidden="true" className={className} />
}
