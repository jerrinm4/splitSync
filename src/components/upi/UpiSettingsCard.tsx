import { useState } from 'react'
import { IndianRupee } from 'lucide-react'
import { PendingBadge } from '@/components/layout/SyncStatus'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useSaveUpiSettings, useUpiSettings } from '@/features/upi/hooks/useUpiSettings'
import { useToast } from '@/hooks/use-toast'
import { useOutbox } from '@/lib/offline/outbox'
import { isUpiId, parseUpiAmount, UPI_NOTE_LENGTH, upiAmountError } from '@/lib/upi'
import type { UpiSettings } from '@/types/trip'
import { UpiPayCard } from './UpiPayCard'

const SWITCHES = [
  { key: 'show_qr', label: 'Show QR code', help: 'People scan it with any UPI app.' },
  { key: 'show_link', label: 'Show pay button', help: 'Opens the UPI app on a phone with the amount filled in.' },
  { key: 'allow_amount_edit', label: 'Let people edit the amount', help: 'When off, everyone pays the amount above.' },
] as const

function UpiSettingsForm({ tripId, saved, sharing }: { tripId: string; saved: UpiSettings | null; sharing: boolean }) {
  const { toast } = useToast()
  const save = useSaveUpiSettings()
  const [form, setForm] = useState({
    enabled: saved?.enabled ?? false, upi_id: saved?.upi_id ?? '', payee_name: saved?.payee_name ?? '', amount: saved ? String(saved.amount_paise / 100) : '', note: saved?.note ?? '',
    show_qr: saved?.show_qr ?? true, show_link: saved?.show_link ?? true, allow_amount_edit: saved?.allow_amount_edit ?? false,
  })
  const [showErrors, setShowErrors] = useState(false)
  const update = (values: Partial<typeof form>) => setForm(current => ({ ...current, ...values }))

  const amountPaise = parseUpiAmount(form.amount)
  const errors = {
    upi_id: isUpiId(form.upi_id.trim()) ? undefined : 'Enter a UPI ID such as name@bank.',
    payee_name: form.payee_name.trim() ? undefined : 'Enter the name people should see when they pay.',
    amount: upiAmountError(amountPaise),
  }
  const valid = !errors.upi_id && !errors.payee_name && !errors.amount
  const values = {
    enabled: form.enabled, upi_id: form.upi_id.trim(), payee_name: form.payee_name.trim(), amount_paise: amountPaise, note: form.note.trim(),
    show_qr: form.show_qr, show_link: form.show_link, allow_amount_edit: form.allow_amount_edit,
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setShowErrors(true)
    if (!valid) return
    try {
      const { result } = await save.mutateAsync({ tripId, values })
      toast({ title: 'UPI collection saved', description: result === 'waiting' ? 'It will reach the shared link when you are online.' : form.enabled ? sharing ? 'People can now see it on the shared link.' : 'Turn on the shared link so people can see it.' : 'It is hidden from the shared link.' })
    } catch (error) {
      toast({ title: 'UPI collection was not saved', description: error instanceof Error ? error.message : 'Please try again.', variant: 'destructive' })
    }
  }

  const field = (key: 'upi_id' | 'payee_name' | 'amount', label: string, props: React.ComponentProps<typeof Input>) => (
    <div className="space-y-2">
      <Label htmlFor={`upi-${key}`}>{label}</Label>
      <Input id={`upi-${key}`} value={form[key]} onChange={event => update({ [key]: event.target.value })} aria-invalid={showErrors && !!errors[key]}
        aria-describedby={showErrors && errors[key] ? `upi-${key}-error` : undefined} className="bg-background/50" autoComplete="off" {...props} />
      {showErrors && errors[key] && <p id={`upi-${key}-error`} role="alert" className="text-sm text-destructive">{errors[key]}</p>}
    </div>
  )

  return (
    <div className="space-y-6">
    <form onSubmit={submit} noValidate className="space-y-6">
      <div className="flex items-center justify-between gap-4 p-4 rounded-xl border bg-background/50">
        <div>
          <Label htmlFor="upi-enabled" className="font-bold text-base">Collect by UPI</Label>
          <p className="text-sm text-muted-foreground mt-1">{sharing ? 'Shows a pay card at the top of the shared link.' : 'The shared link is off. Turn it on from the trip dashboard (Share Trip) so people can see this.'}</p>
        </div>
        <Switch id="upi-enabled" checked={form.enabled} onCheckedChange={enabled => update({ enabled })} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {field('upi_id', 'UPI ID', { placeholder: 'name@bank', autoCapitalize: 'none', spellCheck: false, inputMode: 'email' })}
        {field('payee_name', 'Payee name', { maxLength: 99 })}
        {field('amount', 'Amount per person (₹)', { inputMode: 'decimal', placeholder: '2000' })}
        <div className="space-y-2">
          <Label htmlFor="upi-note">Note (optional)</Label>
          <Input id="upi-note" value={form.note} maxLength={UPI_NOTE_LENGTH} placeholder="Goa advance" onChange={event => update({ note: event.target.value })} className="bg-background/50" />
        </div>
      </div>
      <div className="divide-y divide-border/50 rounded-xl border bg-background/50 px-4">
        {SWITCHES.map(({ key, label, help }) => (
          <div key={key} className="flex items-center justify-between gap-4 py-3">
            <div><Label htmlFor={`upi-${key}`} className="font-semibold">{label}</Label><p className="text-xs text-muted-foreground mt-0.5">{help}</p></div>
            <Switch id={`upi-${key}`} checked={form[key]} onCheckedChange={checked => update({ [key]: checked })} />
          </div>
        ))}
      </div>
      <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving...' : 'Save UPI collection'}</Button>
    </form>
    {/* Outside the form above, because the preview has its own amount form. */}
    {valid && (
      <div className="space-y-2">
        <p className="text-sm font-semibold">Preview of the shared link</p>
        <UpiPayCard key={`${amountPaise}-${form.allow_amount_edit}`} settings={values} />
        <p className="text-xs text-muted-foreground">The app cannot see whether a payment went through. Check your bank, then add it on the Funds page. Try a small payment yourself before sharing.</p>
      </div>
    )}
    </div>
  )
}

