import { useEffect, useState, useSyncExternalStore } from 'react'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { hideToast, toast } from '@/hooks/use-toast'
import { applyUpdate, checkForUpdate, useUpdateStatus } from '@/lib/app-update'

const ID = 'update'

/** Whether a pop-up is open. Radix marks the page while one is. */
function usePopUpOpen() {
  return useSyncExternalStore(notify => {
    const observer = new MutationObserver(notify)
    observer.observe(document.body, { attributes: true, attributeFilter: ['data-scroll-locked'] })
    return () => observer.disconnect()
  }, () => document.body.hasAttribute('data-scroll-locked'))
}

/** Stays until answered. "Later" hides it until the app is opened again. It waits while a pop-up is open, so it never lands on something being filled in. */
export function UpdatePrompt() {
  const status = useUpdateStatus()
  const [later, setLater] = useState(false)

  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') setLater(false) }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  const popUpOpen = usePopUpOpen()
  const show = status === 'updating' || (status === 'ready' && !later && !popUpOpen)
  useEffect(() => {
    if (!show) return
    if (status === 'updating') toast({ id: ID, title: 'Updating', variant: 'loading', duration: null })
    else toast({
      id: ID, title: 'New version ready', description: 'Updating takes a few seconds.', variant: 'info', duration: null,
      actions: [{ label: 'Later', quiet: true, onClick: () => setLater(true) }, { label: 'Update now', onClick: () => { void applyUpdate() } }],
    })
    return () => hideToast(ID)
  }, [show, status])
  return null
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
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <p className="whitespace-nowrap"><span className="sr-only">Version: </span>{version}</p>
        {status === 'ready'
          ? <Button variant="link" size="sm" className="-mr-2 px-2 text-xs" onClick={() => { void applyUpdate() }}>Update now</Button>
          : <Button variant="link" size="sm" className="-mr-2 px-2 text-xs" disabled={busy} onClick={() => { void checkForUpdate(true) }}><RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} /> Check for updates</Button>}
      </div>
      <p aria-live="polite">{MESSAGES[status]}</p>
    </div>
  )
}
