import { Link, useLocation } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { EVENT_TABS, eventPageOf } from '@/lib/event-pages'
import { cn } from '@/lib/utils'

/** Phones only: the four pages people use most, where a thumb reaches. */
export function TabBar({ tripId }: { tripId: string }) {
  const page = eventPageOf(useLocation().pathname)
  return (
    <nav aria-label="Event pages" data-tab-bar className="z-30 grid shrink-0 grid-cols-4 border-t border-border bg-card px-1 pb-[env(safe-area-inset-bottom)] md:hidden">
      {EVENT_TABS.map(({ to, page: id, label, icon: Icon }) => (
        <Link key={to} to={to} params={{ tripId }} activeOptions={{ exact: !id }} className={cn(
          'flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
          page === id ? 'font-semibold text-primary' : 'text-muted-foreground',
        )}>
          <span className={cn('flex h-7 w-14 items-center justify-center rounded-full transition-colors', page === id && 'bg-primary/15')}><Icon aria-hidden="true" className="h-5 w-5" /></span>
          {label}
        </Link>
      ))}
    </nav>
  )
}

/** Phones only: the one thing people open the app for. Larger screens have the same button at the top of the page. */
export function AddExpenseButton({ tripId }: { tripId: string }) {
  return (
    <Link to="/trips/$tripId/expenses/new" params={{ tripId }} aria-label="Add expense" data-fab className="absolute bottom-4 right-4 z-20 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-black/25 transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background md:hidden">
      <Plus aria-hidden="true" className="h-7 w-7" />
    </Link>
  )
}
