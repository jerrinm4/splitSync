import { useEffect, useRef, useState } from 'react'
import { SettingsRow } from '@/components/settings/SettingsSection'
import { PendingBadge } from '@/components/layout/SyncStatus'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useSaveUpiSettings, useUpiSettings } from '@/features/upi/hooks/useUpiSettings'
import { useToast } from '@/hooks/use-toast'
import { hasAmount } from '@/lib/expected'
import { useOutbox } from '@/lib/offline/outbox'
import { formatUpiAmount, isUpiId, parseUpiAmount, UPI_NOTE_LENGTH, upiAmountError } from '@/lib/upi'
import type { TripDetails, UpiSettings as Saved } from '@/types/trip'
import { PayLinkDialog } from './PayLinkDialog'

const SWITCHES = [
  { key: 'show_link', label: 'Pay button', help: 'Opens the UPI app on a phone with the amount filled in.' },
  { key: 'show_qr', label: 'QR code', help: 'People scan it with any UPI app.' },
  { key: 'allow_amount_edit', label: 'Let people edit the amount', help: 'They change it only for themselves. Your amount stays the same.' },
] as const

type Values = Omit<Saved, 'trip_id'>

function UpiForm({ saved, busy, onSave, onCancel }: { saved: Saved | null; busy: boolean; onSave: (values: Values) => void; onCancel: () => void }) {
  const [form, setForm] = useState({
    upi_id: saved?.upi_id ?? '', payee_name: saved?.payee_name ?? '', amount: saved ? String(saved.amount_paise / 100) : '', note: saved?.note ?? '',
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

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    setShowErrors(true)
    if (errors.upi_id || errors.payee_name || errors.amount) return
    onSave({
      // Someone who fills this in for the first time wants to start collecting.
      enabled: saved?.enabled ?? true, upi_id: form.upi_id.trim(), payee_name: form.payee_name.trim(), amount_paise: amountPaise, note: form.note.trim(),
      show_qr: form.show_qr, show_link: form.show_link, allow_amount_edit: form.allow_amount_edit,
    })
  }

  const field = (key: 'upi_id' | 'payee_name' | 'amount', label: string, props: React.ComponentProps<typeof Input>) => (
    <div className="space-y-2">
      <Label htmlFor={`upi-${key}`}>{label}</Label>
      <Input id={`upi-${key}`} value={form[key]} onChange={event => update({ [key]: event.target.value })} aria-invalid={showErrors && !!errors[key]}
        aria-describedby={showErrors && errors[key] ? `upi-${key}-error` : undefined} autoComplete="off" {...props} />
      {showErrors && errors[key] && <p id={`upi-${key}-error`} role="alert" className="text-sm text-destructive">{errors[key]}</p>}
    </div>
  )

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        {field('upi_id', 'UPI ID', { placeholder: 'name@bank', autoCapitalize: 'none', spellCheck: false, inputMode: 'email' })}
        {field('payee_name', 'Payee name', { maxLength: 99 })}
        {field('amount', 'Amount per person (₹)', { inputMode: 'decimal', placeholder: '2000' })}
        <div className="space-y-2">
          <Label htmlFor="upi-note">Note (optional)</Label>
          <Input id="upi-note" value={form.note} maxLength={UPI_NOTE_LENGTH} placeholder="Advance" onChange={event => update({ note: event.target.value })} />
        </div>
      </div>
      <fieldset>
        <legend className="mb-1 text-sm font-medium">What people see</legend>
        {SWITCHES.map(({ key, label, help }) => (
          <div key={key} className="flex items-center justify-between gap-4 py-2">
            <div><Label htmlFor={`upi-${key}`}>{label}</Label><p className="text-xs text-muted-foreground mt-0.5">{help}</p></div>
            <Switch id={`upi-${key}`} checked={form[key]} onCheckedChange={checked => update({ [key]: checked })} />
          </div>
        ))}
      </fieldset>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save UPI collection'}</Button>
        <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}

/** The UPI row on the settings page. The form stays folded away until it is needed. */
export function UpiSettings({ trip, isOwner }: { trip: TripDetails; isOwner: boolean }) {
  const { data: saved, serverVersion, isLoading, error, refetch } = useUpiSettings(trip.id)
  const waiting = useOutbox().some(entry => entry.tripId === trip.id && entry.operation.kind === 'upi.save')
  const save = useSaveUpiSettings()
  const { toast } = useToast()
  const row = useRef<HTMLDivElement>(null)
  // The UPI button on the event page brings people here to set it up.
  const [cameToSetUp] = useState(() => window.location.hash === '#upi')
  const [editing, setEditing] = useState(cameToSetUp)

  useEffect(() => {
    if (!cameToSetUp) return
    const frame = requestAnimationFrame(() => row.current?.scrollIntoView())
    return () => cancelAnimationFrame(frame)
  }, [cameToSetUp])

  const submit = async (values: Values) => {
    try {
      const { result } = await save.mutateAsync({ tripId: trip.id, values })
      setEditing(false)
      toast({
        title: values.enabled ? 'UPI collection saved' : 'UPI collection is off',
        description: result === 'waiting' ? 'It will reach the payment link when you are online.' : values.enabled ? undefined : 'The payment link shows no payment details now.',
      })
    } catch (error) {
      toast({ title: 'UPI collection was not saved', description: error instanceof Error ? error.message : 'Please try again.', variant: 'destructive' })
    }
  }

  const title = <>UPI collection <PendingBadge show={waiting} /></>
  if (saved === undefined) return isLoading
    ? <SettingsRow title={title} help="Loading..." />
    : <SettingsRow title={title} help={<span role="alert">{error ? 'UPI collection could not be loaded.' : 'UPI collection has not been saved on this device yet. Connect to the internet to load it.'}</span>} action={<Button variant="outline" size="sm" onClick={() => { void refetch() }}>Try again</Button>} />

  const toggle = (enabled: boolean) => {
    if (!saved) return
    const { upi_id, payee_name, amount_paise, note, show_qr, show_link, allow_amount_edit } = saved
    void submit({ enabled, upi_id, payee_name, amount_paise, note, show_qr, show_link, allow_amount_edit })
  }

  return (
    <div ref={row}>
      <SettingsRow title={title}
        help={saved ? `${formatUpiAmount(saved.amount_paise)} per person to ${saved.upi_id} · ${saved.enabled ? 'Separate payment link is on.' : 'Payment link is off.'}` : isOwner ? 'Ask everyone to pay the same amount to your UPI ID using a separate payment link.' : 'Not set up. Only the owner can add a UPI ID.'}
        action={saved && <Switch aria-label="Collect by UPI" checked={saved.enabled} disabled={!isOwner || save.isPending} onCheckedChange={toggle} />}>
        {editing && isOwner
          ? <UpiForm key={serverVersion} saved={saved} busy={save.isPending} onSave={values => { void submit(values) }} onCancel={() => setEditing(false)} />
          : <div className="flex flex-wrap gap-2">
              {isOwner && <Button variant="outline" size="sm" onClick={() => setEditing(true)}>{saved ? 'Edit UPI details' : 'Set up UPI'}</Button>}
              {saved?.enabled && <PayLinkDialog trip={trip}><Button variant="outline" size="sm">QR and link</Button></PayLinkDialog>}
              {saved?.enabled && trip.trip_member_groups.some(hasAmount) && <p className="w-full text-xs text-muted-foreground">Each group with its own amount also has its own QR code and link.</p>}
            </div>}
      </SettingsRow>
    </div>
  )
}
