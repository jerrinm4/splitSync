import { CloudOff, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useOnline } from '@/hooks/use-online'

export function LoadError({ retry }: { retry: () => unknown }) {
  const online = useOnline()
  return (
    <section role="alert" className="mx-auto flex max-w-md flex-col items-center gap-4 px-6 py-12 text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-secondary"><CloudOff aria-hidden="true" className="h-6 w-6" /></span>
      <h1 className="text-2xl font-bold">Could not load this page</h1>
      <p className="text-muted-foreground">{online ? 'Check your connection and try again. The event may also have been removed or your access changed.' : 'You’re offline, and this page is not saved on this device yet. Connect to the internet and try again.'}</p>
      <Button onClick={() => { void retry() }}><RefreshCw /> Try again</Button>
    </section>
  )
}
