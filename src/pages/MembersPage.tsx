import { useCallback, useMemo, useRef, useState } from 'react'
import { useParams } from '@tanstack/react-router'
import { ArrowUpDown, Download, Search, SearchX, UserPlus, Users } from 'lucide-react'
import { ClosedNote } from '@/components/closing/ClosedNote'
import { MoneyBoard } from '@/components/events/MoneyBoard'
import { SettleDialog } from '@/components/funds/SettleDialog'
import { WalletDialog, type WalletMove } from '@/components/funds/WalletDialog'
import { LoadError } from '@/components/layout/LoadError'
import { AddMembersDialog } from '@/components/members/AddMembersDialog'
import { CopyDialog } from '@/components/members/CopyDialog'
import { LetterSlider } from '@/components/members/LetterSlider'
import { ManageGroupsModal } from '@/components/members/ManageGroupsModal'
import { MemberCard } from '@/components/members/MemberCard'
import { SponsorCard } from '@/components/members/SponsorCard'
import { Button } from '@/components/ui/button'
import { ConfirmModal } from '@/components/ui/confirm-modal'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { PageSkeleton } from '@/components/ui/skeleton'
import { useMoneyBoard } from '@/features/trips/hooks/useMoneyBoard'
import { useTrip } from '@/features/trips/hooks/useTrip'
import { useTripAccess } from '@/features/trips/hooks/useTripAccess'
import { FILTERS, isSettled, settleStep, type BoardFilter, type MoneyBoard as Board, type SettleStep } from '@/lib/expected'
import { letterOf } from '@/lib/letters'
import { peopleOf, sponsorsOf } from '@/lib/sponsors'
import { cn } from '@/lib/utils'
import type { TripMember } from '@/types/trip'

const byName = (a: TripMember, b: TripMember) => a.name.localeCompare(b.name)
type Compare = (a: TripMember, b: TripMember) => number
/** Below zero for someone who still has to hand over money. */
const balanceOf = (board: Board, { id }: TripMember) => -(board.positions[id]?.settle.net || 0)
const shareOf = (board: Board, { id }: TripMember) => board.wallets[id]?.share || 0
const SORTS: { id: string; label: string; compare: (board: Board) => Compare }[] = [
  { id: 'NAME_ASC', label: 'Name, A to Z', compare: () => byName },
  { id: 'NAME_DESC', label: 'Name, Z to A', compare: () => (a, b) => byName(b, a) },
  { id: 'BALANCE_LOW', label: 'Owes most first', compare: board => (a, b) => balanceOf(board, a) - balanceOf(board, b) },
  { id: 'BALANCE_HIGH', label: 'Gets back most first', compare: board => (a, b) => balanceOf(board, b) - balanceOf(board, a) },
  { id: 'COST_HIGH', label: 'Highest share first', compare: board => (a, b) => shareOf(board, b) - shareOf(board, a) },
  { id: 'COST_LOW', label: 'Lowest share first', compare: board => (a, b) => shareOf(board, a) - shareOf(board, b) },
  { id: 'DEFAULT', label: 'Order added', compare: () => (a, b) => a.created_at.localeCompare(b.created_at) },
]

const count = (amount: number) => `${amount} ${amount === 1 ? 'person' : 'people'}`
/** With fewer people than this, everyone is found at a glance. */
const SLIDER_FROM = 10
const SPOT_MS = 900

