import { useMemo, useState } from 'react'
import { useParams } from '@tanstack/react-router'
import { format } from 'date-fns'
import { ChevronDown, Receipt } from 'lucide-react'
import { CategoryLine } from '@/components/expenses/CategoryLine'
import { ExpenseDetails } from '@/components/expenses/ExpenseDetails'
import { ExpenseLine } from '@/components/expenses/ExpenseLine'
import { ThemeMenu } from '@/components/layout/ThemeMenu'
import { MemberLine } from '@/components/members/MemberLine'
import { SharedLinkStatus } from '@/components/shared/SharedLinkStatus'
import { EmptyState } from '@/components/ui/empty-state'
import { Segmented } from '@/components/ui/segmented'
import { useSharedLink } from '@/features/trips/hooks/useSharedLink'
import { useSharedTrip } from '@/features/trips/hooks/useSharedTrip'
import { calculateMemberBalances, calculateWalletBalance, type Balance } from '@/lib/balances'
import { fromDateOnly } from '@/lib/dates'
import { expectedCost } from '@/lib/expected'
import { activeExpenses, dayLabel, groupExpenses, isEstimated, NO_CATEGORY, payersOf, sortExpenses, summarizeExpenses, totalOf } from '@/lib/expense-list'
import { applyRounding, formatMoney } from '@/lib/money'
import { useTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'
import type { Expense, TripDetails, TripMember } from '@/types/trip'

const LIST = 'divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card'
const ROW = 'flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring'
const NOTHING: Balance = { totalPaid: 0, totalOwed: 0, walletContribution: 0, finalBalance: 0 }

const Chevron = ({ open }: { open: boolean }) => <ChevronDown aria-hidden="true" className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />

function Expenses({ trip, expenses }: { trip: TripDetails; expenses: Expense[] }) {
  const [open, setOpen] = useState<string | null>(null)
  if (!expenses.length) return <EmptyState icon={Receipt} title="No expenses yet" />
  return <>
    {groupExpenses(sortExpenses(expenses, 'DATE_DESC'), 'DATE_DESC').map(({ day, expenses: list }) => (
      <section key={day} aria-labelledby={`day-${day}`}>
        <h2 id={`day-${day}`} className="mb-2 px-1 text-sm font-semibold text-muted-foreground">{dayLabel(day!)}</h2>
        <ul className={LIST}>
          {list.map(expense => (
            <li key={expense.id} className={cn(open === expense.id && 'bg-muted/40')}>
              <button type="button" aria-expanded={open === expense.id} onClick={() => setOpen(open === expense.id ? null : expense.id)} className={ROW}><ExpenseLine trip={trip} expense={expense} /><Chevron open={open === expense.id} /></button>
              {open === expense.id && <div className="space-y-4 border-t border-border px-4 pb-4 pt-3"><ExpenseDetails trip={trip} expense={expense} /></div>}
            </li>
          ))}
        </ul>
      </section>
    ))}
  </>
}

function MemberParts({ title, parts, currency }: { title: string; parts: { expense: Expense; amount: number }[]; currency: string }) {
  if (!parts.length) return null
  return (
    <div>
      <h3 className="text-xs font-semibold text-muted-foreground">{title}</h3>
      <ul className="mt-1">
        {parts.map(({ expense, amount }) => (
          <li key={expense.id} className="flex justify-between gap-3 py-1 text-sm">
            <span className="min-w-0">{expense.title}{isEstimated(expense) && <span className="text-warning"> (estimated)</span>}</span><span className="shrink-0 font-medium tabular-nums">{formatMoney(amount, currency)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Members({ trip, members, expenses }: { trip: TripDetails; members: TripMember[]; expenses: Expense[] }) {
  const [open, setOpen] = useState<string | null>(null)
  const balances = useMemo(() => calculateMemberBalances(trip.trip_members, trip.expenses, trip.fund_transactions), [trip])
  const paid = expenses.filter(expense => !isEstimated(expense))
  const amountsOf = (list: Expense[], memberId: string, shares: (expense: Expense) => { member_id: string; amount_paise: number }[]) => list.flatMap(expense => {
    const share = shares(expense).find(item => item.member_id === memberId)
    return share ? [{ expense, amount: share.amount_paise }] : []
  })
  const sharesOf = (expense: Expense) => expense.expense_splits || []
  return (
    <ul className={LIST}>
      {members.map(member => {
        const isOpen = open === member.id
        return (
          <li key={member.id} className={cn(isOpen && 'bg-muted/40')}>
            <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : member.id)} className={ROW}>
              <MemberLine trip={trip} member={member} balance={balances[member.id] || NOTHING} expenses={paid.length} included={amountsOf(paid, member.id, sharesOf).length} /><Chevron open={isOpen} />
            </button>
            {isOpen && <div className="grid gap-4 border-t border-border px-4 pb-4 pt-3 sm:grid-cols-2">
              <MemberParts title="Their share" parts={amountsOf(expenses, member.id, sharesOf)} currency={trip.currency} />
              <MemberParts title="Paid" parts={amountsOf(paid, member.id, payersOf)} currency={trip.currency} />
              {!amountsOf(expenses, member.id, sharesOf).length && !amountsOf(paid, member.id, payersOf).length && <p className="text-sm text-muted-foreground">Not in any expense yet.</p>}
            </div>}
          </li>
        )
      })}
    </ul>
  )
}

function Categories({ trip, expenses, perPerson }: { trip: TripDetails; expenses: Expense[]; perPerson: (amount: number) => string }) {
  const known = new Set(trip.expense_categories.map(({ id }) => id))
  return (
    <ul className={LIST}>
      {summarizeExpenses(expenses, trip.expense_categories).categories.map(category => {
        const count = expenses.filter(({ category_id: id }) => category.id === NO_CATEGORY ? !id || !known.has(id) : id === category.id).length
        const expected = Math.max(category.spent + category.estimated, category.budget)
        return (
          <li key={category.id} className="space-y-2 px-4 py-3">
            <CategoryLine category={category} currency={trip.currency} />
            <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
              <span>{count} {count === 1 ? 'expense' : 'expenses'}</span>
              {trip.trip_members.length > 0 && <><span>{perPerson(category.spent)} per person</span>{expected !== category.spent && <span>{perPerson(expected)} per person expected</span>}</>}
            </p>
          </li>
        )
      })}
    </ul>
  )
}

export default function SharedTripPage() {
  const { shareToken } = useParams({ strict: false }) as { shareToken: string }
  const link = useSharedLink(shareToken)
  const tripQuery = useSharedTrip(link.token, link.pin)
  const trip = tripQuery.data
  const [view, setView] = useState<'EXPENSES' | 'MEMBERS' | 'CATEGORIES'>('EXPENSES')
  useTheme('light')

  const status = link.getStatus(tripQuery)
  if (status !== 'ready' || !trip) return <SharedLinkStatus status={status === 'ready' ? 'loading' : status} onPin={link.setPin} onRetry={() => link.retry(tripQuery)} />

  const round = (amount: number) => formatMoney(applyRounding(amount, trip.rounding_mode, 'COLLECT'), trip.currency)
  const members = [...trip.trip_members].sort((a, b) => a.name.localeCompare(b.name))
  const perPerson = (amount: number) => members.length ? round(Math.round(amount / members.length)) : '—'
  const expenses = activeExpenses(trip.expenses)
  const paid = expenses.filter(expense => !isEstimated(expense))
  const spent = totalOf(paid)
  const estimated = totalOf(expenses) - spent
  const cost = expectedCost(expenses, trip.expense_categories)
  // Everything people put in: through the wallet, or by paying an expense themselves.
  const collected = trip.fund_transactions.filter(fund => fund.transaction_type === 'ADD').reduce((sum, fund) => sum + fund.amount_paise, 0)
    + totalOf(paid.filter(expense => expense.payment_source !== 'TRIP_WALLET'))
  const figures: [string, string][] = [
    ['Per person', perPerson(spent)],
    ...(trip.show_estimated_per_head !== false && cost > 0 ? [['Per person, expected', perPerson(cost)] as [string, string]] : []),
    ...(estimated > 0 ? [['Estimated', round(estimated)] as [string, string]] : []),
    ['Collected', round(collected)],
    ['In the wallet', round(calculateWalletBalance(trip.expenses, trip.fund_transactions))],
  ]
  const dates = trip.start_date && [trip.start_date, trip.end_date].filter(day => !!day).map(day => format(fromDateOnly(day!), 'd MMM yyyy')).join(' – ')

  return (
    <div className="mx-auto min-h-[calc(100dvh-2rem)] max-w-4xl space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">{trip.name}</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">{[dates, `${members.length} ${members.length === 1 ? 'person' : 'people'}`].filter(Boolean).join(' · ')}</p>
          {trip.note && <p className="mt-1 text-sm text-muted-foreground">{trip.note}</p>}
        </div>
        <ThemeMenu fallback="light" />
      </div>

      <section aria-label="Totals" className="hero space-y-4 rounded-3xl p-5">
        <div>
          <p className="text-sm font-medium">Spent</p>
          <p className="mt-1 text-4xl font-extrabold tracking-tight tabular-nums">{round(spent)}</p>
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-[hsl(var(--hero-foreground)/0.25)] pt-4 sm:grid-cols-3">
          {figures.map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-xs opacity-90">{label}</dt><dd className="font-bold tabular-nums">{value}</dd></div>)}
        </dl>
      </section>

      <Segmented label="What to show" value={view} onChange={setView} options={[
        { value: 'EXPENSES', label: `Expenses (${expenses.length})` }, { value: 'MEMBERS', label: `Members (${members.length})` },
        ...(trip.expense_categories.length ? [{ value: 'CATEGORIES' as const, label: 'Categories' }] : []),
      ]} />
      {view === 'EXPENSES' && <Expenses trip={trip} expenses={expenses} />}
      {view === 'MEMBERS' && <section aria-label="Members"><h2 className="sr-only">Members</h2><Members trip={trip} members={members} expenses={expenses} /></section>}
      {view === 'CATEGORIES' && <section aria-label="Categories"><h2 className="sr-only">Categories</h2><Categories trip={trip} expenses={expenses} perPerson={perPerson} /></section>}
    </div>
  )
}
