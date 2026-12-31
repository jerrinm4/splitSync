import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { hasPerHead, moneyBoard, type MoneyView } from '@/lib/expected'
import type { TripDetails } from '@/types/trip'

const KEY = 'money-view:'
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }

/** Per head or actual cost, remembered for each event on this device. Without an amount per head there is nothing to choose. */
export function useMoneyView(trip: TripDetails | undefined) {
  const id = trip?.id
  const saved = useSyncExternalStore(subscribe, () => id ? localStorage.getItem(KEY + id) : null, () => null)
  const canChoose = !!trip && hasPerHead(trip)
  const view: MoneyView = canChoose && saved !== 'ACTUAL' ? 'PER_HEAD' : 'ACTUAL'
  const choose = useCallback((next: MoneyView) => {
    if (id) localStorage.setItem(KEY + id, next)
    listeners.forEach(listener => listener())
  }, [id])
  return { view, choose, canChoose }
}

/** Every amount about people and the wallet, the same on all pages. */
export function useMoneyBoard(trip: TripDetails): ReturnType<typeof moneyBoard>
export function useMoneyBoard(trip: TripDetails | undefined): ReturnType<typeof moneyBoard> | undefined
export function useMoneyBoard(trip: TripDetails | undefined) {
  const { view } = useMoneyView(trip)
  return useMemo(() => trip && moneyBoard(trip, view), [trip, view])
}
