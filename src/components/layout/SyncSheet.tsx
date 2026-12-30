import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { format, formatDistanceToNow } from 'date-fns'
import { Check, CloudAlert, CloudCheck, CloudOff, CloudUpload, Globe, RefreshCw } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmModal } from '@/components/ui/confirm-modal'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useSyncState, type SyncState } from '@/hooks/use-sync-state'
import { copiesLogin } from '@/lib/offline/login-storage'
import { describeOperation, localTrip, relatedEntries, type OutboxEntry } from '@/lib/offline/operations'
import { discardEntry, retryEntry } from '@/lib/offline/outbox'
import type { TripDetails } from '@/types/trip'

const HEADLINES: Record<SyncState, { icon: typeof CloudCheck; title: string; tone: string }> = {
  saved: { icon: CloudCheck, title: 'Everything is saved', tone: 'text-positive' },
  sending: { icon: CloudUpload, title: 'Saving your changes', tone: 'text-primary' },
  waiting: { icon: CloudUpload, title: 'The connection is weak', tone: 'text-warning' },
  offline: { icon: CloudOff, title: 'You’re offline', tone: 'text-foreground' },
  attention: { icon: CloudAlert, title: 'Some changes need you', tone: 'text-negative' },
}
const OFFLINE_OK = ['Create events', 'Add and change expenses, people and categories', 'Wallet money and cash given to people', 'Balances, PDF and Excel files']
const NEEDS_INTERNET = ['Shared link, PIN and co-admins', 'Deleting an event that was sent', 'Receipt photos']

interface Props { onOpenChange: (open: boolean) => void; tripId?: string; onRefresh: () => Promise<unknown> }

/** What is on this device, what still has to be sent, and what to do about it. */
export function SyncSheet({ open, ...props }: Props & { open: boolean }) {
  // The app has this on every page, so nothing is worked out while it is closed.
  return <Dialog open={open} onOpenChange={props.onOpenChange}><DialogContent><SyncDetails {...props} /></DialogContent></Dialog>
}

function SyncDetails({ onOpenChange, tripId, onRefresh }: Props) {
  const { state, online, entries } = useSyncState()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [busy, setBusy] = useState<string>()
  const [dropping, setDropping] = useState<OutboxEntry>()
  const { icon: Icon, title, tone } = HEADLINES[state]
  const updatedAt = queryClient.getQueryState(tripId ? ['trips', tripId] : ['trips'])?.dataUpdatedAt || queryClient.getQueryState(['trips'])?.dataUpdatedAt

  const run = async (id: string, action: () => Promise<unknown>) => {
    setBusy(id)
    try { await action() } finally { setBusy(undefined) }
  }
  const discard = async (entry: OutboxEntry) => {
    // Its page is about to disappear.
    if (entry.operation.kind === 'trip.create' && entry.tripId === tripId) {
      localStorage.removeItem('lastSelectedTrip')
      onOpenChange(false)
      await navigate({ to: '/trips', search: { all: true } })
    }
    await discardEntry(entry)
  }
  const inside = dropping ? relatedEntries(entries, dropping).length - 1 : 0
  // Each event once, however many changes it has.
  const events = useMemo(() => new Map([...new Set(entries.map(entry => entry.tripId))].map(id => [id, localTrip(queryClient.getQueryData<TripDetails>(['trips', id]), entries, id)])), [entries, queryClient])

  return (
    <>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Icon aria-hidden="true" className={`h-5 w-5 shrink-0 ${tone}`} />{title}</DialogTitle>
          <DialogDescription>
            {entries.length ? `Your changes are safe on this device. They are sent when there is internet${copiesLogin ? ', usually even if you close the app' : ' and the app is open'}.` : online ? 'You see the newest numbers.' : 'You can keep working. Changes are sent when you are back online.'}
            {!!updatedAt && <span className="block">Last updated {formatDistanceToNow(updatedAt, { addSuffix: true })}.</span>}
          </DialogDescription>
        </DialogHeader>

        {entries.length > 0 && (
          <ul aria-label="Changes not sent yet" className="divide-y divide-border rounded-2xl border border-border bg-card px-4">
            {entries.map(entry => {
              const trip = events.get(entry.tripId)
              const label = describeOperation(entry, trip)
              return (
                <li key={entry.id} className="space-y-2 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">{label}</p>
                      <p className="text-xs text-muted-foreground">{trip?.name && entry.operation.kind !== 'trip.create' ? `${trip.name}, ` : ''}{format(new Date(entry.createdAt), 'd MMM, h:mm a')}</p>
                    </div>
                    {entry.status === 'pending' && <Badge variant="warning" className="shrink-0">Waiting</Badge>}
                  </div>
                  {entry.status === 'failed' && (
                    <>
                      <p role="alert" className="text-sm text-negative">{entry.conflict ? 'Someone else changed this before yours was sent. Their version is on the server.' : entry.error}</p>
                      <div className="flex gap-2">
                        <Button size="sm" disabled={!online || !!busy} aria-label={`${entry.conflict ? 'Keep mine' : 'Try again'}: ${label}`} onClick={() => { void run(entry.id, () => retryEntry(entry)) }}>{entry.conflict ? 'Keep mine' : 'Try again'}</Button>
                        <Button size="sm" variant="outline" disabled={!!busy} aria-label={`Discard mine: ${label}`} onClick={() => { if (entry.operation.kind === 'trip.create') setDropping(entry); else void run(entry.id, () => discard(entry)) }}>Discard mine</Button>
                      </div>
                    </>
                  )}
                </li>
              )
            })}
          </ul>
        )}

        <Button variant={entries.length ? 'default' : 'outline'} disabled={!online || !!busy} onClick={() => { void run('all', onRefresh) }}>
          <RefreshCw className={busy === 'all' ? 'animate-spin' : ''} /> {!online ? 'Needs internet' : busy === 'all' ? 'Working...' : entries.length ? 'Send now' : 'Get the newest numbers'}
        </Button>

        <div className="grid gap-4 border-t border-border pt-4 text-sm sm:grid-cols-2">
          <div>
            <h3 className="mb-1.5 font-semibold">Works offline</h3>
            <ul className="space-y-1 text-muted-foreground">{OFFLINE_OK.map(item => <li key={item} className="flex gap-2"><Check aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-positive" />{item}</li>)}</ul>
          </div>
          <div>
            <h3 className="mb-1.5 font-semibold">Needs internet</h3>
            <ul className="space-y-1 text-muted-foreground">{NEEDS_INTERNET.map(item => <li key={item} className="flex gap-2"><Globe aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />{item}</li>)}</ul>
          </div>
        </div>

        <ConfirmModal isOpen={!!dropping} onClose={() => setDropping(undefined)} onConfirm={() => discard(dropping!)} confirmLabel="Discard event"
          title="Discard this event?" description={`It was never sent, so it exists only on this device.${inside ? ` The ${count(inside)} inside it ${inside === 1 ? 'is' : 'are'} deleted too.` : ''} This cannot be undone.`} />
    </>
  )
}

const count = (amount: number) => `${amount} ${amount === 1 ? 'change' : 'changes'}`