export function UpiSettingsCard({ tripId, isOwner, sharing }: { tripId: string; isOwner: boolean; sharing: boolean }) {
  const { data: saved, serverVersion, isLoading, error, refetch } = useUpiSettings(tripId)
  const waiting = useOutbox().some(entry => entry.tripId === tripId && entry.operation.kind === 'upi.save')

  return (
    <Card className="glass-card overflow-hidden">
      <CardHeader className="bg-primary/5 border-b border-border/50">
        <CardTitle className="text-xl flex flex-wrap items-center gap-2"><IndianRupee className="w-5 h-5 text-primary" /> UPI Collection <PendingBadge show={waiting} /></CardTitle>
        <CardDescription>Ask everyone on the shared link to pay the same amount to your UPI ID.</CardDescription>
      </CardHeader>
      <CardContent className="p-6">
        {saved === undefined ? (
          isLoading ? <p className="text-sm text-muted-foreground">Loading UPI collection...</p>
            : <div role="alert" className="space-y-3"><p className="text-sm">{error ? 'UPI collection could not be loaded.' : 'UPI collection has not been saved on this device yet. Connect to the internet to load it.'}</p><Button variant="outline" size="sm" onClick={() => { void refetch() }}>Try again</Button></div>
        ) : isOwner ? <UpiSettingsForm key={serverVersion} tripId={tripId} saved={saved} sharing={sharing} />
          : saved ? <div className="space-y-3"><p className="text-sm text-muted-foreground">{saved.enabled ? 'On.' : 'Off.'} Only the trip owner can change it.</p><UpiPayCard settings={saved} /></div>
            : <p className="text-sm text-muted-foreground">Not set up. Only the trip owner can add a UPI ID.</p>}
      </CardContent>
    </Card>
  )
}
