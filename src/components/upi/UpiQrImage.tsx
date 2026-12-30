import { useEffect, useRef, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { exportFilename } from '@/lib/export'
import { formatUpiAmount, upiPictureLink } from '@/lib/upi'
import { drawUpiImage } from '@/lib/upi-image'
import { cn } from '@/lib/utils'
import type { UpiSettings } from '@/types/trip'

/** Keeps the place of a picture that is not drawn yet. */
export const UpiQrPlace = ({ className }: { className?: string }) => <div className={cn('mx-auto aspect-[2/3] max-h-[50dvh] max-w-full rounded-xl bg-muted', className)} />

/** Shows the picture that is saved or sent, and hands it over once it is ready. It is made on this device, so it also works offline. */
export function UpiQrImage({ settings, eventName, fileName = eventName, onImage, className }: { settings: UpiSettings; eventName: string; fileName?: string; onImage: (image: File | undefined) => void; className?: string }) {
  const { upi_id: upiId, payee_name: payeeName, amount_paise: amountPaise, note } = settings
  const qr = useRef<SVGSVGElement>(null)
  const [url, setUrl] = useState<string>()
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let made: string | undefined
    let closed = false
    const canvas = document.createElement('canvas')
    try {
      // The library draws the background first and the code second.
      const path = qr.current?.querySelectorAll('path')[1]?.getAttribute('d')
      if (!qr.current || !path) throw new Error('The QR code is missing')
      drawUpiImage(canvas, { path, squares: qr.current.viewBox.baseVal.width }, { eventName, payeeName, upiId, amountPaise, note })
      canvas.toBlob(blob => {
        if (closed) return
        if (!blob) { setFailed(true); return }
        const url = made = URL.createObjectURL(blob)
        const picture = new Image()
        picture.src = url
        // Shown only once it can be painted, so there is never an empty space where the QR code should be.
        void picture.decode().catch(() => { /* The page shows what it can. */ }).then(() => {
          if (closed) return
          setUrl(url)
          onImage(new File([blob], exportFilename(`${fileName}-UPI-QR`, 'png'), { type: 'image/png' }))
        })
      }, 'image/png')
    } catch {
      setFailed(true)
    }
    return () => { closed = true; onImage(undefined); if (made) URL.revokeObjectURL(made) }
  }, [eventName, fileName, payeeName, upiId, amountPaise, note, onImage])

  if (failed) return <p role="alert" className="text-sm text-foreground">The QR image could not be made in this browser. Send the link instead.</p>
  return (
    <>
      <QRCodeSVG ref={qr} value={upiPictureLink({ upiId, payeeName, amountPaise, note })} level="M" marginSize={4} className="hidden" aria-hidden="true" />
      {url
        ? <img src={url} decoding="sync" alt={`UPI QR code to pay ${formatUpiAmount(amountPaise)} to ${payeeName}`} className={cn('mx-auto max-h-[50dvh] max-w-full rounded-xl', className)} />
        : <UpiQrPlace className={className} />}
    </>
  )
}
