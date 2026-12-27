import { useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { Copy, Pencil, Smartphone } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useToast } from '@/hooks/use-toast'
import { copyText } from '@/lib/share'
import { formatUpiAmount, parseUpiAmount, upiAmountError, upiPaymentLink } from '@/lib/upi'
import type { UpiSettings } from '@/types/trip'

export function UpiPayCard({ settings }: { settings: Omit<UpiSettings, 'trip_id' | 'enabled'> }) {
  const { toast } = useToast()
  const [customPaise, setCustomPaise] = useState<number>()
  const [draft, setDraft] = useState<string>()
  const [error, setError] = useState<string>()

  const amountPaise = settings.allow_amount_edit && customPaise ? customPaise : settings.amount_paise
  const amount = formatUpiAmount(amountPaise)
  const link = upiPaymentLink({ upiId: settings.upi_id, payeeName: settings.payee_name, amountPaise, note: settings.note })

  const applyAmount = (event: React.FormEvent) => {
    event.preventDefault()
    const paise = parseUpiAmount(draft || '')
    const problem = upiAmountError(paise)
    setError(problem)
    if (problem) return
    setCustomPaise(paise)
    setDraft(undefined)
  }

  const copyId = async () => {
    if (await copyText(settings.upi_id, 'Copy this UPI ID:')) toast({ title: 'UPI ID copied' })
  }

  return (
    <section aria-label="Pay by UPI" className="rounded-2xl border border-border bg-card p-5">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
        <div className="flex-1 min-w-0 space-y-4">
          <div>
            <h2 className="text-2xl font-bold text-foreground">Pay {amount}</h2>
            {settings.note && <p className="text-sm text-foreground mt-1 break-words">{settings.note}</p>}
            <p className="text-sm text-muted-foreground mt-1 break-words">To {settings.payee_name}</p>
          </div>

          {settings.allow_amount_edit && (draft === undefined ? (
            <Button type="button" variant="outline" size="sm" onClick={() => setDraft((amountPaise / 100).toString())}><Pencil className="w-4 h-4 mr-2" /> Edit amount</Button>
          ) : (
            <form onSubmit={applyAmount} noValidate className="space-y-2">
              <Label htmlFor="upi-custom-amount">Amount in rupees</Label>
              <div className="flex gap-2">
                <Input id="upi-custom-amount" inputMode="decimal" autoFocus value={draft} aria-invalid={!!error} aria-describedby={error ? 'upi-custom-error' : undefined}
                  onChange={event => { setDraft(event.target.value); setError(undefined) }} className="max-w-40" />
                <Button type="submit">Update</Button>
                <Button type="button" variant="ghost" onClick={() => { setDraft(undefined); setError(undefined) }}>Cancel</Button>
              </div>
              {error && <p id="upi-custom-error" role="alert" className="text-sm text-destructive">{error}</p>}
            </form>
          ))}

          {settings.show_link && draft === undefined && (
            <div className="space-y-1.5">
              <Button asChild className="h-auto min-h-9 w-full whitespace-normal sm:w-auto"><a href={link}><Smartphone className="w-4 h-4 mr-1" /> Pay {amount} with a UPI app</a></Button>
              <p className="text-xs text-muted-foreground">Opens the UPI app on your phone. If it does not open or refuses, {settings.show_qr ? 'scan the QR code or copy the UPI ID' : 'copy the UPI ID'}.</p>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="min-w-0 break-all text-foreground">{settings.upi_id}</span>
            <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={() => { void copyId() }}><Copy className="w-4 h-4 mr-2" /> Copy UPI ID</Button>
          </div>
        </div>

        {settings.show_qr && draft === undefined && (
          <div className="mx-auto shrink-0 text-center space-y-2 sm:mx-0">
            <QRCodeSVG value={link} size={184} level="M" marginSize={4} title={`UPI QR code to pay ${amount} to ${settings.payee_name}`} className="rounded-xl" />
            <p className="text-xs text-muted-foreground">Scan with any UPI app</p>
          </div>
        )}
      </div>
    </section>
  )
}
