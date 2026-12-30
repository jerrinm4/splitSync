import { cn } from '@/lib/utils'

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-xl bg-muted', className)} />
}

/** The outline of a page while it loads. Saved pages open at once, so this only shows on a first visit. */
export function PageSkeleton({ hero = false, rows = 5 }: { hero?: boolean; rows?: number }) {
  return (
    <div aria-busy="true" className="mx-auto w-full max-w-6xl space-y-4">
      <p className="sr-only">Loading...</p>
      <Skeleton className="h-8 w-40" />
      {hero && <Skeleton className="h-36 w-full rounded-2xl" />}
      <div className="space-y-2 rounded-2xl border border-border bg-card p-4">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="flex items-center gap-3 py-1.5">
            <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
            <div className="flex-1 space-y-2"><Skeleton className="h-3.5 w-1/2" /><Skeleton className="h-3 w-1/3" /></div>
            <Skeleton className="h-4 w-14" />
          </div>
        ))}
      </div>
    </div>
  )
}
