import { LoadError } from '@/components/layout/LoadError'
import { useState, useMemo } from 'react'
import { Link, useParams, useSearch } from '@tanstack/react-router'
import { useActivity } from '@/features/activity/hooks/useActivity'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { useTrip } from '@/features/trips/hooks/useTrip'
import { activityActor, activityMatches, activityTypeLabel, completeLogs, describeActivity } from '@/lib/activity'
import type { ActivityKind } from '@/lib/activity'
import { fromDateOnly } from '@/lib/dates'
import { format, isToday, isYesterday } from 'date-fns'
import { History, Search, Plus, Pencil, Trash2, ArrowRight, X } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { PageHeader } from '@/components/ui/page-header'
import { Select } from '@/components/ui/select'
import { PageSkeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

const KINDS: Record<ActivityKind, { label: string; icon: typeof Plus; text: string; box: string }> = {
  ADDED: { label: 'Added', icon: Plus, text: 'text-positive', box: 'bg-positive/15' },
  CHANGED: { label: 'Changed', icon: Pencil, text: 'text-primary', box: 'bg-primary/15' },
  DELETED: { label: 'Deleted', icon: Trash2, text: 'text-negative', box: 'bg-negative/15' },
}

export default function ActivityPage() {
  const { tripId } = useParams({ strict: false }) as { tripId: string }
  const { expense: expenseId } = useSearch({ strict: false }) as { expense?: string }
  const { user } = useAuth()
  const { data: trip } = useTrip(tripId)
  const { data, isPending, error, refetch, hasNextPage, fetchNextPage, isFetchingNextPage, fetchStatus } = useActivity(trip?.pending ? '' : tripId, expenseId)

  const [kindFilter, setKindFilter] = useState<'ALL' | ActivityKind>('ALL')
  const [typeFilter, setTypeFilter] = useState('ALL')
  const [actorFilter, setActorFilter] = useState('ALL')
  const [searchQuery, setSearchQuery] = useState('')

  const entries = useMemo(() => completeLogs(data?.pages.flat() || [], trip)
    .map(log => ({ log, actor: activityActor(log, user?.id), description: describeActivity(log, trip) })), [data, trip, user?.id])
  const actors = useMemo(() => [...new Map(entries.map(entry => [entry.log.actor_user_id, entry.actor]))], [entries])
  const types = useMemo(() => [...new Set(entries.map(entry => entry.log.entity_type))], [entries])

  const hasFilters = kindFilter !== 'ALL' || typeFilter !== 'ALL' || actorFilter !== 'ALL' || !!searchQuery.trim()
  const clearFilters = () => { setKindFilter('ALL'); setTypeFilter('ALL'); setActorFilter('ALL'); setSearchQuery('') }
  const filtered = useMemo(() => entries.filter(({ log, description }) =>
    (kindFilter === 'ALL' || description.kind === kindFilter) && (typeFilter === 'ALL' || log.entity_type === typeFilter)
    && (actorFilter === 'ALL' || log.actor_user_id === actorFilter) && (!searchQuery.trim() || activityMatches(log, description, searchQuery))
  ), [entries, kindFilter, typeFilter, actorFilter, searchQuery])
  const days = useMemo(() => {
    const groups = new Map<string, typeof filtered>()
    for (const entry of filtered) {
      const day = format(new Date(entry.log.created_at), 'yyyy-MM-dd')
      groups.set(day, [...(groups.get(day) || []), entry])
    }
    return [...groups]
  }, [filtered])

  if (trip?.pending) return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader title="Activity Log" />
      <EmptyState icon={History} title="Not sent yet">The log starts once this event is sent. Until then, the sync button shows every change you made.</EmptyState>
    </div>
  )
  if (error && !data) return <LoadError retry={refetch} />
  if (isPending) return fetchStatus === 'paused' ? <LoadError retry={refetch} /> : <PageSkeleton />

  const expenseTitle = expenseId && (trip?.expenses.find(expense => expense.id === expenseId)?.title || entries[0]?.description.subject)

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader title="Activity Log" description={`${filtered.length} ${filtered.length === 1 ? 'entry' : 'entries'}`} />

      {expenseId && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-primary/40 bg-primary/10 py-1 pl-4 pr-2 text-sm">
          <span className="min-w-0">Showing only <strong>{expenseTitle || 'one expense'}</strong></span>
          <Button asChild variant="ghost" size="sm" className="shrink-0"><Link to="/trips/$tripId/activity" params={{ tripId }}><X /> Show all</Link></Button>
        </div>
      )}

      <div className="space-y-3">
        <div className="relative">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" enterKeyHint="search" aria-label="Search activity" placeholder="Search by expense, person or amount" value={searchQuery} onChange={event => setSearchQuery(event.target.value)} className="bg-card pl-10" />
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by change">
          {(['ALL', 'ADDED', 'CHANGED', 'DELETED'] as const).map(kind => (
            <button key={kind} type="button" aria-pressed={kindFilter === kind} className="chip" onClick={() => setKindFilter(kind)}>{kind === 'ALL' ? 'All' : KINDS[kind].label}</button>
          ))}
        </div>
        <div className="flex gap-2">
          {!expenseId && <Select aria-label="Filter activity type" className="bg-card" value={typeFilter} onChange={event => setTypeFilter(event.target.value)}>
            <option value="ALL">All types</option>
            {types.map(type => <option key={type} value={type}>{activityTypeLabel(type)}</option>)}
          </Select>}
          <Select aria-label="Filter activity user" className="bg-card" value={actorFilter} onChange={event => setActorFilter(event.target.value)}>
            <option value="ALL">Everyone</option>
            {actors.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </Select>
        </div>
      </div>

      {!days.length ? (
        <EmptyState icon={History} title={hasFilters ? 'No matching activity' : 'No activity yet'} action={hasFilters && <Button variant="outline" onClick={clearFilters}>Clear filters</Button>}>{!hasFilters && 'Changes will appear here.'}</EmptyState>
      ) : (
        <div className="space-y-4">
          {days.map(([day, dayEntries]) => {
            const date = fromDateOnly(day)
            return (
              <section key={day} aria-label={format(date, 'MMMM d, yyyy')}>
                <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">{isToday(date) ? 'Today' : isYesterday(date) ? 'Yesterday' : format(date, 'EEE, d MMM yyyy')}</h2>
                <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
                  {dayEntries.map(({ log, actor, description }) => {
                    const kind = KINDS[description.kind]
                    return (
                      <li key={log.id} className="flex gap-3 p-4">
                        <div className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-full', kind.box)}><kind.icon className={cn('h-4 w-4', kind.text)} aria-hidden /></div>
                        <div className="flex-1 min-w-0 space-y-2">
                          <div className="flex items-start justify-between gap-3">
                            <p className="text-sm leading-snug break-words min-w-0">
                              <strong title={log.actor_email}>{actor}</strong> <span className={kind.text}>{description.verb}</span> {description.subject && <strong>{description.subject}</strong>}
                            </p>
                            <div className="text-right shrink-0">
                              {description.amount && <p className="text-sm font-bold tabular-nums">{description.amount}</p>}
                              <time dateTime={log.created_at} className="text-xs text-muted-foreground">{format(new Date(log.created_at), 'h:mm a')}</time>
                            </div>
                          </div>

                          {description.changes.length > 0 && (
                            <dl className="grid gap-1.5 text-sm">
                              {description.changes.map(change => (
                                <div key={change.label} className="grid sm:grid-cols-[9rem_1fr] gap-x-3">
                                  <dt className="text-xs sm:text-sm text-muted-foreground break-words">{change.label}</dt>
                                  <dd className="flex flex-wrap items-center gap-x-2 min-w-0 break-words">
                                    <span className="text-muted-foreground line-through break-all"><span className="sr-only">from </span>{change.from}</span>
                                    <ArrowRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" aria-hidden />
                                    <span className="font-semibold break-all"><span className="sr-only">to </span>{change.to}</span>
                                  </dd>
                                </div>
                              ))}
                            </dl>
                          )}
                          {description.details.length > 0 && (
                            <dl className="grid gap-1 text-sm">
                              {description.details.map(detail => (
                                <div key={detail.label} className="grid sm:grid-cols-[9rem_1fr] gap-x-3">
                                  <dt className="text-xs sm:text-sm text-muted-foreground">{detail.label}</dt>
                                  <dd className="break-words min-w-0">{detail.value}</dd>
                                </div>
                              ))}
                            </dl>
                          )}
                          {description.note && <p className="text-xs text-muted-foreground">{description.note}</p>}
                          {log.entity_type === 'EXPENSE' && !expenseId && (
                            <Link to="/trips/$tripId/activity" params={{ tripId }} search={{ expense: log.entity_id }} aria-label={`History of ${description.subject || 'this expense'}`}
                              className="-my-2 inline-flex min-h-9 items-center text-xs font-semibold text-primary hover:underline">Only this expense</Link>
                          )}
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </section>
            )
          })}
        </div>
      )}

      {hasNextPage && <div className="text-center">
        {hasFilters && <p className="text-xs text-muted-foreground mb-2">Filters cover the entries loaded so far.</p>}
        <Button variant="outline" disabled={isFetchingNextPage} onClick={() => { void fetchNextPage() }}>{isFetchingNextPage ? 'Loading...' : 'Load older activity'}</Button>
      </div>}
    </div>
  )
}
