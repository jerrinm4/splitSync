import { useEffect, useRef, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { exportFilename } from '@/lib/export'
import { formatUpiAmount, upiPictureLink } from '@/lib/upi'
import { drawUpiImage } from '@/lib/upi-image'
import type { UpiSettings } from '@/types/trip'

/** Shows the picture that is saved or sent, and hands it over once it is ready. It is made on this device, so it also works offline. */
export function UpiQrImage({ settings, eventName, onImage }: { settings: UpiSettings; eventName: string; onImage: (image: File | undefined) => void }) {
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
        made = URL.createObjectURL(blob)
        setUrl(made)
        onImage(new File([blob], exportFilename(`${eventName}-UPI-QR`, 'png'), { type: 'image/png' }))
      }, 'image/png')
    } catch {
      setFailed(true)
    }
    return () => { closed = true; onImage(undefined); if (made) URL.revokeObjectURL(made) }
  }, [eventName, payeeName, upiId, amountPaise, note, onImage])

  if (failed) return <p role="alert" className="text-sm text-foreground">The QR image could not be made in this browser. Send the link instead.</p>
  return (
    <>
      <QRCodeSVG ref={qr} value={upiPictureLink({ upiId, payeeName, amountPaise, note })} level="M" marginSize={4} className="hidden" aria-hidden="true" />
      {url
        ? <img src={url} alt={`UPI QR code to pay ${formatUpiAmount(amountPaise)} to ${payeeName}`} className="mx-auto max-h-[60dvh] max-w-full rounded-xl sm:max-w-64" />
        : <div className="mx-auto aspect-[2/3] max-h-[60dvh] max-w-full rounded-xl bg-muted sm:max-w-64" />}
    </>
  )
}
