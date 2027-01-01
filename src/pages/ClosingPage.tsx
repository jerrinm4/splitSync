import { useMemo, useState } from 'react'
import { Link, useParams } from '@tanstack/react-router'
import { ClipboardCheck, Download, TriangleAlert } from 'lucide-react'
import { CloseEvent } from '@/components/closing/CloseEvent'
import { ClosingCopy } from '@/components/closing/ClosingCopy'
import { CostCard } from '@/components/closing/CostCard'
import { GrowthCard } from '@/components/closing/GrowthCard'
import { CollectCard, GiveCard, HoldCard } from '@/components/closing/PayCards'
import { PeopleCard } from '@/components/closing/PeopleCard'
import { ResultCard } from '@/components/closing/ResultCard'
import { SettleDialog } from '@/components/funds/SettleDialog'
import { WalletDialog, type WalletMove } from '@/components/funds/WalletDialog'
import { LoadError } from '@/components/layout/LoadError'
import { TakingPartDialog } from '@/components/members/TakingPartDialog'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { PageHeader } from '@/components/ui/page-header'
import { PageSkeleton } from '@/components/ui/skeleton'
import { useTrip } from '@/features/trips/hooks/useTrip'
import { useTripAccess } from '@/features/trips/hooks/useTripAccess'
import { useToast } from '@/hooks/use-toast'
import { closingSheet } from '@/lib/closing'
import { NO_FILTERS, saveFilters } from '@/lib/expense-list'
import type { SettleStep } from '@/lib/expected'
import { formatMoney } from '@/lib/money'
import { useOutbox } from '@/lib/offline/outbox'
import type { TripDetails, TripMember } from '@/types/trip'

/** What can make the amounts on this sheet wrong. Shows nothing when all is well. */
function Checks({ trip, planned, unshared, unsent }: { trip: TripDetails; planned: { count: number; amount: number }; unshared: number; unsent: number }) {
  const money = (paise: number) => formatMoney(paise, trip.currency)
  if (!planned.count && unshared === 0 && !unsent) return null
  const toExpenses = (status: typeof NO_FILTERS.status, text: string) => (
    <Link to="/trips/$tripId/expenses" params={{ tripId: trip.id }} onClick={() => saveFilters(trip.id, { ...NO_FILTERS, status })} className="font-semibold underline underline-offset-4">{text}</Link>
  )
  return (
    <section aria-label="To check first" className="rounded-2xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
      <h2 className="flex items-center gap-2 font-bold"><TriangleAlert aria-hidden="true" className="h-4 w-4 text-warning" /> Check this first</h2>
      <ul className="mt-1 space-y-1.5">
        {planned.count > 0 && <li>{planned.count === 1 ? '1 estimated expense' : `${planned.count} estimated expenses`}, {money(planned.amount)}, {planned.count === 1 ? 'is' : 'are'} not counted. Mark {planned.count === 1 ? 'it' : 'them'} as paid or delete {planned.count === 1 ? 'it' : 'them'}. {toExpenses('ESTIMATED', 'See them')}</li>}
        {unshared !== 0 && <li>{money(Math.abs(unshared))} of the expenses is in the share of nobody, or of a sponsor. Choose who shares it. {toExpenses('ALL', 'See the expenses')}</li>}
        {unsent > 0 && <li>{unsent === 1 ? '1 change is' : `${unsent} changes are`} not sent yet, so others can still see other amounts.</li>}
      </ul>
    </section>
  )
}

/** For the end of an event: what it cost, who pays, who gets money back, and that all of it adds up. Always by the actual cost. */
export default function ClosingPage() {
  const { tripId } = useParams({ strict: false }) as { tripId: string }
  const { data: trip, isLoading, refetch } = useTrip(tripId)
  const access = useTripAccess(trip)
  const unsent = useOutbox().filter(entry => entry.tripId === tripId && entry.status !== 'sent').length
  const { toast } = useToast()
  const [moving, setMoving] = useState<WalletMove | null>(null)
  const [settling, setSettling] = useState<string | null>(null)
  const [changing, setChanging] = useState<TripMember | null>(null)
  const [exporting, setExporting] = useState(false)
  const sheet = useMemo(() => trip && closingSheet(trip), [trip])

  if (isLoading) return <PageSkeleton />
  if (!trip || !sheet) return <LoadError retry={refetch} />

  const can = { add: access.can('wallet.add'), withdraw: access.can('wallet.withdraw') }
  const takeStep = (step: SettleStep, memberId: string, amountPaise: number) => {
    if (step === 'SETTLE') setSettling(memberId)
    else setMoving({ type: step === 'COLLECT' ? 'ADD' : 'REMOVE', memberId, amountPaise })
  }
  const download = async () => {
    setExporting(true)
    try {
      const { exportClosingPDF } = await import('@/lib/pdf')
      await exportClosingPDF(trip)
    } catch (error) {
      toast({ title: 'The PDF was not made', description: error instanceof Error ? error.message : undefined, variant: 'destructive' })
    } finally { setExporting(false) }
  }
  // It changes what everyone pays, so it is done before the event is closed.
  const onPart = access.can('members.edit') && !access.closed ? setChanging : undefined
  const props = { trip, sheet, can, onStep: takeStep, onPart }
  const empty = sheet.expenses === 0 && sheet.board.inWallet === 0 && !sheet.collect.length && !sheet.give.length && !sheet.hold.length

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHeader title="Closing sheet" description={`${sheet.settled} of ${sheet.people} settled`}>
        {!empty && <>
          <ClosingCopy trip={trip} sheet={sheet} />
          <Button variant="outline" size="icon" aria-label="Download closing sheet as PDF" disabled={exporting} onClick={() => { void download() }}><Download /></Button>
        </>}
      </PageHeader>

      {empty && !trip.closed_at
        ? <EmptyState icon={ClipboardCheck} title="Nothing to close yet">At the end of the event, this page shows what each person pays or gets back, and why.</EmptyState>
        : <>
            <Checks trip={trip} planned={sheet.checks.planned} unshared={sheet.checks.unshared} unsent={unsent} />
            <CloseEvent trip={trip} canChange={access.can('settings')} open={sheet.people - sheet.settled} />
            <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-2">
              {/* On a phone all cards are one list, and how the costs grew comes last. */}
              <div className="min-w-0 max-lg:contents lg:space-y-4">
                <ResultCard trip={trip} sheet={sheet} />
                <CostCard trip={trip} sheet={sheet} onPart={onPart} />
                <div className="min-w-0 max-lg:order-last"><GrowthCard trip={trip} sheet={sheet} /></div>
              </div>
              <div className="min-w-0 max-lg:contents lg:space-y-4">
                <CollectCard {...props} />
                <GiveCard {...props} />
                <HoldCard {...props} />
                <PeopleCard trip={trip} sheet={sheet} onPart={onPart} />
              </div>
            </div>
          </>}

      <WalletDialog trip={trip} move={moving} view="ACTUAL" onClose={() => setMoving(null)} />
      <SettleDialog trip={trip} memberId={settling} view="ACTUAL" onClose={() => setSettling(null)} />
      {changing && <TakingPartDialog trip={trip} member={changing} access={access} onClose={() => setChanging(null)} />}
    </div>
  )
}
