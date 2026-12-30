import { useEffect, useRef } from 'react'
import { useSyncState } from '@/hooks/use-sync-state'
import { hideToast, toast } from '@/hooks/use-toast'

const count = (amount: number, one: string, many: string) => `${amount} ${amount === 1 ? one : many}`
const ID = 'sync'

/**
 * Says what changed: offline, sending after a wait, saved again, or refused by the server.
 * The sync button always shows the same, so nothing on the page has to make room for it.
 */
export function useSyncToasts(onReview: () => void) {
  const { state, online, failed, waiting } = useSyncState()
  const held = waiting > 0 && (state === 'offline' || state === 'waiting')
  const waited = useRef(false)
  const review = useRef(onReview)
  useEffect(() => { review.current = onReview })

  useEffect(() => {
    if (!online) toast({ id: ID, title: 'You’re offline', description: 'You can keep working.', variant: 'info', duration: 5000, minor: true })
  }, [online])

  // Changes that had to wait are worth a word when they leave and when they have arrived.
  useEffect(() => {
    if (held) { waited.current = true; return }
    if (!waited.current || !online || failed) return
    if (waiting) toast({ id: ID, title: `Sending ${count(waiting, 'change', 'changes')}`, variant: 'loading', duration: null, minor: true })
    else { waited.current = false; toast({ id: ID, title: 'All saved', duration: 2500, minor: true }) }
  }, [held, waiting, online, failed])

  // Stays until the person looks at it.
  useEffect(() => {
    if (!failed) return
    waited.current = false
    toast({ id: ID, title: count(failed, 'change needs you', 'changes need you'), description: failed === 1 ? 'The server did not accept it. It is still safe on this device.' : 'The server did not accept them. They are still safe on this device.', variant: 'destructive', duration: null, actions: [{ label: 'Review', onClick: () => review.current() }] })
    return () => hideToast(ID)
  }, [failed])
}
