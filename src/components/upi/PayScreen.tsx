import { useState, type ReactNode } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { Copy, Pencil, Smartphone } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useToast } from '@/hooks/use-toast'
import { copyText } from '@/lib/share'
import { formatUpiAmount, parseUpiAmount, upiAmountError, upiPaymentLink, upiPictureHint, upiQrName, type UpiDetails } from '@/lib/upi'

function EditAmount({ amountPaise, requestedPaise, onChange }: { amountPaise: number; requestedPaise: number; onChange: (paise: number) => void }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string>()

  const save = (paise: number) => {
    const problem = upiAmountError(paise)
    setError(problem)
    if (problem) return
    onChange(paise)
    setOpen(false)
  }

  return (
    <Dialog open={open} onOpenChange={next => { setOpen(next); setError(undefined); setDraft(String(amountPaise / 100)) }}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="icon" aria-label="Edit amount" title="Edit amount" className="h-12 w-12 md:h-12 md:w-12"><Pencil /></Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xs">
        <DialogHeader>
          <DialogTitle>Edit amount</DialogTitle>
          <DialogDescription>This changes the amount only for you, on this page.</DialogDescription>
        </DialogHeader>
        <form onSubmit={event => { event.preventDefault(); save(parseUpiAmount(draft)) }} noValidate className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="upi-custom-amount">Amount in rupees</Label>
            <Input id="upi-custom-amount" inputMode="decimal" autoComplete="off" value={draft} onFocus={event => event.target.select()} aria-invalid={!!error} aria-describedby={error ? 'upi-custom-error' : undefined}
              onChange={event => { setDraft(event.target.value); setError(undefined) }} className="h-12 text-xl font-semibold md:h-12 md:text-xl" />
            {error && <p id="upi-custom-error" role="alert" className="text-sm text-destructive">{error}</p>}
          </div>
          <Button type="submit" className="w-full">Update</Button>
          {amountPaise !== requestedPaise && <Button type="button" variant="ghost" className="w-full" onClick={() => save(requestedPaise)}>Back to {formatUpiAmount(requestedPaise)}</Button>}
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** What people see behind a payment link. A changed amount stays in this page and is never saved. Without an amount, people type it in their UPI app. */
export function PayScreen({ eventName, settings, children }: { eventName: string; settings: UpiDetails; children?: ReactNode }) {
  const { toast } = useToast()
  const [customPaise, setCustomPaise] = useState<number>()

  const requestedPaise = settings.amount_paise
  const amountPaise = requestedPaise !== null && settings.allow_amount_edit && customPaise ? customPaise : requestedPaise
  const amount = amountPaise === null ? undefined : formatUpiAmount(amountPaise)
  const link = upiPaymentLink({ upiId: settings.upi_id, payeeName: settings.payee_name, amountPaise, note: settings.note })
  const copyId = async () => {
    if (await copyText(settings.upi_id, 'Copy this UPI ID:')) toast({ title: 'UPI ID copied', description: `Open your UPI app, choose Pay UPI ID, and enter ${amount ?? 'the amount'}.` })
  }

  return (
    // A phone shows this edge to edge, so it takes back the padding of the page around it.
    <section aria-label="Pay by UPI" className="-m-4 flex min-h-[100dvh] flex-col bg-background sm:mx-auto sm:my-4 sm:min-h-0 sm:max-w-md sm:overflow-clip sm:rounded-3xl sm:border sm:border-border sm:shadow-xl">
      <p className="border-b border-border px-5 py-4 text-center text-sm font-medium text-muted-foreground">{eventName}</p>

      <div className="flex flex-1 flex-col items-center gap-6 px-5 py-6 text-center">
        <div className="w-full">
          <div aria-hidden className="mx-auto mb-3 grid h-14 w-14 place-content-center rounded-full bg-primary/15 text-2xl font-bold text-primary">{[...settings.payee_name.trim()][0]?.toUpperCase()}</div>
          <h1>
            <span className={amount ? 'block text-base font-medium text-foreground' : 'block break-words text-3xl font-bold tracking-tight text-foreground'}>Pay {settings.payee_name} </span>
            {amount && <span className="mt-1 block text-5xl font-bold tracking-tight text-foreground max-[359px]:text-4xl">{amount}</span>}
          </h1>
          {!amount && <p className="mt-2 text-sm text-muted-foreground">Enter the amount in your UPI app.</p>}
          {requestedPaise !== null && amountPaise !== requestedPaise && <p className="mt-2 text-sm text-muted-foreground">{settings.payee_name} asked for {formatUpiAmount(requestedPaise)}</p>}
          {settings.note && <p className="mx-auto mt-3 w-fit rounded-2xl bg-muted px-4 py-1.5 text-sm text-foreground">{settings.note}</p>}
        </div>

        <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-4">
          {settings.show_qr && <div className="mb-4 space-y-2">
            <QRCodeSVG value={link} size={176} level="M" marginSize={4} title={upiQrName(amountPaise, settings.payee_name)} className="mx-auto rounded-xl" />
            <p className="text-xs text-muted-foreground">{amount ? 'Scan with any UPI app' : upiPictureHint(null)}</p>
          </div>}
          <div className="flex items-center gap-3 rounded-xl bg-muted/60 py-2 pl-4 pr-2 text-left">
            <p className="min-w-0 flex-1 text-sm font-medium text-foreground"><span className="block text-xs font-normal text-muted-foreground">UPI ID</span>{settings.upi_id}</p>
            <Button type="button" variant="outline" size="icon" aria-label="Copy UPI ID" title="Copy UPI ID" onClick={() => { void copyId() }}><Copy /></Button>
          </div>
        </div>
        {children}
      </div>

      <div className="sticky bottom-0 border-t border-border bg-background px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="flex gap-2">
          {settings.show_link
            ? <Button asChild size="lg" className="min-w-0 flex-1"><a href={link}><Smartphone /> {amount ? `Pay ${amount}` : 'Pay with UPI app'}</a></Button>
            : <Button type="button" size="lg" className="min-w-0 flex-1" onClick={() => { void copyId() }}><Copy /> Copy UPI ID</Button>}
          {settings.allow_amount_edit && amountPaise !== null && requestedPaise !== null && <EditAmount amountPaise={amountPaise} requestedPaise={requestedPaise} onChange={setCustomPaise} />}
        </div>
        {settings.show_link && <p className="mt-2 text-center text-xs text-muted-foreground">If your app blocks this link (some apps and all credit cards do), copy the UPI ID and pay from a bank account.</p>}
      </div>
    </section>
  )
}
