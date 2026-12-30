import { useCallback, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useParams } from '@tanstack/react-router'
import { ArrowUpDown, Download, Search, SearchX, UserPlus, Users } from 'lucide-react'
import { WalletDialog, type WalletMove } from '@/components/funds/WalletDialog'
import { LoadError } from '@/components/layout/LoadError'
import { AddMembersDialog } from '@/components/members/AddMembersDialog'
import { CopyDialog } from '@/components/members/CopyDialog'
import { LetterSlider } from '@/components/members/LetterSlider'
import { ManageGroupsModal } from '@/components/members/ManageGroupsModal'
import { MemberCard } from '@/components/members/MemberCard'
import { Button } from '@/components/ui/button'
import { ConfirmModal } from '@/components/ui/confirm-modal'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { PageSkeleton } from '@/components/ui/skeleton'
import { useTrip } from '@/features/trips/hooks/useTrip'
import { useTripAccess } from '@/features/trips/hooks/useTripAccess'
import { describeBalance } from '@/lib/balance-text'
import { calculateMemberBalances, type Balance } from '@/lib/balances'
import { cashByMember } from '@/lib/cash'
import { expectedByMember } from '@/lib/expected'
import { letterOf } from '@/lib/letters'
import { formatMoney } from '@/lib/money'
import { cn } from '@/lib/utils'
import type { TripMember } from '@/types/trip'

type Balances = Record<string, Balance>
const NOTHING: Balance = { totalPaid: 0, totalOwed: 0, walletContribution: 0, finalBalance: 0 }

const NO_BALANCES: Balances = {}

const byName = (a: TripMember, b: TripMember) => a.name.localeCompare(b.name)
const SORTS: { id: string; label: string; compare: (balances: Balances) => (a: TripMember, b: TripMember) => number }[] = [
  { id: 'NAME_ASC', label: 'Name, A to Z', compare: () => byName },
  { id: 'NAME_DESC', label: 'Name, Z to A', compare: () => (a, b) => byName(b, a) },
  { id: 'BALANCE_LOW', label: 'Owes most first', compare: balances => (a, b) => (balances[a.id]?.finalBalance || 0) - (balances[b.id]?.finalBalance || 0) },
  { id: 'BALANCE_HIGH', label: 'Gets back most first', compare: balances => (a, b) => (balances[b.id]?.finalBalance || 0) - (balances[a.id]?.finalBalance || 0) },
  { id: 'COST_HIGH', label: 'Highest share first', compare: balances => (a, b) => (balances[b.id]?.totalOwed || 0) - (balances[a.id]?.totalOwed || 0) },
  { id: 'COST_LOW', label: 'Lowest share first', compare: balances => (a, b) => (balances[a.id]?.totalOwed || 0) - (balances[b.id]?.totalOwed || 0) },
  { id: 'DEFAULT', label: 'Order added', compare: () => (a, b) => a.created_at.localeCompare(b.created_at) },
]

const STATES = [
  { id: 'Owes', color: 'text-negative', chosen: 'aria-pressed:border-negative aria-pressed:bg-negative/15' },
  { id: 'Gets back', color: 'text-positive', chosen: 'aria-pressed:border-positive aria-pressed:bg-positive/15' },
  { id: 'Settled', color: 'text-foreground', chosen: 'aria-pressed:border-primary aria-pressed:bg-primary/15' },
] as const
type State = typeof STATES[number]['id']

const count = (amount: number) => `${amount} ${amount === 1 ? 'person' : 'people'}`
/** With fewer people than this, everyone is found at a glance. */
const SLIDER_FROM = 10
const SPOT_MS = 900

