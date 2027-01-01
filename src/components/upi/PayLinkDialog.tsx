import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { Copy, Download, Share2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Slides } from '@/components/ui/slides'
import { useTripAccess } from '@/features/trips/hooks/useTripAccess'
import { useUpiSettings } from '@/features/upi/hooks/useUpiSettings'
import { useToast } from '@/hooks/use-toast'
import { downloadFile } from '@/lib/export'
import { copyText, payUrl, shareText } from '@/lib/share'
import { formatUpiAmount, parseUpiAmount, upiAmountError, upiMessage } from '@/lib/upi'
import { upiChoices, type UpiChoice } from '@/lib/upi-choices'
import type { TripDetails, UpiSettings } from '@/types/trip'
import { UpiQrImage, UpiQrPlace } from './UpiQrImage'

// Three buttons share one line. The icons go first when a phone is too narrow for both.
const ACTION = 'flex-auto gap-1.5 px-2 text-xs max-[359px]:[&>svg]:hidden'

const CUSTOM = 'custom'
const CUSTOM_NAME = 'Custom'
const DRAW_AFTER_MS = 300

interface AmountProps { settings: UpiSettings; choice: UpiChoice; eventName: string; draw: boolean; className?: string; onImage: (id: string, image: File | undefined) => void }

/** One amount as a picture with a QR code, or in words when the QR code is off. */
function Amount({ settings, choice: { id, label, amountPaise, note }, eventName, draw, className, onImage }: AmountProps) {
  const keep = useCallback((image: File | undefined) => onImage(id, image), [id, onImage])
  const own = useMemo(() => ({ ...settings, amount_paise: amountPaise, note }), [settings, amountPaise, note])

  if (!settings.show_qr) return <p className="break-words rounded-xl bg-muted/60 px-3 py-6 text-center text-sm text-foreground"><strong className="block text-2xl">{amountPaise === null ? 'Any amount' : formatUpiAmount(amountPaise)}</strong> to {settings.payee_name}{note.trim() && <span className="mt-1 block text-muted-foreground">{note}</span>}</p>
  return draw ? <UpiQrImage settings={own} eventName={eventName} fileName={id === 'saved' ? eventName : `${eventName}-${label}`} onImage={keep} className={className} /> : <UpiQrPlace className={className} />
}

function PayActions({ trip, settings }: { trip: TripDetails; settings: UpiSettings }) {
  const { toast } = useToast()
  const amountId = useId()
  const choices = useMemo(() => upiChoices(trip, settings), [trip, settings])
  const [current, setCurrent] = useState(choices[0]!.id)
  const [typed, setTyped] = useState('')
  const [drawn, setDrawn] = useState<number>()
  const [images, setImages] = useState<Record<string, File | undefined>>({})
  const onImage = useCallback((id: string, image: File | undefined) => setImages(all => ({ ...all, [id]: image })), [])

  // Drawing takes a moment, so the pictures are made one after another, ready before someone swipes there.
  const [drawnTo, setDrawnTo] = useState(0)
  if (images[choices[drawnTo]?.id ?? ''] && drawnTo < choices.length - 1) setDrawnTo(drawnTo + 1)

  const typedPaise = parseUpiAmount(typed)
  const problem = upiAmountError(typedPaise)
  // Not at every key, because drawing the picture would slow down typing.
  useEffect(() => {
    const timer = setTimeout(() => setDrawn(problem ? undefined : typedPaise), DRAW_AFTER_MS)
    return () => clearTimeout(timer)
  }, [typedPaise, problem])

  const at = current === CUSTOM ? choices.length : Math.max(choices.findIndex(({ id }) => id === current), 0)
  const chosen: UpiChoice | undefined = at < choices.length ? choices[at] : problem ? undefined : { id: CUSTOM, label: CUSTOM_NAME, amountPaise: typedPaise, note: settings.note }
  const image = chosen && (chosen.id !== CUSTOM || drawn === typedPaise) ? images[chosen.id] : undefined
  const url = chosen && settings.pay_token ? payUrl(settings.pay_token, chosen.amountPaise === settings.amount_paise ? undefined : chosen.amountPaise) : undefined
  const files = image && typeof navigator.canShare === 'function' && navigator.canShare({ files: [image] }) ? [image] : undefined
  const share = () => { if (chosen) void shareText({ files, text: upiMessage({ amountPaise: chosen.amountPaise, note: chosen.note, eventName: trip.name, upiId: settings.upi_id, url }) }) }

  const custom = (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor={amountId}>Any amount (₹)</Label>
        <Input id={amountId} tabIndex={at === choices.length ? undefined : -1} inputMode="decimal" autoComplete="off" placeholder="500" value={typed} aria-invalid={!!typed.trim() && !!problem} aria-describedby={typed.trim() && problem ? `${amountId}-error` : undefined}
          onChange={event => setTyped(event.target.value)} className="text-lg font-semibold" />
        {typed.trim() && problem && <p id={`${amountId}-error`} role="alert" className="text-sm text-destructive">{problem}</p>}
      </div>
      {drawn
        ? <Amount settings={settings} choice={{ id: CUSTOM, label: CUSTOM_NAME, amountPaise: drawn, note: settings.note }} eventName={trip.name} draw onImage={onImage} className="max-h-[38dvh]" />
        : <p className="grid min-h-40 place-items-center rounded-xl border border-dashed border-border px-4 text-center text-sm text-muted-foreground">{settings.show_qr ? 'Type an amount to get its QR code and link.' : 'Type an amount to get its link.'}</p>}
    </div>
  )

  return (
    <div className="space-y-3">
      <Slides label="Amount" current={current} onChange={setCurrent} slides={[
        ...choices.map((choice, index) => ({ id: choice.id, name: choice.label, content: <Amount settings={settings} choice={choice} eventName={trip.name} draw={index <= drawnTo || index === at} onImage={onImage} /> })),
        { id: CUSTOM, name: CUSTOM_NAME, content: custom },
      ]} />
      <p className="text-center text-xs text-muted-foreground">{settings.pay_token ? 'Separate from the shared expenses link. Only shows payment details.' : 'The payment link will appear once saved online.'}</p>
      <div className="flex gap-2">
        {settings.pay_token && <Button type="button" className={ACTION} disabled={!url} onClick={async () => { if (url && await copyText(url, 'Copy this payment link:')) toast({ title: 'Payment link copied', description: chosen && (chosen.amountPaise === null ? 'People type the amount themselves.' : `Asks for ${formatUpiAmount(chosen.amountPaise)}.`) }) }}><Copy /> Copy link</Button>}
        {typeof navigator.share === 'function' && (settings.pay_token || (settings.show_qr && typeof navigator.canShare === 'function')) && (
          <Button type="button" variant="outline" className={ACTION} disabled={!files && !url} onClick={share}><Share2 /> Share</Button>
        )}
        {settings.show_qr && <Button type="button" variant="outline" className={ACTION} disabled={!image} onClick={() => { if (image) downloadFile(image, image.name, image.type) }}><Download /> Download</Button>}
      </div>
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
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>UPI payment</DialogTitle>
          <DialogDescription className="sr-only">Choose an amount, then copy its payment link, or share or download its QR code.</DialogDescription>
        </DialogHeader>
        <PayLinkBody trip={trip} />
      </DialogContent>
    </Dialog>
  )
}
