import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { ArrowRight, ChevronRight, CircleCheck, ClipboardCheck, Clock, HandCoins, MoreVertical, Pencil, Plus, QrCode, Receipt, Share2, Tag, Trash2, UserPlus, Users, Wallet } from 'lucide-react'
import { ClosedNote } from '@/components/closing/ClosedNote'
import { BalanceCard } from '@/components/events/BalanceCard'
import { CollectionCard } from '@/components/events/CollectionCard'
import { EditEventDialog } from '@/components/events/EditEventDialog'
import { EventKindIcon } from '@/components/events/EventKindPicker'
import { MoneyBoard } from '@/components/events/MoneyBoard'
import { SpendLimitCard } from '@/components/events/SpendLimitCard'
import { ShareDialog } from '@/components/events/ShareDialog'
import { CategoryLine } from '@/components/expenses/CategoryLine'
import { ExpenseLine } from '@/components/expenses/ExpenseLine'
import { ManageCategoriesModal } from '@/components/expenses/ManageCategoriesModal'
import { CashDialog, type CashMove } from '@/components/funds/CashDialog'
import { SettleDialog } from '@/components/funds/SettleDialog'
import { WalletDialog, type WalletMove } from '@/components/funds/WalletDialog'
import { LoadError } from '@/components/layout/LoadError'
import { PendingBadge } from '@/components/layout/SyncStatus'
import { Avatar } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { ConfirmModal } from '@/components/ui/confirm-modal'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { EmptyState } from '@/components/ui/empty-state'
import { Hero, HeroAmount, HeroFigures, HeroLabel, type HeroFigure } from '@/components/ui/hero'
import { SectionTitle } from '@/components/ui/page-header'
import { PageSkeleton } from '@/components/ui/skeleton'
import { PayLinkDialog } from '@/components/upi/PayLinkDialog'
import { useMoneyBoard } from '@/features/trips/hooks/useMoneyBoard'
import { useDeleteTrip, useTrip } from '@/features/trips/hooks/useTrip'
import { useTripAccess } from '@/features/trips/hooks/useTripAccess'
import { useOnline } from '@/hooks/use-online'
import { useToast } from '@/hooks/use-toast'
import { eventKind } from '@/lib/event-kinds'
import { activeExpenses, isEstimated, NO_FILTERS, saveFilters, savePlace, summarizeExpenses } from '@/lib/expense-list'
import { expectedCost, type MoneyBoard as Board } from '@/lib/expected'
import { applyRounding, formatMoney } from '@/lib/money'
import type { TripAccess } from '@/lib/permissions'
import { averageShare, peopleOf, sponsorsOf } from '@/lib/sponsors'
import { cn } from '@/lib/utils'
import type { TripDetails } from '@/types/trip'

const LATEST = 5
const ROW_LINK = 'flex items-center gap-3 rounded-xl py-2.5 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

const FACES = 5

/** Who is in the event, as a row of initials that opens the list of people. */
function PeopleRow({ trip }: { trip: TripDetails }) {
  const members = peopleOf(trip)
  const sponsors = sponsorsOf(trip).length
  const more = members.length - FACES
  return (
    <Link to="/trips/$tripId/members" params={{ tripId: trip.id }} className="flex min-h-14 items-center gap-3 rounded-2xl border border-border/60 bg-background/40 p-3 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <span aria-hidden="true" className="grid max-[399px]:hidden h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary"><Users className="h-5 w-5" /></span>
      <span className="flex-1 whitespace-nowrap text-sm font-bold">{members.length ? `${members.length} ${members.length === 1 ? 'person' : 'people'}` : 'No people yet'}{sponsors > 0 && <span className="block text-xs font-medium text-muted-foreground">{sponsors} {sponsors === 1 ? 'sponsor' : 'sponsors'}</span>}</span>
      {members.length > 0
        ? <span aria-hidden="true" className="flex -space-x-2.5">
            {members.slice(0, FACES).map(member => <Avatar key={member.id} name={member.name} className="h-9 w-9 max-[359px]:h-8 max-[359px]:w-8 text-xs ring-2 ring-card" />)}
            {more > 0 && <span className="grid h-9 w-9 max-[359px]:h-8 max-[359px]:w-8 shrink-0 place-items-center rounded-full bg-secondary text-xs font-bold ring-2 ring-card">+{more}</span>}
          </span>
        : <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />}
    </Link>
  )
}

