import { Link } from '@tanstack/react-router'
import { Lock } from 'lucide-react'
import { Button } from '@/components/ui/button'

/** Shown when a co-admin opens a page for something the owner has not allowed, and for every expense of a closed event. */
export function NoAccess({ tripId, action, closed }: { tripId: string; action: string; closed?: boolean }) {
  return (
    <section className="mx-auto flex max-w-md flex-col items-center gap-4 px-6 py-12 text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-secondary"><Lock aria-hidden="true" className="h-6 w-6" /></span>
      <h1 className="text-2xl font-bold">{closed ? 'This event is closed' : `You cannot ${action}`}</h1>
      <p className="text-muted-foreground">{closed ? 'Its expenses cannot change any more. It can be opened again on the closing sheet.' : 'Ask the event owner to change your access.'}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button asChild variant={closed ? 'outline' : 'default'}><Link to="/trips/$tripId/expenses" params={{ tripId }}>Back to expenses</Link></Button>
        {closed && <Button asChild><Link to="/trips/$tripId/closing" params={{ tripId }}>Closing sheet</Link></Button>}
      </div>
    </section>
  )
}
