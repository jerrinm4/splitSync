import { useEffect, useState } from 'react'
import { loadToasts, useSpokenToast } from '@/hooks/use-toast'
import { loadQuietly } from '@/lib/app-update'

const SPOKEN_FOR_MS = 1500
const FIRST_PAGE_FIRST_MS = 1000

/** Shows messages, and reads out the last one. It forgets the text after that, so nobody comes across an old one later. */
export function Toaster() {
  const { text, count } = useSpokenToast()
  const [done, setDone] = useState(0)
  const [View, setView] = useState<typeof import('sileo').Toaster>()

  useEffect(() => {
    const timer = setTimeout(() => setDone(count), SPOKEN_FOR_MS)
    return () => clearTimeout(timer)
  }, [count])

  // Tries again with the next message when it could not be loaded.
  useEffect(() => {
    if (View) return
    const timer = setTimeout(() => { Promise.all([loadQuietly(() => import('sileo')), loadToasts()]).then(([{ Toaster: loaded }]) => setView(() => loaded)).catch(() => {}) }, count ? 0 : FIRST_PAGE_FIRST_MS)
    return () => clearTimeout(timer)
  }, [View, count])

  return <>
    <p role="status" aria-live="polite" className="sr-only">{text && count > done ? `Notification: ${text}` : ''}</p>
    {View && <View />}
  </>
}
