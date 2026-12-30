import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { format } from 'date-fns'
import { ChevronRight, Download, Minus, MoreVertical, Pencil, Plus, Receipt, Trash2, UserCheck, UserMinus, Wallet } from 'lucide-react'
import { ExpenseLine } from '@/components/expenses/ExpenseLine'
import { CashCard } from '@/components/funds/CashCard'
import { WalletDialog, type WalletMove } from '@/components/funds/WalletDialog'
import { WalletHistory } from '@/components/funds/WalletHistory'
import { LoadError } from '@/components/layout/LoadError'
import { PendingBadge } from '@/components/layout/SyncStatus'
import { ExpectedAmount } from '@/components/members/ExpectedAmount'
import { DeleteMemberDialog, EditMemberDialog, MemberStatusDialog } from '@/components/members/MemberDialogs'
import { Avatar } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { ConfirmModal } from '@/components/ui/confirm-modal'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Money } from '@/components/ui/money'
import { PageHeader, SectionTitle } from '@/components/ui/page-header'
import { Segmented } from '@/components/ui/segmented'
import { PageSkeleton } from '@/components/ui/skeleton'
import { useTrip } from '@/features/trips/hooks/useTrip'
import { useTripAccess } from '@/features/trips/hooks/useTripAccess'
import { describeBalance } from '@/lib/balance-text'
import { calculateMemberBalances } from '@/lib/balances'
import { activeExpenses, NO_FILTERS, saveFilters, savePlace, sortExpenses } from '@/lib/expense-list'
import { expectedByMember } from '@/lib/expected'
import { formatMoney } from '@/lib/money'
import type { TripAccess } from '@/lib/permissions'
import type { TripDetails, TripMember } from '@/types/trip'

const FIRST_SHOWN = 10

/** Their share of each expense, and the expenses they are not part of. */
function MemberExpenses({ trip, member, access }: { trip: TripDetails; member: TripMember; access: TripAccess }) {
  const [view, setView] = useState<'IN' | 'OUT'>('IN')
  const [showAll, setShowAll] = useState(false)
  const { included, missing } = useMemo(() => {
    const all = sortExpenses(activeExpenses(trip.expenses), 'DATE_DESC').map(expense => ({ expense, share: expense.expense_splits?.find(split => split.member_id === member.id)?.amount_paise }))
    return { included: all.filter(({ share }) => share !== undefined), missing: all.filter(({ share }) => share === undefined) }
  }, [trip.expenses, member.id])
  const list = view === 'IN' || !missing.length ? included : missing
  const shown = showAll ? list : list.slice(0, FIRST_SHOWN)

  return (
    <Card className="min-w-0 space-y-2 p-4 md:p-5">
      <SectionTitle>Expenses</SectionTitle>
      {missing.length > 0 && <Segmented label="Which expenses" value={view} onChange={value => { setView(value); setShowAll(false) }} options={[{ value: 'IN', label: `Included (${included.length})` }, { value: 'OUT', label: `Not included (${missing.length})` }]} />}
      {list.length === 0 && <p className="flex items-center gap-2 py-3 text-sm text-muted-foreground"><Receipt aria-hidden="true" className="h-5 w-5" /> {member.name} is not in any expense yet.</p>}
      <ul className="divide-y divide-border">
        {shown.map(({ expense, share }) => (
          <li key={expense.id} className="flex items-center gap-2">
            {/* Opens the list with this expense unfolded, where the receipt, the history and the other people are. */}
            <Link to="/trips/$tripId/expenses" params={{ tripId: trip.id }} onClick={() => { saveFilters(trip.id, NO_FILTERS); savePlace(trip.id, expense.id) }}
              className="flex min-w-0 flex-1 items-center gap-3 rounded-xl py-3 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <ExpenseLine trip={trip} expense={expense} showDay share={share} />
              {share !== undefined && !access.canEditExpense(expense) && <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />}
            </Link>
            {access.canEditExpense(expense) && <Button asChild variant="ghost" size="icon" className="-mr-2">
              <Link to="/trips/$tripId/expenses/$expenseId/edit" params={{ tripId: trip.id, expenseId: expense.id }} aria-label={`Edit ${expense.title}`}><Pencil /></Link>
            </Button>}
          </li>
        ))}
      </ul>
      {list.length > shown.length && <Button type="button" variant="outline" className="w-full" onClick={() => setShowAll(true)}>Show all {list.length}</Button>}
    </Card>
  )
}

