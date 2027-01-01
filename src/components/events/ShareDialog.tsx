import type { ReactNode } from 'react'
import { Share2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useUpdateTrip } from '@/features/trips/hooks/useTrip'
import { useTripAccess } from '@/features/trips/hooks/useTripAccess'
import { useOnline } from '@/hooks/use-online'
import { useToast } from '@/hooks/use-toast'
import { copyText, shareText, shareUrl } from '@/lib/share'
import type { Trip, TripDetails } from '@/types/trip'

const SHOWN = [
  { key: 'share_show_people', label: 'People', help: 'What each person paid, and what they owe or get back.' },
  { key: 'share_show_per_head', label: 'Amount per head', help: 'For each group, when they are different.' },
  { key: 'share_show_split', label: 'Split of every expense', help: 'Who shares each expense, and how much.' },
] as const

export function ShareDialog({ trip, children }: { trip: TripDetails; children: ReactNode }) {
  const canChange = useTripAccess(trip).can('sharing')
  const updateTrip = useUpdateTrip()
  const online = useOnline()
  const { toast } = useToast()
  const link = shareUrl(trip)

  const change = async (updates: Partial<Trip>, failure: string, success?: string) => {
    try {
      await updateTrip.mutateAsync({ tripId: trip.id, updates })
      if (success) toast({ title: success })
    } catch {
      toast({ title: failure, description: 'Check your connection and try again.', variant: 'destructive' })
    }
  }

  return (
    <Dialog>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Share event</DialogTitle>
          <DialogDescription>
            Anyone with this link can see the expenses of <strong>{trip.name}</strong>, and what is collected, spent and left. Receipt images are only for the owner and admins. Your UPI payment link is managed separately.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-5">
          {!canChange && <p className="text-sm text-foreground">Your access does not include changing the shared link or its PIN. Ask the event owner.</p>}
          {trip.pending && <p className="text-sm"><strong>Not sent yet.</strong> This event is only on this device. You can share it once it is sent.</p>}
          {canChange && !online && !trip.pending && <p className="text-sm text-foreground"><strong>Needs internet.</strong> The link and PIN can be changed when you are back online.</p>}
          <div className="flex items-center justify-between gap-4 rounded-xl border border-border p-4">
            <div>
              <Label htmlFor="is_shared" className="font-semibold">Shared link</Label>
              <p className="mt-0.5 text-sm text-muted-foreground">Let others see this event with the link below.</p>
            </div>
            <Switch id="is_shared" checked={trip.share_enabled} disabled={!canChange || updateTrip.isPending || !online || trip.pending}
              onCheckedChange={share_enabled => { void change({ share_token: trip.share_token || crypto.randomUUID(), share_enabled }, 'Sharing was not updated') }} />
          </div>

          {trip.share_enabled && trip.share_token && <>
            {/* A server without an update does not know its switch yet. */}
            {SHOWN.some(({ key }) => trip[key] !== undefined) && <fieldset className="divide-y divide-border rounded-xl border border-border px-4">
              <legend className="sr-only">What the link also shows</legend>
              {SHOWN.filter(({ key }) => trip[key] !== undefined).map(({ key, label, help }) => (
                <div key={key} className="flex items-center justify-between gap-4 py-3">
                  <div>
                    <Label htmlFor={key} className="font-semibold">{label}</Label>
                    <p id={`${key}-help`} className="mt-0.5 text-sm text-muted-foreground">{help}</p>
                  </div>
                  <Switch id={key} checked={!!trip[key]} aria-describedby={`${key}-help`} disabled={!canChange || updateTrip.isPending || !online}
                    onCheckedChange={checked => { void change({ [key]: checked }, 'Sharing was not updated') }} />
                </div>
              ))}
            </fieldset>}
            <div className="flex items-center gap-2">
              <Input aria-label="Share link" readOnly value={link} onFocus={event => event.target.select()} className="font-mono text-muted-foreground" />
              <Button className="shrink-0" onClick={async () => { if (await copyText(link, 'Copy this link to share:')) toast({ title: 'Link copied to clipboard' }) }}>Copy</Button>
              {typeof navigator.share === 'function' && (
                <Button variant="outline" size="icon" aria-label="Send link" title="Send link" onClick={() => { void shareText({ title: trip.name, text: `See the shared expenses for ${trip.name}`, url: link }) }}><Share2 /></Button>
              )}
            </div>
            {!canChange && trip.share_pin && <p className="text-sm text-muted-foreground">People also need the sharing PIN to open it.</p>}
            {canChange && <div className="space-y-2 border-t border-border pt-4">
              <Label htmlFor="share-pin">Sharing PIN (optional)</Label>
              <Input id="share-pin" type="password" autoComplete="off" disabled={!online} defaultValue={trip.share_pin || ''} aria-describedby="share-pin-help" className="font-mono"
                onBlur={event => {
                  const pin = event.target.value.trim()
                  if (pin !== (trip.share_pin || '')) void change({ share_pin: pin || null }, 'PIN was not saved', 'Sharing PIN saved')
                }} />
              <p id="share-pin-help" className="text-xs text-muted-foreground">People must enter it to open the link. Tap outside the box to save.</p>
            </div>}
          </>}
        </div>
      </DialogContent>
    </Dialog>
  )
}
