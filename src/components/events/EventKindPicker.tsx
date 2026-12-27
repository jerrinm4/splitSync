import { EVENT_KINDS, eventKind, type EventKind } from '@/lib/event-kinds'

export function EventKindPicker({ value, onChange }: { value: EventKind; onChange: (kind: EventKind) => void }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">What is it for?</legend>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {EVENT_KINDS.map(({ id, label, icon: Icon }) => (
          <label key={id} className={`flex min-h-16 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border px-1 py-2 text-xs font-medium sm:text-sm transition-colors focus-within:ring-2 focus-within:ring-ring ${value === id ? 'border-primary bg-primary/10 text-foreground' : 'border-border bg-background/50 text-muted-foreground hover:bg-muted'}`}>
            <input type="radio" name="event-kind" value={id} checked={value === id} onChange={() => onChange(id)} className="sr-only" />
            <Icon className={`h-5 w-5 ${value === id ? 'text-primary' : ''}`} />{label}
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
