import { Link, useParams } from '@tanstack/react-router'
import { ReceiptText } from 'lucide-react'
import { SharedLinkStatus } from '@/components/shared/SharedLinkStatus'
import { Button } from '@/components/ui/button'
import { PayScreen } from '@/components/upi/PayScreen'
import { useSharedLink, useSharedTheme } from '@/features/trips/hooks/useSharedLink'
import { usePayToken, useSharedPayment } from '@/features/trips/hooks/useSharedTrip'
import { useOnline } from '@/hooks/use-online'
import { isConnectionError } from '@/lib/offline/send'
import { linkName } from '@/lib/share'

/** The page behind a payment link: only what someone needs to pay. */
export default function SharedPayPage() {
  const { shareToken: longToken, payCode = '' } = useParams({ strict: false }) as { shareToken?: string; payCode?: string }
  const lookup = usePayToken(payCode)
  const online = useOnline()
  const shareToken = longToken || lookup.data || ''
  const link = useSharedLink(shareToken)
  const payment = useSharedPayment(link.token, link.pin)
  useSharedTheme()

  if (!shareToken) {
    const offline = !online || (lookup.error && isConnectionError(lookup.error))
    return <SharedLinkStatus status={lookup.isLoading ? 'loading' : offline ? 'offline' : 'missing'} onPin={link.setPin} onRetry={() => { void lookup.refetch() }} />
  }

  const status = link.getStatus(payment)
  if (status !== 'ready' || !payment.data) return <SharedLinkStatus status={status === 'ready' ? 'loading' : status} onPin={link.setPin} onRetry={() => link.retry(payment)} />

  const { name, upi } = payment.data
  const expensesLink = (
    <Button asChild variant="outline" className="h-11 w-full max-w-sm rounded-xl"><Link to="/shared/$tripName/$shareToken" params={{ tripName: linkName(name), shareToken }}><ReceiptText /> See all expenses</Link></Button>
  )
  if (upi) return <PayScreen eventName={name} settings={upi}>{expensesLink}</PayScreen>
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 text-center">
      <h1 className="text-xl font-bold text-foreground">{name}</h1>
      <p className="text-foreground">Payments are not being collected right now. Ask the person who sent you this link.</p>
      {expensesLink}
    </div>
  )
}
