import { useEffect, useState } from 'react'
import { Check, CloudAlert, CloudCheck, CloudOff, CloudUpload, type LucideIcon } from 'lucide-react'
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
export function SyncButton({ onClick, wide = false }: { onClick: () => void; wide?: boolean }) {
  const { state, entries } = useSyncState()
  const { icon: Icon, label, tone } = LOOK[state]
  const quiet = state === 'saved' || state === 'sending'
  const number = quiet ? 0 : entries.length
  return (
    <button type="button" onClick={onClick} aria-label={`Sync: ${label}${number ? `, ${count(number, 'change', 'changes')} not sent` : ''}`} className={cn(
      'flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-xl px-2.5 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      tone, !quiet && !wide && 'bg-secondary', wide && 'h-11 w-full justify-start gap-3 px-3 md:h-9',
    )}>
      <Icon aria-hidden="true" className={cn('h-5 w-5 shrink-0', wide && 'h-4 w-4')} />
      {(wide || !quiet) && <span>{label}</span>}
      {number > 0 && <span className="ml-0.5 min-w-5 rounded-full bg-foreground px-1.5 py-0.5 text-center text-xs font-bold leading-none text-background">{number}</span>}
    </button>
  )
}

const DONE_FOR_MS = 2500

/** A calm line above the page, only while there is something to know. It ends with a short "All saved" after changes that had to wait. */
export function SyncStatus({ onReview }: { onReview: () => void }) {
  const { state, online, entries, failed, waiting } = useSyncState()
  const [phase, setPhase] = useState<'none' | 'held' | 'done'>('none')
  const held = waiting > 0 && (state === 'offline' || state === 'waiting' || !online)
  // Remember that changes had to wait, so that sending them and finishing can be shown too.
  if (held && phase !== 'held') setPhase('held')
  if (!held && phase === 'held' && !waiting) setPhase(online && !failed ? 'done' : 'none')
  useEffect(() => {
    if (phase !== 'done') return
    const timer = setTimeout(() => setPhase('none'), DONE_FOR_MS)
    return () => clearTimeout(timer)
  }, [phase])

  const sending = online && waiting > 0 && phase === 'held' && state !== 'waiting'
  if (online && !failed && phase === 'none') return null
  const Icon = failed ? CloudAlert : !online ? CloudOff : sending || state === 'waiting' ? CloudUpload : Check

  return (
    <section aria-label="Sync status" className="flex shrink-0 items-center justify-center gap-x-3 border-b border-border bg-secondary px-4 py-1.5 text-sm text-secondary-foreground">
      <Icon aria-hidden="true" className={cn('h-4 w-4 shrink-0', failed ? 'text-negative' : online && !waiting ? 'text-positive' : 'text-muted-foreground')} />
      <p role="status" className="min-w-0 py-1">
        {!online && (waiting || failed ? 'You’re offline. ' : 'You’re offline. You can keep working.')}
        {sending ? `Sending ${count(waiting, 'change', 'changes')}...` : waiting > 0 && `${count(waiting, 'change is', 'changes are')} waiting to sync. `}
        {failed > 0 && <strong>{count(failed, 'change needs', 'changes need')} attention.</strong>}
        {online && !failed && !waiting && 'All saved'}
      </p>
      {entries.length > 0 && !sending && <button type="button" className="relative font-semibold text-primary underline underline-offset-2 after:absolute after:-inset-3 after:content-['']" onClick={onReview}>Review</button>}
    </section>
  )
}
