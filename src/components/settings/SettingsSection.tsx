import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'

/** A titled group of settings. Rows inside are separated by lines. */
export function SettingsSection({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-2">
      <h2 className="flex items-center gap-2 px-1 text-base font-semibold text-foreground"><Icon aria-hidden="true" className="h-4 w-4 text-primary" /> {title}</h2>
      <div className="divide-y divide-border rounded-xl border border-border bg-card">{children}</div>
    </section>
  )
}

/** One setting: what it is on the left, how to change it on the right, and anything larger below. */
export function SettingsRow({ title, help, action, children }: { title: ReactNode; help?: ReactNode; action?: ReactNode; children?: ReactNode }) {
  return (
    <div className="space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="min-w-0 flex-[1_1_12rem]">
          <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground break-words">{title}</h3>
          {help && <div className="mt-0.5 text-sm text-muted-foreground break-words">{help}</div>}
        </div>
        {action && <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
      </div>
      {children}
    </div>
  )
}
