import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useOnline } from '@/hooks/use-online'
import { describeOperation, type OutboxEntry } from '@/lib/offline/operations'
import { discardEntry, retryEntry, useOutbox } from '@/lib/offline/outbox'
import type { TripDetails } from '@/types/trip'

const count = (amount: number, one: string, many: string) => `${amount} ${amount === 1 ? one : many}`

/** Marks an item whose latest change has not reached the server. */
export function PendingBadge({ show }: { show?: boolean }) {
  return show ? <Badge variant="outline" className="shrink-0 border-amber-500/50 text-amber-800 dark:text-amber-300">Waiting to sync</Badge> : null
}

export function OfflineNotice() {
  return useOnline() ? null
    : <p role="status" className="bg-amber-100 text-amber-950 px-4 py-2 text-center text-sm">You’re offline. This page needs the internet to load and update.</p>
}

export function SyncStatus() {
  const online = useOnline()
  const entries = useOutbox()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<string>()
  const [slow, setSlow] = useState(false)
  const failed = entries.filter(entry => entry.status === 'failed').length
  const waiting = entries.length - failed

  // A normal online save takes a moment; only mention it when it is taking long.
  useEffect(() => {
    const timer = setTimeout(() => setSlow(waiting > 0), waiting > 0 ? 3000 : 0)
    return () => clearTimeout(timer)
  }, [waiting])

  const act = async (entry: OutboxEntry, action: typeof retryEntry) => {
    setBusy(entry.id)
    try { await action(entry) } finally { setBusy(undefined) }
  }
  if (online && !failed && !(slow && waiting)) return null

  return (
    <section aria-label="Sync status" className="shrink-0 bg-amber-100 text-amber-950 px-4 py-2 text-sm flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
      <p role="status">
        {!online && 'You’re offline. Showing saved trips. '}
        {waiting > 0 && `${count(waiting, 'change is', 'changes are')} waiting to sync. `}
        {failed > 0 && <strong>{count(failed, 'change needs', 'changes need')} attention.</strong>}
      </p>
      {entries.length > 0 && <button type="button" className="font-semibold underline underline-offset-2" onClick={() => setOpen(true)}>Review</button>}
      <Dialog open={open && entries.length > 0} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Changes not synced yet</DialogTitle>
            <DialogDescription>These are saved on this device and are sent when the app is open with internet.</DialogDescription>
          </DialogHeader>
          <ul className="divide-y divide-border">
            {entries.map(entry => {
              const trip = queryClient.getQueryData<TripDetails>(['trips', entry.tripId])
              const label = describeOperation(entry, trip)
              return (
                <li key={entry.id} className="py-3 space-y-2">
                  <div>
                    <p className="text-sm font-semibold break-words">{label}</p>
                    <p className="text-xs text-muted-foreground">{trip?.name ? `${trip.name}, ` : ''}{format(new Date(entry.createdAt), 'MMM d, h:mm a')}</p>
                  </div>
                  {entry.status === 'failed' ? (
                    <>
                      <p role="alert" className="text-sm text-destructive">{entry.conflict ? 'Someone else changed this while you were offline. Their version is on the server.' : entry.error}</p>
                      <div className="flex gap-2">
                        <Button size="sm" disabled={!online || !!busy} aria-label={`${entry.conflict ? 'Keep mine' : 'Try again'}: ${label}`} onClick={() => { void act(entry, retryEntry) }}>{entry.conflict ? 'Keep mine' : 'Try again'}</Button>
                        <Button size="sm" variant="outline" disabled={!!busy} aria-label={`Discard mine: ${label}`} onClick={() => { void act(entry, discardEntry) }}>Discard mine</Button>
                      </div>
                    </>
                  ) : <p className="text-xs text-muted-foreground">Waiting to sync</p>}
                </li>
              )
            })}
          </ul>
        </DialogContent>
      </Dialog>
    </section>
  )
}
