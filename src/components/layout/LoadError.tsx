import { Button } from '@/components/ui/button'
import { useOnline } from '@/hooks/use-online'

export function LoadError({ retry }: { retry: () => unknown }) {
  const online = useOnline()
  return (
    <section role="alert" className="mx-auto max-w-md space-y-4 p-6 text-center">
      <h1 className="text-2xl font-bold">Could not load this page</h1>
      <p className="text-muted-foreground">{online ? 'Check your connection and try again. The event may also have been removed or your access changed.' : 'You’re offline, and this page is not saved on this device yet. Connect to the internet and try again.'}</p>
      <Button onClick={() => { void retry() }}>Try again</Button>
    </section>
  )
}
