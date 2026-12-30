import { CloudAlert, CloudCheck, CloudOff, CloudUpload, type LucideIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { useOnline } from '@/hooks/use-online'
import { useSyncState, type SyncState } from '@/hooks/use-sync-state'
import { useSaveDelayed } from '@/lib/offline/outbox'
import { cn } from '@/lib/utils'

const count = (amount: number, one: string, many: string) => `${amount} ${amount === 1 ? one : many}`

/** Marks an item whose latest change is stuck on this device. A normal online save finishes in a moment and shows nothing. */
export function PendingBadge({ show, children = 'Waiting to sync' }: { show?: boolean; children?: string }) {
  const online = useOnline()
  const delayed = useSaveDelayed()
  return show && (!online || delayed) ? <Badge variant="warning" className="shrink-0 gap-1"><CloudUpload aria-hidden="true" className="h-3 w-3" />{children}</Badge> : null
}

export function OfflineNotice() {
  return useOnline() ? null
    : <p role="status" className="flex items-center justify-center gap-2 border-b border-border bg-secondary px-4 py-2 text-center text-sm text-secondary-foreground"><CloudOff aria-hidden="true" className="h-4 w-4 shrink-0" />You’re offline. This page needs the internet to load and update.</p>
}

const LOOK: Record<SyncState, { icon: LucideIcon; label: string; tone: string }> = {
  saved: { icon: CloudCheck, label: 'All saved', tone: 'text-muted-foreground' },
  sending: { icon: CloudUpload, label: 'Saving', tone: 'text-muted-foreground' },
  waiting: { icon: CloudUpload, label: 'Waiting', tone: 'text-warning' },
  offline: { icon: CloudOff, label: 'Offline', tone: 'text-foreground' },
  attention: { icon: CloudAlert, label: 'Check', tone: 'text-negative' },
}

/** Always answers "is everything saved?". The words are left out only on a phone when there is nothing to say. */
export function SyncButton({ onClick, wide = false, className, iconClassName }: { onClick: () => void; /** With words, for the menu. */ wide?: boolean; className?: string; iconClassName?: string }) {
  const { state, entries } = useSyncState()
  const { icon: Icon, label, tone } = LOOK[state]
  const quiet = state === 'saved' || state === 'sending'
  const number = quiet ? 0 : entries.length
  return (
    <button type="button" onClick={onClick} aria-label={`Sync: ${label}${number ? `, ${count(number, 'change', 'changes')} not sent` : ''}`} className={cn(
      !wide && 'flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-foreground/5 px-3 text-sm font-medium transition-colors hover:bg-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      className, tone,
    )}>
      <span className={iconClassName}><Icon aria-hidden="true" className="h-5 w-5 shrink-0" /></span>
      {(wide || !quiet) && <span>{label}</span>}
      {number > 0 && <span className="ml-0.5 min-w-5 rounded-full bg-foreground px-1.5 py-0.5 text-center text-xs font-bold leading-none text-background">{number}</span>}
    </button>
  )
}