export default function MembersPage() {
  const { tripId } = useParams({ strict: false }) as { tripId: string }
  const { data: trip, isLoading, refetch } = useTrip(tripId)
  const access = useTripAccess(trip)
  const [search, setSearch] = useState('')
  const [state, setState] = useState<BoardFilter | 'SETTLED'>()
  const [groupId, setGroupId] = useState<string>()
  const [sort, setSort] = useState('NAME_ASC')
  const [letter, setLetter] = useState<string>()
  const [exporting, setExporting] = useState(false)
  const [adding, setAdding] = useState<WalletMove | null>(null)
  const [settling, setSettling] = useState<string | null>(null)

  const board = useMoneyBoard(trip)
  const everyone = useMemo(() => trip ? peopleOf(trip) : [], [trip])
  const sorted = useMemo(() => board ? [...everyone].sort((SORTS.find(({ id }) => id === sort) || SORTS[0]!).compare(board)) : [], [everyone, sort, board])
  const group = trip?.trip_member_groups.find(({ id }) => id === groupId)
  const { active, disabled, sponsors } = useMemo(() => {
    const text = search.trim().toLowerCase()
    const position = (member: TripMember) => board?.positions[member.id]
    const isWanted = (member: TripMember) => (!state || (!!position(member) && (state === 'SETTLED' ? isSettled(position(member)!) : FILTERS[state](position(member)!)))) && (!group || group.member_ids.includes(member.id))
      && (!text || member.name.toLowerCase().includes(text) || !!member.note?.toLowerCase().includes(text))
    const shown = sorted.filter(isWanted)
    return {
      active: shown.filter(({ status }) => status !== 'INACTIVE'), disabled: shown.filter(({ status }) => status === 'INACTIVE'),
      // A sponsor is never settled or to collect from, but can hold wallet money like anyone else.
      sponsors: trip && (!state || state === 'HOLDING') ? sponsorsOf(trip).filter(isWanted).sort(byName) : [],
    }
  }, [trip, sorted, search, state, group, board])

  const takeStep = useCallback((step: SettleStep, memberId: string, amountPaise: number) => {
    if (step === 'SETTLE') setSettling(memberId)
    else setAdding({ type: step === 'COLLECT' ? 'ADD' : 'REMOVE', memberId, amountPaise })
  }, [])
  // Whoever was jumped to stays marked for a moment after the thumb is lifted.
  const spotEnds = useRef<ReturnType<typeof setTimeout>>(undefined)
  const spot = useCallback((next: string | undefined) => {
    clearTimeout(spotEnds.current)
    if (next) setLetter(next)
    else spotEnds.current = setTimeout(() => setLetter(undefined), SPOT_MS)
  }, [])

  if (isLoading) return <PageSkeleton />
  if (!trip || !board) return <LoadError retry={refetch} />

  const canAdd = access.can('members.add')
  const canGroup = canAdd || access.can('members.edit') || access.can('members.delete')
  const sponsorCount = trip.trip_members.length - everyone.length
  const members = [...everyone].sort((a, b) => a.created_at.localeCompare(b.created_at))
  const shown = active.length + disabled.length
  const searching = !!search.trim() || !!state || !!group
  const bySomethingElse = sort !== 'NAME_ASC'
  const can = { add: access.can('wallet.add'), withdraw: access.can('wallet.withdraw') }
  const card = (member: TripMember) => (
    <MemberCard key={member.id} tripId={trip.id} currency={trip.currency} rounding={trip.rounding_mode ?? 'PAISE'} member={member} wallet={board.wallets[member.id]!} position={board.positions[member.id]!}
      expected={board.expected[member.id]} spotted={letter !== undefined && member.status !== 'INACTIVE' && letterOf(member.name) === letter} step={settleStep(board.positions[member.id]!, can)} onStep={takeStep} />
  )

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {/* With large phone text the buttons go below the title. */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-[1_1_7.25rem]">
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Members</h1>
          <p className="text-sm text-muted-foreground">{count(everyone.length)}{sponsorCount > 0 && ` · ${sponsorCount} ${sponsorCount === 1 ? 'sponsor' : 'sponsors'}`}</p>
        </div>
        <div className="flex gap-2">
          {trip.trip_members.length > 0 && <>
            <CopyDialog trip={trip} members={sorted} board={board} />
            <Button variant="outline" size="icon" aria-label="Export member balances as PDF" onClick={() => setExporting(true)}><Download /></Button>
          </>}
          {canAdd && <AddMembersDialog trip={trip} access={access}><Button aria-label="Add member" className="max-[359px]:w-11 max-[359px]:px-0"><UserPlus /> <span className="max-[359px]:hidden">Add</span></Button></AddMembersDialog>}
        </div>
      </div>

      {trip.trip_members.length === 0 ? (
        <EmptyState icon={Users} title="No members yet">{canAdd ? 'Add the people who share the costs. You only need their names.' : 'The people who share the costs show here.'}</EmptyState>
      ) : <>
        {access.closed && <ClosedNote trip={trip} />}
        <MoneyBoard trip={trip} board={board} filter={{ value: state === 'SETTLED' ? undefined : state, onChange: setState }} />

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
          <div role="group" aria-label="Groups" className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 py-0.5 md:mx-0 md:flex-wrap md:px-0">
            {canGroup && <ManageGroupsModal trip={trip} members={members} groups={trip.trip_member_groups}><button type="button" aria-label="Manage member groups" className="chip border-dashed font-semibold text-primary"><Users aria-hidden="true" className="h-4 w-4" /> Groups</button></ManageGroupsModal>}
            <button type="button" aria-pressed={state === 'SETTLED'} onClick={() => setState(state === 'SETTLED' ? undefined : 'SETTLED')} className="chip">Settled <span className="text-xs opacity-80">{board.settled}</span></button>
            {trip.trip_member_groups.map(({ id, name, member_ids }) => (
              <button key={id} type="button" aria-pressed={groupId === id} onClick={() => setGroupId(groupId === id ? undefined : id)} className="chip"><span className="max-w-[10rem] truncate">{name}</span> <span className="text-xs opacity-80">{member_ids.length}</span></button>
            ))}
          </div>
        </div>

        {(searching || bySomethingElse) && <div className="flex min-h-6 items-center justify-between gap-3 px-1 text-sm text-muted-foreground">
          <p role="status">{searching ? `${shown} of ${count(everyone.length)}` : count(shown)}{bySomethingElse && ` · ${SORTS.find(({ id }) => id === sort)?.label}`}</p>
          <button type="button" onClick={() => { setSearch(''); setState(undefined); setGroupId(undefined); setSort('NAME_ASC') }} className="relative shrink-0 rounded font-semibold text-primary underline-offset-4 after:absolute after:-inset-2.5 after:content-[''] hover:underline">Show all</button>
        </div>}

        {shown === 0 && sponsors.length === 0 && <EmptyState icon={SearchX} title="No members match your search or filter" />}
        {active.length > 0 && <ul aria-label="Members" className="grid gap-2 md:grid-cols-2 md:gap-3">{active.map(card)}</ul>}
        {disabled.length > 0 && <section aria-labelledby="disabled-members" className="space-y-2">
          <h2 id="disabled-members" className="px-1 pt-2 text-sm font-semibold text-muted-foreground">Not taking part, not in new expenses</h2>
          <ul className="grid gap-2 md:grid-cols-2 md:gap-3">{disabled.map(card)}</ul>
        </section>}
        {sponsors.length > 0 && <section aria-labelledby="sponsors" className="space-y-2">
          <h2 id="sponsors" className="px-1 pt-2 text-sm font-semibold text-muted-foreground">Sponsors, their money lowers everyone's share</h2>
          <ul className="grid gap-2 md:grid-cols-2 md:gap-3">{sponsors.map(member => <SponsorCard key={member.id} trip={trip} member={member} wallet={board.wallets[member.id]!} onAdd={can.add && !access.closed ? () => setAdding({ type: 'ADD', memberId: member.id }) : undefined} />)}</ul>
        </section>}
        {active.length >= SLIDER_FROM && sort.startsWith('NAME') && <LetterSlider people={active} onLetter={spot} />}
      </>}

      <WalletDialog trip={trip} move={adding} onClose={() => setAdding(null)} />
      <SettleDialog trip={trip} memberId={settling} onClose={() => setSettling(null)} />
      <ConfirmModal
        isOpen={exporting}
        onClose={() => setExporting(false)}
        onConfirm={async () => { const { exportMembersPDF } = await import('@/lib/pdf'); await exportMembersPDF(trip, [...members, ...sponsorsOf(trip)], board.view) }}
        title="Export as PDF"
        confirmLabel="Download PDF"
        description="Download what everyone put in, what they should pay, and what they owe or get back."
        isDestructive={false}
      />
    </div>
  )
}
