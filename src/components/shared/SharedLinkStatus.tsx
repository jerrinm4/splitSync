import { useState } from 'react'
import { Lock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { SharedStatus } from '@/features/trips/hooks/useSharedLink'

/** What a shared link shows until its page can open. */
export function SharedLinkStatus({ status, onPin, onRetry }: { status: Exclude<SharedStatus, 'ready'>; onPin: (pin: string) => void; onRetry: () => void }) {
  const [draft, setDraft] = useState('')

  if (status === 'loading') return (
    <div className="flex justify-center items-center min-h-[100dvh] bg-muted/20">
      <div className="flex flex-col items-center gap-3">
        <div className="w-8 h-8 border-3 border-primary border-t-transparent rounded-full animate-spin" />
        <p className="text-sm text-muted-foreground font-medium">Loading…</p>
      </div>
    </div>
  )

  if (status === 'offline') return (
    <div className="flex flex-col justify-center items-center min-h-[100dvh] bg-muted/20 p-5">
      <div role="alert" className="text-center space-y-3">
        <h1 className="text-lg font-bold text-foreground">Connect to the internet to open this link</h1>
        <p className="text-sm text-muted-foreground">Shared pages are not saved on this device. The link itself may still be fine.</p>
        <Button onClick={onRetry}>Try again</Button>
      </div>
    </div>
  )

  if (status === 'missing') return (
    <div className="flex flex-col justify-center items-center min-h-[100dvh] bg-muted/20 p-5">
      <div className="text-center">
        <h1 className="text-lg font-bold text-foreground">Link unavailable</h1>
        <p className="text-sm text-muted-foreground mt-1">This link may have been disabled or doesn't exist.</p>
      </div>
    </div>
  )

  return (
    <div className="min-h-[100dvh] bg-muted/20 flex items-center justify-center p-5">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center mb-4">
            <Lock className="w-7 h-7 text-primary" />
          </div>
          <h1 className="text-xl font-bold text-foreground">Protected link</h1>
          <p className="text-sm text-muted-foreground mt-1">Enter PIN to continue</p>
        </div>
        <form onSubmit={event => { event.preventDefault(); if (draft) onPin(draft) }} className="space-y-3">
          <Input aria-label="PIN" type="password" placeholder="••••" value={draft} onChange={event => setDraft(event.target.value)}
            className="text-center text-xl tracking-[0.5em] h-12 bg-card border-border" autoFocus />
          {status === 'wrong-pin' && <p role="alert" className="text-sm text-destructive text-center">Wrong PIN. Try again.</p>}
          <Button type="submit" className="w-full h-11 font-semibold text-sm">Unlock</Button>
        </form>
      </div>
    </div>
  )
}
