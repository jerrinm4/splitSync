import { Link, useParams, useSearch } from '@tanstack/react-router'
import { ReceiptText } from 'lucide-react'
import { SharedLinkStatus } from '@/components/shared/SharedLinkStatus'
import { Button } from '@/components/ui/button'
import { PayScreen } from '@/components/upi/PayScreen'
import { useSharedLink } from '@/features/trips/hooks/useSharedLink'
import { useOpenPayLink, usePayToken, useSharedPayment } from '@/features/trips/hooks/useSharedTrip'
import { useOnline } from '@/hooks/use-online'
import { isConnectionError } from '@/lib/offline/send'
import { linkName } from '@/lib/share'
import { useTheme } from '@/lib/theme'
import { NO_AMOUNT, parseUpiAmount, upiAmountError, type UpiDetails } from '@/lib/upi'

/** The page behind a payment link: only what someone needs to pay. */
export default function SharedPayPage() {
  const { shareToken: longToken, payCode = '' } = useParams({ strict: false }) as { shareToken?: string; payCode?: string }
  // The link for a group has its own amount, and one link has none. Anyone can change an address, so anything that is not an amount is ignored.
  const { amount } = useSearch({ strict: false }) as { amount?: unknown }
  const amountPaise = parseUpiAmount(String(amount ?? ''))
  const asked = (upi: UpiDetails): UpiDetails => amount === NO_AMOUNT ? { ...upi, amount_paise: null } : upiAmountError(amountPaise) ? upi : { ...upi, amount_paise: amountPaise }
  const direct = useOpenPayLink(longToken ? '' : payCode)
  const legacyCode = !longToken && direct.isSuccess && direct.data === null ? payCode : ''
  const lookup = usePayToken(legacyCode)
  const online = useOnline()
  const shareToken = longToken || lookup.data || ''
  const link = useSharedLink(shareToken)
  const payment = useSharedPayment(link.token, link.pin)
  useTheme()

  if (!longToken) {
    if (direct.data) {
      const { name, upi } = direct.data
      if (upi) return <PayScreen eventName={name} settings={asked(upi)} />
      return (
        <div className="mx-auto flex max-w-md flex-col items-center gap-4 text-center">
          <h1 className="text-xl font-bold text-foreground">{name}</h1>
          <p className="text-foreground">Payments are not being collected right now. Ask the person who sent you this link.</p>
        </div>
      )
    }
    if (!direct.isSuccess) {
      const offline = !online || (direct.error && isConnectionError(direct.error))
      return <SharedLinkStatus status={direct.isLoading ? 'loading' : offline ? 'offline' : 'missing'} onPin={link.setPin} onRetry={() => { void direct.refetch() }} />
    }
  }

  if (!shareToken) {
    const offline = !online || (lookup.error && isConnectionError(lookup.error))
    return <SharedLinkStatus status={lookup.isLoading ? 'loading' : offline ? 'offline' : 'missing'} onPin={link.setPin} onRetry={() => { void lookup.refetch() }} />
  }

  const status = link.getStatus(payment)
  if (status !== 'ready' || !payment.data) return <SharedLinkStatus status={status === 'ready' ? 'loading' : status} onPin={link.setPin} onRetry={() => link.retry(payment)} />

  const { name, upi } = payment.data
  const expensesLink = (
    <Button asChild variant="outline" className="w-full max-w-sm"><Link to="/shared/$tripName/$shareToken" params={{ tripName: linkName(name), shareToken }}><ReceiptText /> See all expenses</Link></Button>
  )
  if (upi) return <PayScreen eventName={name} settings={asked(upi)}>{expensesLink}</PayScreen>
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 text-center">
      <h1 className="text-xl font-bold text-foreground">{name}</h1>
      <p className="text-foreground">Payments are not being collected right now. Ask the person who sent you this link.</p>
      {expensesLink}
    </div>
  )
}