/** The shared money, what the event costs so far, and who is in it. */
function WalletCard({ trip, board: { inWallet, wallets } }: { trip: TripDetails; board: Board }) {
  const money = (amount: number) => formatMoney(amount, trip.currency)
  const { spent, expected } = useMemo(() => {
    const expenses = activeExpenses(trip.expenses)
    return { spent: summarizeExpenses(expenses, []).spent, expected: expectedCost(expenses, trip.expense_categories) }
  }, [trip])
  const people = peopleOf(trip).length
  const perPerson = (amount: number) => people ? money(applyRounding(averageShare(trip, wallets, amount), trip.rounding_mode, 'COLLECT')) : '—'
  const figures: HeroFigure[] = [
    { label: 'Spent', value: money(spent), icon: CircleCheck },
    ...(expected > 0 ? [{ label: 'Expected', value: money(expected), icon: Clock, tone: 'warning' as const }] : []),
    { label: 'Per person', value: perPerson(spent) },
    ...(expected > 0 && trip.show_estimated_per_head !== false && people > 0 ? [{ label: 'Expected each', value: perPerson(expected), tone: 'warning' as const }] : []),
  ]

  return (
    <Hero label="Wallet and costs">
      <div>
        <HeroLabel icon={Wallet}>Wallet balance {inWallet < 0 && <Badge variant="negative" className="normal-case tracking-normal">Overdrawn</Badge>}</HeroLabel>
        <HeroAmount as="h2">{money(inWallet)}</HeroAmount>
      </div>
      <HeroFigures figures={figures} />
      <PeopleRow trip={trip} />
    </Hero>
  )
}

const QUICK = 'group flex min-w-0 flex-col items-center gap-2 whitespace-nowrap rounded-2xl border border-border bg-card px-0.5 pb-2.5 pt-3 text-xs font-bold shadow-sm transition hover:bg-accent active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-[359px]:text-[0.6875rem] sm:flex-row sm:justify-center sm:gap-3 sm:px-3 sm:py-3 sm:text-sm'
/** Every action has a colour of its own, the same in all looks, so it is found without reading. */
const QUICK_ICON = 'grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br text-white shadow-lg transition-transform group-hover:-translate-y-0.5 [&_svg]:h-6 [&_svg]:w-6 sm:h-11 sm:w-11'
const GREEN = 'from-[#23a86b] to-[#0d7a48] shadow-[#0d7a48]/30'
const ORANGE = 'from-[#ee7a2e] to-[#c2410c] shadow-[#c2410c]/30'
const BLUE = 'from-[#3f8ef0] to-[#1d58c9] shadow-[#1d58c9]/30'
const PURPLE = 'from-[#8b67f5] to-[#5528c4] shadow-[#5528c4]/30'

