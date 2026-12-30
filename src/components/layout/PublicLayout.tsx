import { Outlet, useLocation } from '@tanstack/react-router'
import { OfflineNotice } from '@/components/layout/SyncStatus'

export default function PublicLayout() {
  const { pathname } = useLocation()
  return (
    <div className="flex min-h-[100dvh] flex-col">
      <div aria-hidden="true" className="status-bar-space" />
      {/* The login page says it next to the buttons that need it. */}
      {pathname !== '/login' && <OfflineNotice />}
      <main className="flex flex-1 items-center justify-center p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <div className="page w-full max-w-5xl"><Outlet /></div>
      </main>
    </div>
  )
}
