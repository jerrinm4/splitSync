import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { ArrowRight, IndianRupee, Link as LinkIcon, MoreVertical, Pencil, Plus, Receipt, Trash2, UserPlus, Wallet } from 'lucide-react'
import { BalanceCard } from '@/components/events/BalanceCard'
import { CollectionCard } from '@/components/events/CollectionCard'
import { EditEventDialog } from '@/components/events/EditEventDialog'
import { EventKindIcon } from '@/components/events/EventKindPicker'
import { ShareDialog } from '@/components/events/ShareDialog'
import { CategoryLine } from '@/components/expenses/CategoryLine'
import { ExpenseLine } from '@/components/expenses/ExpenseLine'
import { ManageCategoriesModal } from '@/components/expenses/ManageCategoriesModal'
import { WalletSplit } from '@/components/funds/WalletSplit'
import { LoadError } from '@/components/layout/LoadError'
import { PendingBadge } from '@/components/layout/SyncStatus'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { ConfirmModal } from '@/components/ui/confirm-modal'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { EmptyState } from '@/components/ui/empty-state'
import { SectionTitle } from '@/components/ui/page-header'
import { PageSkeleton } from '@/components/ui/skeleton'
import { PayLinkDialog } from '@/components/upi/PayLinkDialog'
import { useDeleteTrip, useTrip } from '@/features/trips/hooks/useTrip'
import { useTripAccess } from '@/features/trips/hooks/useTripAccess'
import { useOnline } from '@/hooks/use-online'
import { useToast } from '@/hooks/use-toast'
import { walletSplit } from '@/lib/cash'
import { eventKind } from '@/lib/event-kinds'
import { activeExpenses, NO_FILTERS, saveFilters, savePlace, summarizeExpenses } from '@/lib/expense-list'
import { expectedCost } from '@/lib/expected'
import { applyRounding, formatMoney } from '@/lib/money'
import type { TripDetails } from '@/types/trip'

const LATEST = 5
const ROW_LINK = 'flex items-center gap-3 rounded-xl py-2.5 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

function Figure({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs opacity-90">{label}</dt>
      <dd className="text-base font-bold tabular-nums md:text-lg">{value}</dd>
      {detail && <dd className="text-xs opacity-90">{detail}</dd>}
    </div>
  )
}

/** The shared money, and what the event costs so far. */
function WalletCard({ trip }: { trip: TripDetails }) {
  const money = (amount: number) => formatMoney(amount, trip.currency)
  const { total, withPeople, toPayBack } = walletSplit(trip)
  const { spent, expected } = useMemo(() => {
    const expenses = activeExpenses(trip.expenses)
    return { spent: summarizeExpenses(expenses, []).spent, expected: expectedCost(expenses, trip.expense_categories) }
  }, [trip])
  const people = trip.trip_members.length
  const perPerson = (amount: number) => people ? money(applyRounding(Math.round(amount / people), trip.rounding_mode, 'COLLECT')) : '—'

  return (
    <section aria-label="Wallet and costs" className="hero space-y-4 rounded-3xl p-5">
      <div>
        <p className="flex items-center gap-2 text-sm font-medium"><Wallet aria-hidden="true" className="h-4 w-4" /> Wallet balance
          {total < 0 && <span className="rounded-full bg-[hsl(var(--hero-foreground))] px-2 py-0.5 text-xs font-bold text-[hsl(var(--hero-from))]">Overdrawn</span>}</p>
        <h2 className="mt-1 text-4xl font-extrabold tracking-tight tabular-nums md:text-5xl">{money(total)}</h2>
        {(withPeople > 0 || toPayBack > 0) && <Link to="/trips/$tripId/funds" params={{ tripId: trip.id }} className="mt-2 block w-fit rounded underline-offset-4 hover:underline"><WalletSplit trip={trip} /></Link>}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-[hsl(var(--hero-foreground)/0.25)] pt-4 min-[380px]:grid-cols-3">
        <Figure label="Spent" value={money(spent)} />
        <Figure label="Per person" value={perPerson(spent)} />
        {expected > 0 && <Figure label="Expected in total" value={money(expected)} detail={trip.show_estimated_per_head !== false && people > 0 ? `${perPerson(expected)} per person` : undefined} />}
      </dl>
    </section>
  )
}