/** What people do most after looking at the balance. Someone who may not change the wallet sees only the last two. */
function QuickButtons({ trip, access, onAdd, onGive }: { trip: TripDetails; access: TripAccess; onAdd: () => void; onGive: () => void }) {
  const people = trip.trip_members.length > 0
  return (
    <div role="group" aria-label="Quick actions" className="grid auto-cols-fr grid-flow-col gap-2">
      {people && access.can('wallet.add') && <button type="button" className={QUICK} onClick={onAdd}><span className={cn(QUICK_ICON, GREEN)}><Plus aria-hidden="true" strokeWidth={2.5} /></span>Add money</button>}
      {people && access.can('wallet.withdraw') && <button type="button" className={QUICK} onClick={onGive}><span className={cn(QUICK_ICON, ORANGE)}><HandCoins aria-hidden="true" /></span>Give money</button>}
      <ShareDialog trip={trip}><button type="button" className={QUICK}><span className={cn(QUICK_ICON, BLUE)}><Share2 aria-hidden="true" /></span>Share</button></ShareDialog>
      <PayLinkDialog trip={trip}><button type="button" className={QUICK}><span className={cn(QUICK_ICON, PURPLE)}><QrCode aria-hidden="true" /></span>UPI</button></PayLinkDialog>
    </div>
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
    <Card className="px-4 pb-2 pt-2.5 md:px-5 md:pb-3 md:pt-4">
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
    <Card className="px-4 pb-2 pt-2.5 md:px-5 md:pb-3 md:pt-4">
      <SectionTitle action={<ManageCategoriesModal tripId={trip.id} trigger={<Button variant="outline" size="sm" aria-label="Manage Categories"><Tag /> Manage</Button>} />}>Categories</SectionTitle>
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

/** For the end of the event. Only there when something was spent. */
function ClosingLink({ trip }: { trip: TripDetails }) {
  if (!activeExpenses(trip.expenses).some(expense => !isEstimated(expense))) return null
  return (
    <Link to="/trips/$tripId/closing" params={{ tripId: trip.id }} className="flex min-h-14 items-center gap-3 rounded-2xl border border-border bg-card p-3 pr-4 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary"><ClipboardCheck className="h-5 w-5" /></span>
      <span className="min-w-0 flex-1"><span className="block text-sm font-bold">Closing sheet</span><span className="block text-xs text-muted-foreground">What each person pays or gets at the end, and why</span></span>
      <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
    </Link>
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
  const [adding, setAdding] = useState<WalletMove | null>(null)
  const [giving, setGiving] = useState<CashMove | null>(null)
  const [settling, setSettling] = useState<string | null>(null)
  const board = useMoneyBoard(trip)

  if (isLoading || deleteTrip.isPending || deleteTrip.isSuccess) return <PageSkeleton hero />
  if (error || !trip || !board) return <LoadError retry={refetch} />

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

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-x-4">
        <div className="min-w-0 flex-1">
          {/* On phones the bar at the top already shows the name. */}
          <h1 className="text-3xl font-black tracking-tight max-md:sr-only">{trip.name}</h1>
          <p className="flex items-start gap-1.5 text-sm text-muted-foreground"><EventKindIcon kind={trip.kind} className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><span className="line-clamp-2 min-w-0">{trip.note || `${eventKind(trip.kind).label} expenses`}</span></p>
          {trip.pending && <div className="mt-1.5"><PendingBadge show>Not sent yet</PendingBadge></div>}
        </div>
        <div className="flex items-center gap-2">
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
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <WalletCard trip={trip} board={board} />
          <QuickButtons trip={trip} access={access} onAdd={() => setAdding({ type: 'ADD' })} onGive={() => setGiving({ type: 'GIVE' })} />
          {trip.trip_members.length > 0 && <MoneyBoard trip={trip} board={board} hideLeft={Object.keys(board.expected).length > 0} />}
          <SpendLimitCard trip={trip} />
          {trip.closed_at ? <ClosedNote trip={trip} /> : <ClosingLink trip={trip} />}
        </div>
        <div className="min-w-0 space-y-4 lg:col-start-3 lg:row-span-2 lg:row-start-1">
          <BalanceCard trip={trip} board={board} can={{ add: access.can('wallet.add'), withdraw: access.can('wallet.withdraw') }}
            onStep={(step, memberId, amountPaise) => { if (step === 'SETTLE') setSettling(memberId); else setAdding({ type: step === 'COLLECT' ? 'ADD' : 'REMOVE', memberId, amountPaise }) }} />
          <CollectionCard trip={trip} />
        </div>
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <LatestExpenses trip={trip} canAdd={canAdd} />
          <Categories trip={trip} />
        </div>
      </div>

      <WalletDialog trip={trip} move={adding} onClose={() => setAdding(null)} />
      <CashDialog trip={trip} move={giving} onClose={() => setGiving(null)} />
      <SettleDialog trip={trip} memberId={settling} onClose={() => setSettling(null)} />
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
