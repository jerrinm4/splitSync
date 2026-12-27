import { useEffect, useState } from 'react'
import { useCheckTripPin } from '@/features/trips/hooks/useSharedTrip'
import { useOnline } from '@/hooks/use-online'
import { isConnectionError } from '@/lib/offline/send'

export type SharedStatus = 'loading' | 'offline' | 'pin' | 'wrong-pin' | 'missing' | 'ready'
interface SharedQuery { data: unknown; error: Error | null; isLoading: boolean; refetch: () => unknown }

/** Everything a page behind a shared link needs before it can show its data: the PIN, and what to show meanwhile. */
export function useSharedLink(shareToken: string) {
  const check = useCheckTripPin(shareToken)
  const [pin, setPin] = useState<string>()
  const online = useOnline()
  const open = check.data === false || (check.data === true && pin !== undefined)

  const getStatus = (query: SharedQuery): SharedStatus => {
    const error = query.error || check.error
    if (check.isLoading || (open && query.isLoading)) return 'loading'
    if (!query.data && (!online || (error && isConnectionError(error))) && (check.data !== true || pin)) return 'offline'
    if (check.data && (!pin || query.error)) return query.error ? 'wrong-pin' : 'pin'
    return query.error || !query.data ? 'missing' : 'ready'
  }
  return { token: open ? shareToken : '', pin, setPin, getStatus, retry: (query: SharedQuery) => { void (open ? query.refetch() : check.refetch()) } }
}

/** Shared pages start in light mode; the app itself starts in dark mode. */
export function useSharedTheme() {
  const [isDark, setIsDark] = useState(() => localStorage.getItem('app-theme') === 'dark')
  useEffect(() => {
    localStorage.setItem('app-theme', isDark ? 'dark' : 'light')
    document.documentElement.classList.toggle('dark', isDark)
    document.documentElement.classList.toggle('light', !isDark)
  }, [isDark])
  return { isDark, setIsDark }
}
