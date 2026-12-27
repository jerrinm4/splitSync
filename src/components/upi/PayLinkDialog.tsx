import { useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { Copy, Download, Link as LinkIcon, Share2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { useUpdateTrip } from '@/features/trips/hooks/useTrip'
import { useTripAccess } from '@/features/trips/hooks/useTripAccess'
import { useUpiSettings } from '@/features/upi/hooks/useUpiSettings'
import { useOnline } from '@/hooks/use-online'
import { useToast } from '@/hooks/use-toast'
import { downloadFile } from '@/lib/export'
import { copyText, payUrl, shareText } from '@/lib/share'
import { formatUpiAmount, upiMessage } from '@/lib/upi'
import type { TripDetails, UpiSettings } from '@/types/trip'
import { UpiQrImage } from './UpiQrImage'

// Three buttons share one line. The icons go first when a phone is too narrow for both.
const ACTION = 'h-10 flex-auto gap-1.5 px-2 text-xs max-[359px]:[&>svg]:hidden'

function PayActions({ trip, settings }: { trip: TripDetails; settings: UpiSettings }) {
  const canChange = useTripAccess(trip).can('sharing')
  const updateTrip = useUpdateTrip()
  const online = useOnline()
  const { toast } = useToast()
  const [image, setImage] = useState<File>()
  const url = trip.share_enabled && trip.share_token ? payUrl(trip.share_token) : undefined
  const message = upiMessage({ amountPaise: settings.amount_paise, note: settings.note, eventName: trip.name, upiId: settings.upi_id, url })
  const files = image && typeof navigator.canShare === 'function' && navigator.canShare({ files: [image] }) ? [image] : undefined

  const turnOn = async () => {
    try { await updateTrip.mutateAsync({ tripId: trip.id, updates: { share_token: trip.share_token || crypto.randomUUID(), share_enabled: true } }) }
    catch { toast({ title: 'The link was not turned on', description: 'Check your connection and try again.', variant: 'destructive' }) }
  }

  return (
    <div className="space-y-3">
      {settings.show_qr
        ? <UpiQrImage settings={settings} eventName={trip.name} onImage={setImage} />
        : <p className="break-words text-center text-sm text-foreground"><strong className="block text-2xl">{formatUpiAmount(settings.amount_paise)}</strong> to {settings.payee_name}</p>}
      {!url && canChange && <p className="text-center text-xs text-muted-foreground">With the link on, anyone who has it can also see the expenses.</p>}
      <div className="flex gap-2">
        {url && <Button type="button" className={ACTION} onClick={async () => { if (await copyText(url, 'Copy this payment link:')) toast({ title: 'Payment link copied' }) }}><Copy /> Copy link</Button>}
        {!url && canChange && <Button type="button" className={ACTION} disabled={!online || updateTrip.isPending} onClick={() => { void turnOn() }}><LinkIcon /> {updateTrip.isPending ? 'Turning on...' : 'Turn on link'}</Button>}
        {typeof navigator.share === 'function' && (files || url) && (
          <Button type="button" variant="outline" className={ACTION} onClick={() => { void shareText({ files, text: message }) }}><Share2 /> Share</Button>
        )}
        {settings.show_qr && <Button type="button" variant="outline" className={ACTION} disabled={!image} onClick={() => { if (image) downloadFile(image, image.name, image.type) }}><Download /> Download</Button>}
      </div>
      {url && trip.share_pin && <p className="text-center text-xs text-muted-foreground">People need your sharing PIN to open the link.</p>}
    </div>
  )
}

function PayLinkBody({ trip }: { trip: TripDetails }) {
  const { data: upi, isLoading, refetch } = useUpiSettings(trip.id)
  const { isOwner } = useTripAccess(trip)

  if (upi === undefined) return isLoading
    ? <p className="text-sm text-muted-foreground">Loading...</p>
    : <div role="alert" className="space-y-3"><p className="text-sm">UPI collection could not be loaded.</p><Button variant="outline" size="sm" onClick={() => { void refetch() }}>Try again</Button></div>
  if (upi?.enabled) return <PayActions trip={trip} settings={upi} />
  return (
    <div className="space-y-3">
      <p className="text-sm text-foreground">{!isOwner ? 'UPI collection is off. Only the owner can turn it on.' : upi ? 'UPI collection is off.' : 'Add your UPI ID and the amount first.'}</p>
      {isOwner && <Button asChild className="w-full"><Link to="/trips/$tripId/settings" params={{ tripId: trip.id }} hash="upi">{upi ? 'Open settings' : 'Set up UPI'}</Link></Button>}
    </div>
  )
}

export function PayLinkDialog({ trip, children }: { trip: TripDetails; children: ReactNode }) {
  return (
    <Dialog>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="glass border border-border/50 p-5 sm:max-w-xs">
        <DialogHeader>
          <DialogTitle>UPI payment</DialogTitle>
          <DialogDescription className="sr-only">Copy the payment link, or share or download the QR code.</DialogDescription>
        </DialogHeader>
        <PayLinkBody trip={trip} />
      </DialogContent>
    </Dialog>
  )
}
