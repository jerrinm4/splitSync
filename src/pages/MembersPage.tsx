import { useMemo, useState } from 'react'
import { Link, useParams } from '@tanstack/react-router'
import { ChevronRight, Download, Search, SearchX, UserPlus, Users } from 'lucide-react'
import { HeldAmount } from '@/components/funds/WalletSplit'
import { LoadError } from '@/components/layout/LoadError'
import { AddMembersDialog } from '@/components/members/AddMembersDialog'
import { CopyMenu } from '@/components/members/CopyMenu'
import { ExpectedAmount } from '@/components/members/ExpectedAmount'
import { MemberLine } from '@/components/members/MemberLine'
import { ManageGroupsModal } from '@/components/members/ManageGroupsModal'
import { Button } from '@/components/ui/button'
import { ConfirmModal } from '@/components/ui/confirm-modal'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { PageSkeleton } from '@/components/ui/skeleton'
import { useTrip } from '@/features/trips/hooks/useTrip'
import { useTripAccess } from '@/features/trips/hooks/useTripAccess'
import { calculateMemberBalances, type Balance } from '@/lib/balances'
import { expectedByMember } from '@/lib/expected'
import { activeExpenses, isEstimated } from '@/lib/expense-list'
import type { TripMember } from '@/types/trip'

type Balances = Record<string, Balance>
const NOTHING: Balance = { totalPaid: 0, totalOwed: 0, walletContribution: 0, finalBalance: 0 }
const isInactive = (member: TripMember) => member.status === 'INACTIVE'

const FILTERS: { id: string; label: string; matches: (member: TripMember, balance: Balance) => boolean }[] = [
  { id: 'ALL', label: 'All', matches: () => true },
  { id: 'OWES', label: 'Owes', matches: (_, balance) => balance.finalBalance < 0 },
  { id: 'GETS_BACK', label: 'Gets back', matches: (_, balance) => balance.finalBalance > 0 },
  { id: 'SETTLED', label: 'Settled', matches: (_, balance) => balance.finalBalance === 0 },
  { id: 'ACTIVE', label: 'Active', matches: member => !isInactive(member) },
  { id: 'INACTIVE', label: 'Inactive', matches: isInactive },
]
/** Only useful once someone is disabled. */
const STATUS_FILTERS = ['ACTIVE', 'INACTIVE']

const byName = (a: TripMember, b: TripMember) => a.name.localeCompare(b.name)
const SORTS: { id: string; label: string; compare: (balances: Balances) => (a: TripMember, b: TripMember) => number }[] = [
  { id: 'NAME_ASC', label: 'Name, A to Z', compare: () => byName },
  { id: 'NAME_DESC', label: 'Name, Z to A', compare: () => (a, b) => byName(b, a) },
  { id: 'BALANCE_LOW', label: 'Owes most first', compare: balances => (a, b) => (balances[a.id]?.finalBalance || 0) - (balances[b.id]?.finalBalance || 0) },
  { id: 'BALANCE_HIGH', label: 'Gets back most first', compare: balances => (a, b) => (balances[b.id]?.finalBalance || 0) - (balances[a.id]?.finalBalance || 0) },
  { id: 'COST_HIGH', label: 'Highest share first', compare: balances => (a, b) => (balances[b.id]?.totalOwed || 0) - (balances[a.id]?.totalOwed || 0) },
  { id: 'COST_LOW', label: 'Lowest share first', compare: balances => (a, b) => (balances[a.id]?.totalOwed || 0) - (balances[b.id]?.totalOwed || 0) },
  { id: 'DEFAULT', label: 'Order added', compare: () => (a, b) => Number(isInactive(a)) - Number(isInactive(b)) || a.created_at.localeCompare(b.created_at) },
]