export default function MemberDetailPage() {
  const { tripId, memberId } = useParams({ strict: false }) as { tripId: string; memberId: string }
  const navigate = useNavigate()
  const { data: trip, isLoading, refetch } = useTrip(tripId)
  const access = useTripAccess(trip)
  const [move, setMove] = useState<WalletMove | null>(null)
  const [exporting, setExporting] = useState(false)
  const [dialog, setDialog] = useState<'EDIT' | 'STATUS' | 'DELETE' | null>(null)
  const { balance, expected } = useMemo(() => {
    if (!trip) return {}
    const balances = calculateMemberBalances(trip.trip_members, trip.expenses, trip.fund_transactions)
    return { balance: balances[memberId], expected: expectedByMember(trip, balances)[memberId] }
  }, [trip, memberId])
  const member = trip?.trip_members.find(item => item.id === memberId)

  if (isLoading) return <PageSkeleton hero />
  if (!trip || !member || !balance) return <LoadError retry={refetch} />

  const money = (paise: number) => formatMoney(paise, trip.currency)
  const { label, tone, amount } = describeBalance(balance.finalBalance, trip.rounding_mode)
  const inactive = member.status === 'INACTIVE'
  const canEdit = access.can('members.edit')
  const canDelete = access.can('members.delete')
  const canAddMoney = access.can('wallet.add')
  const canWithdraw = access.can('wallet.withdraw')
  const canAddExpense = access.can('expenses.add')
  const funds = trip.fund_transactions.filter(fund => fund.member_id === memberId)

  return (
    <div className="space-y-4">
      <PageHeader back={{ label: 'Back to members', to: '/trips/$tripId/members', params: { tripId } }}
        title={<span className="flex items-center gap-3"><Avatar name={member.name} className="h-11 w-11 text-base" /><span className="min-w-0">{member.name}</span></span>}>
        <Button variant="outline" onClick={() => setExporting(true)} aria-label="Export PDF"><Download /> <span className="max-sm:hidden">Export PDF</span></Button>
        {(canEdit || canDelete) && <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="Member actions"><MoreVertical /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            {canEdit && <DropdownMenuItem onSelect={() => setDialog('EDIT')}><Pencil /> Edit Details</DropdownMenuItem>}
            {canEdit && <DropdownMenuItem onSelect={() => setDialog('STATUS')}>{inactive ? <><UserCheck /> Enable Member</> : <><UserMinus /> Disable Member</>}</DropdownMenuItem>}
            {canEdit && canDelete && <DropdownMenuSeparator />}
            {canDelete && <DropdownMenuItem onSelect={() => setDialog('DELETE')} className="text-negative focus:text-negative"><Trash2 /> Delete Member</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>}
      </PageHeader>
      <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        Joined {format(new Date(member.created_at), 'MMM yyyy')}{member.note && ` · ${member.note}`}
        {inactive && <Badge variant="secondary">Inactive</Badge>}<PendingBadge show={member.pending} />
      </p>

      <div className="grid items-start gap-4 lg:grid-cols-[23rem_minmax(0,1fr)] lg:gap-6">
        <div className="min-w-0 space-y-4">
          <Card className="space-y-4 p-5">
            <section aria-label="Balance">
              <p className="text-sm font-medium text-muted-foreground">{label}</p>
              <p className="mt-1 text-4xl font-extrabold tracking-tight"><Money paise={amount} currency={trip.currency} tone={tone === 'muted' ? 'plain' : tone} /></p>
              <ExpectedAmount value={expected} currency={trip.currency} className="mt-2" />
              <dl className="mt-4 grid grid-cols-3 gap-3 border-t border-border pt-4">
                <div><dt className="text-xs text-muted-foreground">Paid</dt><dd className="font-bold tabular-nums">{money(balance.totalPaid)}</dd></div>
                <div><dt className="text-xs text-muted-foreground">In the wallet</dt><dd className="font-bold tabular-nums">{money(balance.walletContribution)}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Share</dt><dd className="font-bold tabular-nums">{money(balance.totalOwed)}</dd></div>
              </dl>
            </section>
            {(canAddMoney || canWithdraw || (canAddExpense && !inactive)) && <div className="flex flex-wrap gap-2 *:flex-[1_1_8rem]">
              {canAddMoney && <Button onClick={() => setMove({ action: 'ADD', memberId })}><Plus /> Add money</Button>}
              {canWithdraw && <Button variant="outline" onClick={() => setMove({ action: 'REMOVE', memberId })}><Minus /> Withdraw</Button>}
              {canAddExpense && !inactive && <Button variant="outline" asChild><Link to="/trips/$tripId/expenses/new" params={{ tripId }} search={{ prefillMemberId: memberId }}><Receipt /> Paid an expense</Link></Button>}
            </div>}
          </Card>
          <CashCard trip={trip} access={access} memberId={memberId} />
          <Card className="p-4 md:p-5">
            <SectionTitle>Wallet history</SectionTitle>
            {funds.length === 0
              ? <p className="flex items-center gap-2 py-3 text-sm text-muted-foreground"><Wallet aria-hidden="true" className="h-5 w-5" /> No money put in or taken out yet.</p>
              : <WalletHistory currency={trip.currency} entries={funds.map(({ id, transaction_type, amount_paise, note, occurred_at, pending }) =>
                  ({ id, title: transaction_type === 'ADD' ? 'Put in' : 'Taken out', type: transaction_type === 'ADD' ? 'ADD' : 'REMOVE', amount_paise, note, occurred_at, pending }))} />}
          </Card>
        </div>
        <MemberExpenses trip={trip} member={member} access={access} />
      </div>

      <WalletDialog trip={trip} move={move} onClose={() => setMove(null)} />
      {dialog === 'EDIT' && <EditMemberDialog trip={trip} member={member} onClose={() => setDialog(null)} />}
      {dialog === 'STATUS' && <MemberStatusDialog trip={trip} member={member} access={access} onClose={() => setDialog(null)} />}
      {dialog === 'DELETE' && <DeleteMemberDialog trip={trip} member={member} onClose={() => setDialog(null)} onDeleted={() => { void navigate({ to: '/trips/$tripId/members', params: { tripId } }) }} />}
      <ConfirmModal isOpen={exporting} onClose={() => setExporting(false)} title="Export member statement" confirmLabel="Download PDF" isDestructive={false}
        description="Includes this member's expense shares, direct payments, wallet deposits and refunds."
        onConfirm={async () => { const { exportUserReportPDF } = await import('@/lib/pdf'); await exportUserReportPDF(trip, member) }} />
    </div>
  )
}
