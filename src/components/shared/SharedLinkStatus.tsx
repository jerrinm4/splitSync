import { useState } from 'react'
import { Link2Off, Lock, WifiOff, type LucideIcon } from 'lucide-react'
import { BrandMark } from '@/components/layout/BrandMark'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { SharedStatus } from '@/features/trips/hooks/useSharedLink'

const Circle = ({ icon: Icon }: { icon: LucideIcon }) => <span className="grid h-14 w-14 place-items-center rounded-full bg-primary/10 text-primary"><Icon aria-hidden="true" className="h-6 w-6" /></span>

/** What a shared link shows until its page can open. */
export function SharedLinkStatus({ status, onPin, onRetry }: { status: Exclude<SharedStatus, 'ready'>; onPin: (pin: string) => void; onRetry: () => void }) {
  const [draft, setDraft] = useState('')
  const box = 'mx-auto flex max-w-sm flex-col items-center gap-4 text-center'

  if (status === 'loading') return <div className={box}><BrandMark className="h-16 w-16 animate-pulse" /><p className="text-sm text-muted-foreground">Loading…</p></div>
  if (status === 'offline') return (
    <div role="alert" className={box}>
      <Circle icon={WifiOff} />
      <h1 className="text-xl font-bold">Connect to the internet to open this link</h1>
      <p className="text-sm text-muted-foreground">Shared pages are not saved on this device. The link itself may still be fine.</p>
      <Button onClick={onRetry}>Try again</Button>
    </div>
  )
  if (status === 'missing') return (
    <div className={box}>
      <Circle icon={Link2Off} />
      <h1 className="text-xl font-bold">Link unavailable</h1>
      <p className="text-sm text-muted-foreground">This link may have been disabled or doesn't exist.</p>
    </div>
  )
  return (
    <div className={box}>
      <Circle icon={Lock} />
      <div className="space-y-1">
        <h1 className="text-xl font-bold">Protected link</h1>
        <p className="text-sm text-muted-foreground">Enter PIN to continue</p>
      </div>
      <form onSubmit={event => { event.preventDefault(); if (draft) onPin(draft) }} className="w-full space-y-3">
        <Input aria-label="PIN" type="password" placeholder="••••" value={draft} onChange={event => setDraft(event.target.value)} aria-invalid={status === 'wrong-pin'} className="h-14 bg-card text-center text-xl tracking-[0.5em] md:h-14 md:text-xl" autoFocus />
        {status === 'wrong-pin' && <p role="alert" className="text-sm text-destructive">Wrong PIN. Try again.</p>}
        <Button type="submit" size="lg" className="w-full">Unlock</Button>
      </form>
    </div>
  )
}