export default function MembersPage() {
  const { tripId } = useParams({ strict: false }) as { tripId: string }
  const { data: trip, isLoading, refetch } = useTrip(tripId)
  const access = useTripAccess(trip)
  const [search, setSearch] = useState('')
  const [state, setState] = useState<State>()
  const [groupId, setGroupId] = useState<string>()
  const [sort, setSort] = useState('NAME_ASC')
  const [letter, setLetter] = useState<string>()
  const [exporting, setExporting] = useState(false)
  const [move, setMove] = useState<WalletMove | null>(null)

  const { balances = NO_BALANCES, expected, held, totals } = useMemo(() => {
    if (!trip) return {}
    const balances = calculateMemberBalances(trip.trip_members, trip.expenses, trip.fund_transactions)
    const totals: Record<State, { people: number; amount: number }> = { Owes: { people: 0, amount: 0 }, 'Gets back': { people: 0, amount: 0 }, Settled: { people: 0, amount: 0 } }
    for (const { id } of trip.trip_members) {
      const { label, amount } = describeBalance(balances[id]?.finalBalance || 0, trip.rounding_mode)
      totals[label].people += 1
      totals[label].amount += amount
    }
    return { balances, expected: expectedByMember(trip, balances), held: cashByMember(trip), totals }
  }, [trip])
  const sorted = useMemo(() => [...(trip?.trip_members || [])].sort((SORTS.find(({ id }) => id === sort) || SORTS[0]!).compare(balances)), [trip, sort, balances])
  const group = trip?.trip_member_groups.find(({ id }) => id === groupId)
  const { active, disabled } = useMemo(() => {
    const text = search.trim().toLowerCase()
    const shown = sorted.filter(member => (!state || describeBalance(balances[member.id]?.finalBalance || 0).label === state) && (!group || group.member_ids.includes(member.id))
      && (!text || member.name.toLowerCase().includes(text) || member.note?.toLowerCase().includes(text)))
    return { active: shown.filter(({ status }) => status !== 'INACTIVE'), disabled: shown.filter(({ status }) => status === 'INACTIVE') }
  }, [sorted, search, state, group, balances])

  const settle = useCallback((memberId: string, amountPaise: number) => setMove({ action: 'ADD', memberId, amountPaise }), [])
  // Whoever was jumped to stays marked for a moment after the thumb is lifted.
  const spotEnds = useRef<ReturnType<typeof setTimeout>>(undefined)
  const spot = useCallback((next: string | undefined) => {
    clearTimeout(spotEnds.current)
    if (next) setLetter(next)
    else spotEnds.current = setTimeout(() => setLetter(undefined), SPOT_MS)
  }, [])

  if (isLoading) return <PageSkeleton />
  if (!trip || !totals) return <LoadError retry={refetch} />

  const everyone = trip.trip_members
  const canAdd = access.can('members.add')
  const canGroup = canAdd || access.can('members.edit') || access.can('members.delete')
  const members = [...everyone].sort((a, b) => a.created_at.localeCompare(b.created_at))
  const shown = active.length + disabled.length
  const searching = !!search.trim() || !!state || !!group
  const bySomethingElse = sort !== 'NAME_ASC'
  const card = (member: TripMember) => (
    <MemberCard key={member.id} tripId={trip.id} currency={trip.currency} rounding={trip.rounding_mode ?? 'PAISE'} member={member} balance={balances[member.id] ?? NOTHING}
      expected={expected?.[member.id]} held={held?.[member.id]?.left || 0} spotted={letter !== undefined && member.status !== 'INACTIVE' && letterOf(member.name) === letter} onSettle={access.can('wallet.add') ? settle : undefined} />
  )

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Members</h1>
          <p className="text-sm text-muted-foreground">{count(everyone.length)}</p>
        </div>
        {everyone.length > 0 && <>
          <CopyDialog trip={trip} members={sorted} balances={balances} />
          <Button variant="outline" size="icon" aria-label="Export member balances as PDF" onClick={() => setExporting(true)}><Download /></Button>
        </>}
        {canAdd && <AddMembersDialog trip={trip} access={access}><Button aria-label="Add member" className="max-[359px]:w-11 max-[359px]:px-0"><UserPlus /> <span className="max-[359px]:hidden">Add</span></Button></AddMembersDialog>}
      </div>

      {everyone.length === 0 ? (
        <EmptyState icon={Users} title="No members yet">{canAdd ? 'Add the people who share the costs. You only need their names.' : 'The people who share the costs show here.'}</EmptyState>
      ) : <>
        <div role="group" aria-label="Filter members" className="grid grid-cols-3 gap-2">
          {STATES.map(({ id, color, chosen }) => {
            const { people, amount } = totals[id]
            const large = id === 'Settled' ? String(people) : formatMoney(amount, trip.currency)
            return (
              <button key={id} type="button" aria-pressed={state === id} onClick={() => setState(state === id ? undefined : id)} className={cn(
                'balance-tile min-w-0 rounded-2xl border border-border bg-card px-3 py-2.5 text-left transition active:scale-[0.98] hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', chosen)}>
                <span className="block truncate text-xs font-semibold text-muted-foreground">{id}</span>
                <span style={{ '--letters': large.length } as CSSProperties} className={cn('tile-amount my-0.5 block font-extrabold tabular-nums', color)}>{large}</span>
                <span className="block truncate text-xs text-muted-foreground">{id === 'Settled' ? people === 1 ? 'person' : 'people' : count(people)}</span>
              </button>
            )
          })}
        </div>

        <div className="space-y-2.5">
          <div className="flex gap-2">
            <div className="relative min-w-0 flex-1">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" enterKeyHint="search" aria-label="Search members" placeholder="Search members..." value={search} onChange={event => setSearch(event.target.value)} className="bg-card pl-10" />
            </div>
            {/* The phone's own picker behind an icon: the search needs the room. */}
            <span className={cn('relative grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl border border-input bg-card transition-colors focus-within:ring-2 focus-within:ring-ring hover:bg-accent md:h-10 md:w-auto md:grid-flow-col md:gap-2 md:px-3', bySomethingElse && 'border-primary text-primary')}>
              <ArrowUpDown aria-hidden="true" className="h-4 w-4" />
              <span aria-hidden="true" className="hidden text-sm font-medium md:block">{SORTS.find(({ id }) => id === sort)?.label}</span>
              <select aria-label="Sort members" value={sort} onChange={event => setSort(event.target.value)} className="absolute inset-0 h-full w-full cursor-pointer appearance-none bg-popover text-base text-popover-foreground opacity-0">{SORTS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}</select>
            </span>
          </div>
          {(canGroup || trip.trip_member_groups.length > 0) && <div role="group" aria-label="Groups" className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 py-0.5 md:mx-0 md:flex-wrap md:px-0">
            <ManageGroupsModal trip={trip} members={members} groups={trip.trip_member_groups}><button type="button" aria-label="Manage member groups" className="chip border-dashed font-semibold text-primary"><Users aria-hidden="true" className="h-4 w-4" /> Groups</button></ManageGroupsModal>
            {trip.trip_member_groups.map(({ id, name, member_ids }) => (
              <button key={id} type="button" aria-pressed={groupId === id} onClick={() => setGroupId(groupId === id ? undefined : id)} className="chip"><span className="max-w-[10rem] truncate">{name}</span> <span className="text-xs opacity-80">{member_ids.length}</span></button>
            ))}
          </div>}
        </div>

        {(searching || bySomethingElse) && <div className="flex min-h-6 items-center justify-between gap-3 px-1 text-sm text-muted-foreground">
          <p role="status">{searching ? `${shown} of ${count(everyone.length)}` : count(shown)}{bySomethingElse && ` · ${SORTS.find(({ id }) => id === sort)?.label}`}</p>
          <button type="button" onClick={() => { setSearch(''); setState(undefined); setGroupId(undefined); setSort('NAME_ASC') }} className="relative shrink-0 rounded font-semibold text-primary underline-offset-4 after:absolute after:-inset-2.5 after:content-[''] hover:underline">Show all</button>
        </div>}

        {shown === 0 && <EmptyState icon={SearchX} title="No members match your search or filter" />}
        {active.length > 0 && <ul aria-label="Members" className="grid gap-2 md:grid-cols-2 md:gap-3">{active.map(card)}</ul>}
        {disabled.length > 0 && <section aria-labelledby="disabled-members" className="space-y-2">
          <h2 id="disabled-members" className="px-1 pt-2 text-sm font-semibold text-muted-foreground">Disabled, not in new expenses</h2>
          <ul className="grid gap-2 md:grid-cols-2 md:gap-3">{disabled.map(card)}</ul>
        </section>}
        {active.length >= SLIDER_FROM && sort.startsWith('NAME') && <LetterSlider people={active} onLetter={spot} />}
      </>}

      <WalletDialog trip={trip} move={move} onClose={() => setMove(null)} />
      <ConfirmModal
        isOpen={exporting}
        onClose={() => setExporting(false)}
        onConfirm={async () => { const { exportMembersPDF } = await import('@/lib/pdf'); await exportMembersPDF(trip, members) }}
        title="Export as PDF"
        confirmLabel="Download PDF"
        description="Download balances for all members, including direct payments, wallet contributions and refunds."
        isDestructive={false}
      />
    </div>
  )
}
