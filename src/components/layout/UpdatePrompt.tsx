import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { applyUpdate, checkForUpdate, useUpdateStatus } from '@/lib/app-update'

/** Stays until answered. "Later" hides it until the app is opened again. An open pop-up blocks taps outside it, so this waits until it closes. */
export function UpdatePrompt() {
  const status = useUpdateStatus()
  const [later, setLater] = useState(false)

  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') setLater(false) }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  if (status !== 'updating' && (status !== 'ready' || later)) return null
  return (
    <section role="status" aria-label="App update" className="fixed inset-x-3 top-[calc(env(safe-area-inset-top)+0.75rem)] z-[90] mx-auto flex max-w-md flex-wrap [body[data-scroll-locked]_&]:hidden items-center gap-3 rounded-2xl border border-border bg-popover p-3 shadow-xl">
      <p className="flex-1 min-w-40 text-sm text-foreground"><strong>New version ready.</strong> Updating takes a few seconds.</p>
      <div className="flex gap-2">
        <Button size="sm" variant="ghost" disabled={status === 'updating'} onClick={() => setLater(true)}>Later</Button>
        <Button size="sm" disabled={status === 'updating'} onClick={() => { void applyUpdate() }}>{status === 'updating' ? 'Updating...' : 'Update now'}</Button>
      </div>
    </section>
  )
}

const MESSAGES = {
  idle: '', checking: 'Checking...', downloading: 'Getting the new version...', ready: 'A new version is ready.', updating: 'Updating...',
  current: 'You have the latest version.', failed: 'Could not update. Check your internet and try again in a minute.',
}
const version = new Date(__BUILD_TIME__).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

/** Shown in the menu, so anyone can see which version a phone is using. */
export function AppVersion() {
  const status = useUpdateStatus()
  const busy = status === 'checking' || status === 'downloading' || status === 'updating'
  return (
    <div className="px-1 text-xs text-muted-foreground">
      <div className="flex items-center justify-between gap-2">
        <p><span className="sr-only">Version: </span>{version}</p>
        {status === 'ready'
          ? <Button variant="link" size="sm" className="-mr-2 px-2 text-xs" onClick={() => { void applyUpdate() }}>Update now</Button>
          : <Button variant="link" size="sm" className="-mr-2 px-2 text-xs" disabled={busy} onClick={() => { void checkForUpdate(true) }}><RefreshCw className={`w-3 h-3 mr-1.5 ${busy ? 'animate-spin' : ''}`} /> Check for updates</Button>}
      </div>
      <p aria-live="polite">{MESSAGES[status]}</p>
    </div>
  )
}
