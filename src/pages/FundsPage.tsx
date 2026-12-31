import { useMemo, useState } from 'react'
import { useParams } from '@tanstack/react-router'
import { CreditCard, HandCoins, Plus, Wallet } from 'lucide-react'
import { CashCard } from '@/components/funds/CashCard'
import { CashDialog, type CashMove } from '@/components/funds/CashDialog'
import { WalletDialog, type WalletMove } from '@/components/funds/WalletDialog'
import { WalletHistory, type WalletEntry } from '@/components/funds/WalletHistory'
import { WalletSplit } from '@/components/funds/WalletSplit'
import { LoadError } from '@/components/layout/LoadError'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Hero, HeroAmount, HeroFigures, HeroLabel } from '@/components/ui/hero'
import { PageHeader, SectionTitle } from '@/components/ui/page-header'
import { PageSkeleton } from '@/components/ui/skeleton'
import { useTrip } from '@/features/trips/hooks/useTrip'
import { useMoneyBoard } from '@/features/trips/hooks/useMoneyBoard'
import { useTripAccess } from '@/features/trips/hooks/useTripAccess'
import { activeExpenses } from '@/lib/expense-list'
import { expectedCost } from '@/lib/expected'
import { formatMoney } from '@/lib/money'

export default function FundsPage() {
  const { tripId } = useParams({ strict: false }) as { tripId: string }
  const { data: trip, isLoading, refetch } = useTrip(tripId)
  const access = useTripAccess(trip)
  const [adding, setAdding] = useState<WalletMove | null>(null)
  const [giving, setGiving] = useState<CashMove | null>(null)
  const board = useMoneyBoard(trip)

  const history = useMemo<WalletEntry[]>(() => {
    if (!trip) return []
    const nameOf = (id: string) => trip.trip_members.find(member => member.id === id)?.name || 'Unknown Member'
    return [
      ...trip.fund_transactions.map(({ id, member_id, transaction_type, amount_paise, note, occurred_at, pending }) =>
        ({ id, title: transaction_type === 'ADD' ? nameOf(member_id) : `Given back to ${nameOf(member_id)}`, type: transaction_type === 'ADD' ? 'ADD' as const : 'REMOVE' as const, amount_paise, note, occurred_at, pending })),
      ...(trip.cash_handovers || []).map(({ id, member_id, type, amount_paise, note, occurred_at, pending }) =>
        ({ id, title: `${type === 'GIVE' ? 'Given to' : 'Taken back from'} ${nameOf(member_id)}`, type: 'MOVED' as const, amount_paise, note, occurred_at, pending })),
    ]
  }, [trip])

  if (isLoading) return <PageSkeleton hero />
  if (!trip || !board) return <LoadError retry={refetch} />

  const money = (paise: number) => formatMoney(paise, trip.currency)
  const cost = expectedCost(activeExpenses(trip.expenses), trip.expense_categories)
  // What stays of everything people put in, if it pays for all that is expected. Money that was given back for good is gone.
  const wallets = Object.values(board.wallets)
  const givenBack = wallets.reduce((sum, wallet) => sum + wallet.inHand, 0) - board.withPeople.amount
  const projected = wallets.reduce((sum, wallet) => sum + wallet.putIn, 0) - givenBack - cost
  const canAdd = access.can('wallet.add')
  const canWithdraw = access.can('wallet.withdraw')

  return (
    <div className="space-y-4">
      <PageHeader title="Shared wallet" />
      <div className="grid items-start gap-4 lg:grid-cols-[23rem_minmax(0,1fr)] lg:gap-6">
        <div className="min-w-0 space-y-4">
          <Hero label="Wallet balance" drawing={CreditCard}>
            <div>
              <HeroLabel>In the wallet {board.inWallet < 0 && <Badge variant="negative" className="normal-case tracking-normal">Overdrawn</Badge>}</HeroLabel>
              <HeroAmount>{money(board.inWallet)}</HeroAmount>
              <WalletSplit board={board} currency={trip.currency} className="mt-2" />
            </div>
            {cost > 0 && <HeroFigures figures={[
              { label: 'Expected cost', value: money(cost) },
              projected < 0 ? { label: 'Still missing', value: money(-projected), tone: 'negative' } : { label: 'Left after that', value: money(projected), tone: 'positive' },
            ]} />}
            {(canAdd || canWithdraw) && <div className="flex gap-2 *:flex-1 max-[359px]:*:px-2">
              {canAdd && <Button className="shadow-lg shadow-primary/20" onClick={() => setAdding({ type: 'ADD' })}><Plus /> Add money</Button>}
              {canWithdraw && <Button variant="outline" onClick={() => setGiving({ type: 'GIVE' })}><HandCoins /> Give money</Button>}
            </div>}
          </Hero>
          <CashCard trip={trip} access={access} />
        </div>

        {history.length === 0
          ? <EmptyState icon={Wallet} title="Nothing here yet">Money people put in the shared wallet shows here, and what is taken out again.</EmptyState>
          : <Card className="min-w-0 p-4 md:p-5">
              <SectionTitle>History</SectionTitle>
              <WalletHistory entries={history} currency={trip.currency} />
            </Card>}
      </div>
      <WalletDialog trip={trip} move={adding} onClose={() => setAdding(null)} />
      <CashDialog trip={trip} move={giving} onClose={() => setGiving(null)} />
    </div>
  )
}