function LatestExpenses({ trip, canAdd }: { trip: TripDetails; canAdd: boolean }) {
  const expenses = useMemo(() => activeExpenses(trip.expenses).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0, LATEST), [trip.expenses])
  if (!expenses.length) {
    if (!trip.trip_members.length) return (
      <EmptyState icon={UserPlus} title="Add the people first" action={<Button asChild><Link to="/trips/$tripId/members" params={{ tripId: trip.id }}>Go to Members</Link></Button>}>Then you can split what you spend between them.</EmptyState>
    )
    return (
      <EmptyState icon={Receipt} title="No expenses yet" action={canAdd && <Button asChild><Link to="/trips/$tripId/expenses/new" params={{ tripId: trip.id }}>Add your first expense</Link></Button>}>
        {canAdd ? 'Add what was paid, and see at once who owes what.' : 'Expenses will appear here.'}
      </EmptyState>
    )
  }
  return (
    <Card className="p-4 pb-2 md:p-5 md:pb-3">
      <SectionTitle action={<Button asChild variant="link" size="sm" className="px-0 md:text-sm"><Link to="/trips/$tripId/expenses" params={{ tripId: trip.id }}>See all <ArrowRight /></Link></Button>}>Latest expenses</SectionTitle>
      <ul className="divide-y divide-border">
        {expenses.map(expense => (
          <li key={expense.id}>
            {/* Opens the list with this expense unfolded, where it can be read, changed or deleted. */}
            <Link to="/trips/$tripId/expenses" params={{ tripId: trip.id }} onClick={() => { saveFilters(trip.id, NO_FILTERS); savePlace(trip.id, expense.id) }} className={ROW_LINK}><ExpenseLine trip={trip} expense={expense} showDay /></Link>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function Categories({ trip }: { trip: TripDetails }) {
  const { categories } = useMemo(() => summarizeExpenses(activeExpenses(trip.expenses), trip.expense_categories), [trip])
  if (!categories.length) return null
  return (
    <Card className="p-4 pb-2 md:p-5 md:pb-3">
      <SectionTitle action={<ManageCategoriesModal tripId={trip.id} />}>Categories</SectionTitle>
      <ul className="mt-1 divide-y divide-border">
        {categories.map(category => (
          <li key={category.id}>
            <Link to="/trips/$tripId/expenses" params={{ tripId: trip.id }} onClick={() => saveFilters(trip.id, { ...NO_FILTERS, category: category.id })} className={ROW_LINK}><CategoryLine category={category} currency={trip.currency} /></Link>
          </li>
        ))}
      </ul>
    </Card>
  )
}

export default function TripDashboardPage() {
  const { tripId } = useParams({ strict: false }) as { tripId: string }
  const { data: trip, isLoading, error, refetch } = useTrip(tripId)
  const access = useTripAccess(trip)
  const online = useOnline()
  const { toast } = useToast()
  const navigate = useNavigate()
  const deleteTrip = useDeleteTrip()
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)

  if (isLoading || deleteTrip.isPending || deleteTrip.isSuccess) return <PageSkeleton hero />
  if (error || !trip) return <LoadError retry={refetch} />

  const remove = async () => {
    try {
      await deleteTrip.mutateAsync(trip.id)
      toast({ title: 'Event deleted' })
      void navigate({ to: '/trips', search: { all: true } })
    } catch (error) {
      toast({ title: 'The event was not deleted', description: error instanceof Error ? error.message : undefined, variant: 'destructive' })
    }
  }
  const canAdd = access.can('expenses.add')
  // An event that is only on this device can be deleted without asking the server.
  const canDeleteNow = online || !!trip.pending
  const people = `${trip.trip_members.length} ${trip.trip_members.length === 1 ? 'person' : 'people'}`

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-[1_1_14rem]">
          {/* On phones the bar at the top already shows the name. */}
          <h1 className="text-3xl font-bold tracking-tight max-md:sr-only">{trip.name}</h1>
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><EventKindIcon kind={trip.kind} className="h-4 w-4 shrink-0" />{eventKind(trip.kind).label} · {people}</p>
          {trip.note && <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{trip.note}</p>}
          {trip.pending && <div className="mt-1.5"><PendingBadge show>Not sent yet</PendingBadge></div>}
        </div>
        <div className="flex items-center gap-2">
          <ShareDialog trip={trip}><Button variant="outline"><LinkIcon /> Share</Button></ShareDialog>
          <PayLinkDialog trip={trip}><Button variant="outline"><IndianRupee /> UPI</Button></PayLinkDialog>
          {(access.can('settings') || access.isOwner) && <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="Event actions"><MoreVertical /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              {access.can('settings') && <DropdownMenuItem onSelect={() => setEditing(true)}><Pencil /> Edit event</DropdownMenuItem>}
              {access.isOwner && <>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={!canDeleteNow} onSelect={() => setDeleting(true)} className="text-negative focus:text-negative"><Trash2 /> Delete event{!canDeleteNow && ' (needs internet)'}</DropdownMenuItem>
              </>}
            </DropdownMenuContent>
          </DropdownMenu>}
          {canAdd && <Button asChild className="max-md:hidden"><Link to="/trips/$tripId/expenses/new" params={{ tripId: trip.id }} aria-label="Add expense"><Plus /> Add expense</Link></Button>}
        </div>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-3 lg:grid-rows-[auto_1fr]">
        <div className="min-w-0 lg:col-span-2"><WalletCard trip={trip} /></div>
        <div className="min-w-0 space-y-4 lg:col-start-3 lg:row-span-2 lg:row-start-1">
          <BalanceCard trip={trip} />
          <CollectionCard trip={trip} />
        </div>
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <LatestExpenses trip={trip} canAdd={canAdd} />
          <Categories trip={trip} />
        </div>
      </div>

      <EditEventDialog trip={trip} open={editing} onOpenChange={setEditing} />
      <ConfirmModal
        isOpen={deleting}
        onClose={() => setDeleting(false)}
        onConfirm={remove}
        title="Delete event"
        description={`Are you sure you want to delete "${trip.name}"? This cannot be undone and deletes all expenses, members and wallet money in it.`}
        requiredText="DELETE"
      />
    </div>
  )
}
