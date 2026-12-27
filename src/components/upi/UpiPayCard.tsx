import { useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { Copy, Pencil, Smartphone } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useToast } from '@/hooks/use-toast'
import { parseUpiAmount, upiAmountError, upiPaymentLink } from '@/lib/upi'
import type { UpiSettings } from '@/types/trip'

export function UpiPayCard({ settings }: { settings: Omit<UpiSettings, 'trip_id' | 'enabled'> }) {
  const { toast } = useToast()
  const [customPaise, setCustomPaise] = useState<number>()
  const [draft, setDraft] = useState<string>()
  const [error, setError] = useState<string>()

  const amountPaise = settings.allow_amount_edit && customPaise ? customPaise : settings.amount_paise
  // Show 1,500.50 rather than 1,500.5, because people compare this with their UPI app.
  const amount = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: amountPaise % 100 ? 2 : 0 }).format(amountPaise / 100)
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
    try {
      await navigator.clipboard.writeText(settings.upi_id)
      toast({ title: 'UPI ID copied' })
    } catch { window.prompt('Copy this UPI ID:', settings.upi_id) }
  }

  return (
    <section aria-label="Pay by UPI" className="rounded-2xl border border-border bg-card p-5">
      <div className="flex flex-col sm:flex-row sm:items-center gap-5">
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
              <Button asChild className="w-full sm:w-auto"><a href={link}><Smartphone className="w-4 h-4 mr-2" /> Pay {amount} with a UPI app</a></Button>
              <p className="text-xs text-muted-foreground">Opens the UPI app on your phone. If it does not open or refuses, {settings.show_qr ? 'scan the QR code or copy the UPI ID' : 'copy the UPI ID'}.</p>
            </div>
          )}

          <div className="flex items-center gap-2 text-sm">
            <span className="break-all text-foreground">{settings.upi_id}</span>
            <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={() => { void copyId() }}><Copy className="w-4 h-4 mr-2" /> Copy UPI ID</Button>
          </div>
        </div>

        {settings.show_qr && draft === undefined && (
          <div className="mx-auto sm:mx-0 shrink-0 text-center space-y-2">
            <QRCodeSVG value={link} size={184} level="M" marginSize={4} title={`UPI QR code to pay ${amount} to ${settings.payee_name}`} className="rounded-xl" />
            <p className="text-xs text-muted-foreground">Scan with any UPI app</p>
          </div>
        )}
      </div>
    </section>
  )
}
