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
import { History, Search, ChevronDown, Plus, Pencil, Trash2, ArrowRight, X } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

const KINDS: Record<ActivityKind, { label: string; icon: typeof Plus; text: string; box: string }> = {
  ADDED: { label: 'Added', icon: Plus, text: 'text-green-800 dark:text-green-300', box: 'bg-green-500/15' },
  CHANGED: { label: 'Changed', icon: Pencil, text: 'text-blue-800 dark:text-blue-300', box: 'bg-blue-500/15' },
  DELETED: { label: 'Deleted', icon: Trash2, text: 'text-red-700 dark:text-red-300', box: 'bg-red-500/15' },
}
const selectClass = 'w-full h-10 pl-3 pr-8 rounded-md border border-border/50 bg-background text-sm text-foreground appearance-none focus:outline-none focus:ring-2 focus:ring-primary/50'

export default function ActivityPage() {
  const { tripId } = useParams({ strict: false }) as { tripId: string }
  const { expense: expenseId } = useSearch({ strict: false }) as { expense?: string }
  const { user } = useAuth()
  const { data: trip } = useTrip(tripId)
  const { data, isPending, error, refetch, hasNextPage, fetchNextPage, isFetchingNextPage, fetchStatus } = useActivity(tripId, expenseId)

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

  if (error && !data) return <LoadError retry={refetch} />
  if (isPending) return fetchStatus === 'paused' ? <LoadError retry={refetch} />
    : <div className="flex justify-center items-center h-40"><div className="animate-pulse text-primary">Loading activity...</div></div>

  const expenseTitle = expenseId && (trip?.expenses.find(expense => expense.id === expenseId)?.title || entries[0]?.description.subject)

  return (
    <div className="max-w-3xl mx-auto space-y-6 animate-in-up pb-20 md:pb-0">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-3xl font-bold tracking-tight flex items-center gap-2">
          <History className="w-8 h-8 text-primary" /> Activity Log
        </h1>
        <Badge variant="secondary" className="text-xs shrink-0">{filtered.length} {filtered.length === 1 ? 'entry' : 'entries'}</Badge>
      </div>

      {expenseId && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-2 text-sm">
          <span className="min-w-0 break-words">Showing only <strong>{expenseTitle || 'one expense'}</strong></span>
          <Button asChild variant="ghost" size="sm" className="shrink-0"><Link to="/trips/$tripId/activity" params={{ tripId }}><X className="w-4 h-4 mr-1" /> Show all</Link></Button>
        </div>
      )}

      <div className="space-y-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input aria-label="Search activity" placeholder="Search by expense, person or amount" value={searchQuery}
            onChange={event => setSearchQuery(event.target.value)} className="pl-9 bg-background/50 border-border/50 h-10" />
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by change">
          {(['ALL', 'ADDED', 'CHANGED', 'DELETED'] as const).map(kind => (
            <Button key={kind} size="sm" variant={kindFilter === kind ? 'default' : 'outline'} aria-pressed={kindFilter === kind} className="rounded-full" onClick={() => setKindFilter(kind)}>
              {kind === 'ALL' ? 'All' : KINDS[kind].label}
            </Button>
          ))}
        </div>
        <div className="flex gap-2">
          {!expenseId && <div className="relative flex-1 min-w-0">
            <select aria-label="Filter activity type" className={selectClass} value={typeFilter} onChange={event => setTypeFilter(event.target.value)}>
              <option value="ALL">All types</option>
              {types.map(type => <option key={type} value={type}>{activityTypeLabel(type)}</option>)}
            </select>
            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          </div>}
          <div className="relative flex-1 min-w-0">
            <select aria-label="Filter activity user" className={selectClass} value={actorFilter} onChange={event => setActorFilter(event.target.value)}>
              <option value="ALL">Everyone</option>
              {actors.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          </div>
        </div>
      </div>

      {!days.length ? (
        <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
          <History className="w-12 h-12 mb-4 opacity-30" />
          <p className="text-lg font-medium">{hasFilters ? 'No matching activity' : 'No activity yet'}</p>
          {hasFilters ? <Button variant="link" onClick={clearFilters}>Clear filters</Button> : <p className="text-sm">Changes to this trip will appear here.</p>}
        </div>
      ) : (
        <div className="space-y-6">
          {days.map(([day, dayEntries]) => {
            const date = fromDateOnly(day)
            return (
              <section key={day} aria-label={format(date, 'MMMM d, yyyy')}>
                <h2 className="text-sm font-bold text-muted-foreground mb-3">{isToday(date) ? 'Today' : isYesterday(date) ? 'Yesterday' : format(date, 'EEE, MMM d, yyyy')}</h2>
                <ul className="divide-y divide-border/50 rounded-2xl border border-border/50 bg-card overflow-hidden">
                  {dayEntries.map(({ log, actor, description }) => {
                    const kind = KINDS[description.kind]
                    return (
                      <li key={log.id} className="flex gap-3 p-4">
                        <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${kind.box}`}><kind.icon className={`w-4 h-4 ${kind.text}`} aria-hidden /></div>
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
                              className="inline-block text-xs font-semibold text-primary hover:underline">Only this expense</Link>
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
