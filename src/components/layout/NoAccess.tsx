import { Link } from '@tanstack/react-router'
import { Lock } from 'lucide-react'
import { Button } from '@/components/ui/button'

/** Shown when a co-admin opens a page for something the owner has not allowed. */
export function NoAccess({ tripId, action }: { tripId: string; action: string }) {
  return (
    <section className="mx-auto flex max-w-md flex-col items-center gap-4 px-6 py-12 text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-secondary"><Lock aria-hidden="true" className="h-6 w-6" /></span>
      <h1 className="text-2xl font-bold">You cannot {action}</h1>
      <p className="text-muted-foreground">Ask the event owner to change your access.</p>
      <Button asChild><Link to="/trips/$tripId/expenses" params={{ tripId }}>Back to expenses</Link></Button>
    </section>
  )
}