export default function MembersPage() {
  const { tripId } = useParams({ strict: false }) as { tripId: string }
  const { data: trip, isLoading, refetch } = useTrip(tripId)
  const access = useTripAccess(trip)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('ALL')
  const [sort, setSort] = useState('NAME_ASC')
  const [exporting, setExporting] = useState(false)

  const balances = useMemo(() => trip ? calculateMemberBalances(trip.trip_members, trip.expenses, trip.fund_transactions) : {}, [trip])
  const expected = useMemo(() => trip ? expectedByMember(trip, balances) : {}, [trip, balances])
  const sorted = useMemo(() => [...(trip?.trip_members || [])].sort((SORTS.find(({ id }) => id === sort) || SORTS[0]!).compare(balances)), [trip, sort, balances])
  const shown = useMemo(() => {
    const text = search.trim().toLowerCase()
    const { matches } = FILTERS.find(({ id }) => id === filter) || FILTERS[0]!
    return sorted.filter(member => matches(member, balances[member.id] || NOTHING) && (!text || member.name.toLowerCase().includes(text) || member.note?.toLowerCase().includes(text)))
  }, [sorted, search, filter, balances])
  const paid = useMemo(() => activeExpenses(trip?.expenses || []).filter(expense => !isEstimated(expense)), [trip])

  if (isLoading) return <PageSkeleton />
  if (!trip) return <LoadError retry={refetch} />

  const everyone = trip.trip_members
  const filters = FILTERS.filter(({ id }) => !STATUS_FILTERS.includes(id) || everyone.some(isInactive))
  const canAdd = access.can('members.add')
  const members = [...everyone].sort((a, b) => a.created_at.localeCompare(b.created_at))

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Members</h1>
          <p className="text-sm text-muted-foreground">{everyone.length} {everyone.length === 1 ? 'person' : 'people'}</p>
        </div>
        {canAdd && <AddMembersDialog trip={trip} access={access}><Button aria-label="Add member" className="md:order-last"><UserPlus /> Add</Button></AddMembersDialog>}
        <div className="flex gap-2 max-md:w-full max-md:*:flex-1 max-md:*:px-2">
          <ManageGroupsModal trip={trip} members={members} groups={trip.trip_member_groups} />
          {everyone.length > 0 && <>
            <CopyMenu trip={trip} members={sorted} balances={balances} />
            <Button variant="outline" aria-label="Export member balances as PDF" onClick={() => setExporting(true)}><Download /> Export</Button>
          </>}
        </div>
      </div>

      {everyone.length === 0 ? (
        <EmptyState icon={Users} title="No members yet">{canAdd ? 'Add the people who share the costs. You only need their names.' : 'The people who share the costs show here.'}</EmptyState>
      ) : <>
        <div className="space-y-3">
          <div className="flex gap-2">
            <div className="relative min-w-0 flex-1">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" enterKeyHint="search" aria-label="Search members" placeholder="Search members..." value={search} onChange={event => setSearch(event.target.value)} className="bg-card pl-10" />
            </div>
            <div className="w-[9.5rem] shrink-0 sm:w-52"><Select aria-label="Sort members" value={sort} onChange={event => setSort(event.target.value)} className="bg-card">{SORTS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}</Select></div>
          </div>
          <div role="group" aria-label="Filter members" className="flex flex-wrap gap-2">
            {filters.map(({ id, label }) => <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)} className="chip">{label}</button>)}
          </div>
        </div>

        {shown.length === 0
          ? <EmptyState icon={SearchX} title="No members match your search or filter" />
          : <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
              {shown.map(member => (
                <li key={member.id}>
                  <Link to="/trips/$tripId/members/$memberId" params={{ tripId: trip.id, memberId: member.id }}
                    className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                    <MemberLine trip={trip} member={member} balance={balances[member.id] || NOTHING} expenses={paid.length} included={paid.filter(expense => expense.expense_splits?.some(share => share.member_id === member.id)).length}>
                      <ExpectedAmount value={expected[member.id]} currency={trip.currency} />
                      <HeldAmount trip={trip} memberId={member.id} />
                    </MemberLine>
                    <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>}
      </>}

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
