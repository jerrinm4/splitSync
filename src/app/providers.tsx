import type { ReactNode } from 'react'
import { useIsRestoring } from '@tanstack/react-query'
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import { RouterProvider } from '@tanstack/react-router'
import { router } from './router'
import { BrandMark } from '@/components/layout/BrandMark'
import { Toaster } from '@/components/ui/toaster'
import { UpdatePrompt } from '@/components/layout/UpdatePrompt'
import { persistOptions, queryClient, savedTripsRestored, startOffline } from '@/lib/offline/cache'
import { useOutboxReady } from '@/lib/offline/outbox'

startOffline()

/** Waits for the trips and changes saved on this device, so pages never flash an empty state first. */
function SavedData({ children }: { children: ReactNode }) {
  const restoring = useIsRestoring()
  const outboxReady = useOutboxReady()
  if (restoring || !outboxReady) return <div className="flex min-h-[100dvh] items-center justify-center"><BrandMark className="h-16 w-16 animate-pulse" /><p className="sr-only">Loading...</p></div>
  return children
}

export function Providers() {
  return (
    <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions} onSuccess={savedTripsRestored} onError={savedTripsRestored}>
      <SavedData><RouterProvider router={router} /></SavedData>
      <Toaster />
      <UpdatePrompt />
    </PersistQueryClientProvider>
  )
}
