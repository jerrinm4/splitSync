import { useMemo, useState } from 'react'
import { useParams } from '@tanstack/react-router'
import { format } from 'date-fns'
import { ChevronDown, Download, Receipt } from 'lucide-react'
import { CategoryLine } from '@/components/expenses/CategoryLine'
import { ExpenseDetails } from '@/components/expenses/ExpenseDetails'
import { ExpenseLine } from '@/components/expenses/ExpenseLine'
import { ExportMenu } from '@/components/expenses/ExportMenu'
import { ThemeMenu } from '@/components/layout/ThemeMenu'
import { MemberLine } from '@/components/members/MemberLine'
import { SharedLinkStatus } from '@/components/shared/SharedLinkStatus'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Hero, HeroFigures } from '@/components/ui/hero'
import { Segmented } from '@/components/ui/segmented'
import { useSharedLink } from '@/features/trips/hooks/useSharedLink'
import { useSharedTrip } from '@/features/trips/hooks/useSharedTrip'
import { moneyLeft } from '@/lib/cash'
import { fromDateOnly } from '@/lib/dates'
import { moneyBoard } from '@/lib/expected'
import { activeExpenses, dayLabel, groupExpenses, isEstimated, NO_CATEGORY, payersOf, sortExpenses, summarizeExpenses, totalOf } from '@/lib/expense-list'
import { applyRounding, formatMoney } from '@/lib/money'
import { peopleOf, sponsorGave, sponsorsOf } from '@/lib/sponsors'
import { useTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'
import type { Expense, SharedOverview, TripDetails, TripMember } from '@/types/trip'

const LIST = 'divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card'
const LINE = 'flex w-full items-center gap-3 px-4 py-3 text-left'
const ROW = `${LINE} transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring`

const countText = (people: number) => people === 1 ? '1 person' : `${people} people`

const Chevron = ({ open }: { open: boolean }) => <ChevronDown aria-hidden="true" className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />

/** Without the split there is nothing to open, so each expense is a plain line. */
function Expenses({ trip, expenses, showSplit }: { trip: TripDetails; expenses: Expense[]; showSplit: boolean }) {
  const [open, setOpen] = useState<string | null>(null)
  if (!expenses.length) return <EmptyState icon={Receipt} title="No expenses yet" />
  return <>
    {groupExpenses(sortExpenses(expenses, 'DATE_DESC'), 'DATE_DESC').map(({ day, expenses: list }) => (
      <section key={day} aria-labelledby={`day-${day}`}>
        <h2 id={`day-${day}`} className="mb-2 px-1 text-sm font-semibold text-muted-foreground">{dayLabel(day!)}</h2>
        <ul className={LIST}>
          {list.map(expense => !showSplit ? (
            <li key={expense.id}>
              <div className={LINE}><ExpenseLine trip={trip} expense={expense} /></div>
              {expense.note && <p className="-mt-1 break-words pb-3 pl-[4.25rem] pr-4 text-xs text-muted-foreground">{expense.note}</p>}
            </li>
          ) : (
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

/** What one person has to pay for in each group, and what they were asked for. */
function PerHead({ groups, expenses, round }: { groups: NonNullable<SharedOverview['groups']>; /** How many are paid. */ expenses: number; round: (amount: number) => string }) {
  const named = groups.some(({ name }) => name)
  return (
    <section aria-labelledby="per-head">
      <h2 id="per-head" className="mb-2 px-1 text-sm font-semibold text-muted-foreground">Per head</h2>
      <ul className={LIST}>
        {groups.map(({ name, people, asked, share, lowest, highest }, index) => {
          // An equal split leaves over some paise, and those are no difference.
          const even = share === null || highest! - lowest! <= expenses + 1
          return (
            <li key={index} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 px-4 py-3 text-sm">
              <span className="min-w-0 flex-[1_1_8rem]"><span className="block font-semibold [overflow-wrap:anywhere]">{name || (named ? 'Everyone else' : 'Everyone')}</span>
                <span className="text-xs text-muted-foreground">{countText(people)}{share === null ? ', no costs yet' : asked ? ` · Asked for ${round(asked)}` : ''}</span></span>
              <span className="shrink-0 font-bold tabular-nums">{even ? round(share ?? asked!) : `${round(lowest!)} to ${round(highest!)}`}{even && people > 1 && <span className="text-xs font-normal text-muted-foreground"> each</span>}</span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** Without the split a person has nothing to open: the line says it all. */
function Members({ trip, members, expenses, showSplit }: { trip: TripDetails; members: TripMember[]; expenses: Expense[]; showSplit: boolean }) {
  const [open, setOpen] = useState<string | null>(null)
  const board = useMemo(() => moneyBoard(trip, 'ACTUAL'), [trip])
  const paid = expenses.filter(expense => !isEstimated(expense))
  const amountsOf = (list: Expense[], memberId: string, shares: (expense: Expense) => { member_id: string; amount_paise: number }[]) => list.flatMap(expense => {
    const share = shares(expense).find(item => item.member_id === memberId)
    return share ? [{ expense, amount: share.amount_paise }] : []
  })
  const sharesOf = (expense: Expense) => expense.expense_splits || []
  return (
    <ul className={LIST}>
      {members.map(member => {
        const line = (included?: number) => <MemberLine trip={trip} member={member} wallet={board.wallets[member.id]!} position={board.positions[member.id]!} expenses={paid.length} included={included} />
        if (!showSplit) return <li key={member.id} className={LINE}>{line()}</li>
        const isOpen = open === member.id
        const paidFor = amountsOf(paid, member.id, payersOf)
        const fromWallet = paidFor.reduce((sum, { amount }) => sum + amount, 0) - board.wallets[member.id]!.own
        return (
          <li key={member.id} className={cn(isOpen && 'bg-muted/40')}>
            <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : member.id)} className={ROW}>
              {line(amountsOf(paid, member.id, sharesOf).length)}<Chevron open={isOpen} />
            </button>
            {isOpen && <div className="grid gap-4 border-t border-border px-4 pb-4 pt-3 sm:grid-cols-2">
              <MemberParts title="Their share" parts={amountsOf(expenses, member.id, sharesOf)} currency={trip.currency} />
              {paidFor.length > 0 && <div><MemberParts title="Paid" parts={paidFor} currency={trip.currency} />{fromWallet > 0 && <p className="mt-1 text-xs text-muted-foreground">{formatMoney(fromWallet, trip.currency)} of this was money from the shared wallet.</p>}</div>}
              {!amountsOf(expenses, member.id, sharesOf).length && !paidFor.length && <p className="text-sm text-muted-foreground">Not in any expense yet.</p>}
            </div>}
          </li>
        )
      })}
    </ul>
  )
}

function Categories({ trip, expenses, perPerson }: { trip: TripDetails; expenses: Expense[]; perPerson?: (amount: number) => string }) {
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
              {perPerson && peopleOf(trip).length > 0 && <><span>{perPerson(category.spent)} per person</span>{expected !== category.spent && <span>{perPerson(expected)} per person expected</span>}</>}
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
  useTheme()

  const status = link.getStatus(tripQuery)
  if (status !== 'ready' || !trip) return <SharedLinkStatus status={status === 'ready' ? 'loading' : status} onPin={link.setPin} onRetry={() => link.retry(tripQuery)} />

  // The database only sends what an admin wants to show. An overview is missing while it does not have the last update.
  const { overview } = trip
  const showSplit = trip.share_show_split === true
  const showPeople = !!overview?.people
  const exact = (amount: number) => formatMoney(amount, trip.currency)
  const round = (amount: number) => formatMoney(applyRounding(amount, trip.rounding_mode, 'COLLECT'), trip.currency)
  const members = peopleOf(trip).sort((a, b) => a.name.localeCompare(b.name))
  const sponsors = sponsorsOf(trip).sort((a, b) => a.name.localeCompare(b.name))
  const perPerson = (amount: number) => members.length ? round(Math.round(amount / members.length)) : '—'
  const expenses = activeExpenses(trip.expenses)
  const paid = expenses.filter(expense => !isEstimated(expense))
  const spent = totalOf(paid)
  const estimated = totalOf(expenses) - spent
  const { wallets } = moneyBoard(trip, 'ACTUAL')
  // Everything people and sponsors put in: through the wallet, or by paying an expense themselves. Less what was spent, it is what is left.
  const left = overview?.left ?? moneyLeft(trip)
  const collected = overview?.collected ?? left + spent
  const groups = overview?.groups || []
  const views: { value: typeof view; label: string }[] = [
    { value: 'EXPENSES', label: `Expenses (${expenses.length})` }, ...(showPeople ? [{ value: 'MEMBERS' as const, label: `People (${members.length})` }] : []),
    ...(trip.expense_categories.length ? [{ value: 'CATEGORIES' as const, label: 'Categories' }] : []),
  ]
  const shown = views.some(({ value }) => value === view) ? view : 'EXPENSES'
  const dates = trip.start_date && [trip.start_date, trip.end_date].filter(day => !!day).map(day => format(fromDateOnly(day!), 'd MMM yyyy')).join(' – ')

  return (
    <div className="mx-auto min-h-[calc(100dvh-2rem)] max-w-4xl space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">{trip.name}</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">{[dates, countText(members.length)].filter(Boolean).join(' · ')}</p>
          {trip.note && <p className="mt-1 text-sm text-muted-foreground">{trip.note}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {/* The file has what the page shows, in the same order. */}
          {expenses.length > 0 && <ExportMenu trip={trip} expenses={sortExpenses(expenses, 'DATE_DESC')} hasShares={showSplit}>
            <Button variant="ghost" className="max-sm:w-11 max-sm:px-0" aria-label="Export expenses"><Download /> <span className="max-sm:hidden">Export</span></Button>
          </ExportMenu>}
          <ThemeMenu />
        </div>
      </div>

      <Hero label="Totals">
        <HeroFigures className="border-0 bg-transparent p-0" figures={[{ label: 'Collected', value: exact(collected) }, { label: 'Spent', value: exact(spent) }, { label: 'Left', value: exact(left), tone: left < 0 ? 'negative' : 'plain' }]} />
        {estimated > 0 && <p className="text-sm text-muted-foreground">{exact(estimated)} more is planned and not paid yet.</p>}
      </Hero>

      {groups.length > 0 && <PerHead groups={groups} expenses={paid.length} round={round} />}

      {views.length > 1 && <Segmented label="What to show" value={shown} onChange={setView} options={views} />}
      {shown === 'EXPENSES' && <Expenses trip={trip} expenses={expenses} showSplit={showSplit} />}
      {shown === 'MEMBERS' && <section aria-label="People"><h2 className="sr-only">People</h2><Members trip={trip} members={members} expenses={expenses} showSplit={showSplit} />
        {sponsors.length > 0 && <div className="mt-4"><h3 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">Sponsors</h3>
          <ul className={LIST}>{sponsors.map(({ id, name, sponsor_label }) => (
            <li key={id} className="flex items-start justify-between gap-3 px-4 py-3 text-sm">
              <span className="min-w-0"><span className="block break-words font-semibold">{name}</span><span className="text-xs text-muted-foreground">{sponsor_label}</span></span>
              <span className="shrink-0 font-bold tabular-nums">{round(sponsorGave(wallets[id]!))}</span>
            </li>))}</ul></div>}
      </section>}
      {shown === 'CATEGORIES' && <section aria-label="Categories"><h2 className="sr-only">Categories</h2><Categories trip={trip} expenses={expenses} perPerson={groups.length === 1 ? perPerson : undefined} /></section>}
    </div>
  )
}
