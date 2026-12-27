import { Link } from '@tanstack/react-router'
import { Button } from '@/components/ui/button'

/** Shown when a co-admin opens a page for something the owner has not allowed. */
export function NoAccess({ tripId, action }: { tripId: string; action: string }) {
  return (
    <section className="mx-auto max-w-md space-y-4 p-6 text-center">
      <h1 className="text-2xl font-bold">You cannot {action}</h1>
      <p className="text-muted-foreground">Ask the event owner to change your access.</p>
      <Button asChild><Link to="/trips/$tripId/expenses" params={{ tripId }}>Back to expenses</Link></Button>
    </section>
  )
}
