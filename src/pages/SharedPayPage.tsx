import { Link, useParams } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import { SharedLinkStatus } from '@/components/shared/SharedLinkStatus'
import { UpiPayCard } from '@/components/upi/UpiPayCard'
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
  return (
    <div className="mx-auto max-w-xl space-y-4 py-4">
      <h1 className="text-xl font-bold text-foreground break-words">{name}</h1>
      {upi ? <>
        <UpiPayCard settings={upi} />
        <p className="text-sm text-muted-foreground">After you pay, tell {upi.payee_name}. This page cannot see whether a payment went through.</p>
      </> : <p className="rounded-2xl border border-border bg-card p-5 text-foreground">Payments are not being collected right now. Ask the person who sent you this link.</p>}
      <Link to="/shared/$tripName/$shareToken" params={{ tripName: linkName(name), shareToken }} className="inline-flex items-center gap-1 py-2 text-sm font-medium text-primary underline underline-offset-4">See all expenses <ArrowRight className="w-4 h-4" /></Link>
    </div>
  )
}
