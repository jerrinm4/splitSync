import { LoadError } from '@/components/layout/LoadError'
import { fromDateOnly } from '@/lib/dates'
import { CollectionCard } from '@/components/events/CollectionCard'
import { WalletSplit } from '@/components/funds/WalletSplit'
import { walletSplit } from '@/lib/cash'
import { useState, useMemo } from 'react'
import { useParams, Link, useNavigate } from '@tanstack/react-router'
import { useTrip, useDeleteTrip } from '@/features/trips/hooks/useTrip'
import { useTripAccess } from '@/features/trips/hooks/useTripAccess'
import { ManageCategoriesModal } from '@/components/expenses/ManageCategoriesModal'
import { Button } from '@/components/ui/button'
import { formatMoney, applyRounding } from '@/lib/money'
import type { RoundingMode } from '@/lib/money'
import { useToast } from '@/hooks/use-toast'
import { EditEventDialog } from '@/components/events/EditEventDialog'
import { EventKindIcon } from '@/components/events/EventKindPicker'
import { ShareDialog } from '@/components/events/ShareDialog'
import { eventKind } from '@/lib/event-kinds'
import { PayLinkDialog } from '@/components/upi/PayLinkDialog'
import { useOnline } from '@/hooks/use-online'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ConfirmModal } from '@/components/ui/confirm-modal'
import { Receipt, Users, Link as LinkIcon, IndianRupee, TrendingDown, ArrowRight, Plus, Wallet, ArrowUpRight, Edit, Trash, MoreVertical, CheckCircle2, Clock, Tag } from 'lucide-react'


export default function TripDashboardPage() {
  const { tripId } = useParams({ strict: false }) as { tripId: string }
  const { data: trip, isLoading, error, refetch } = useTrip(tripId)
  const access = useTripAccess(trip)
  const online = useOnline()
  const { toast } = useToast()

  const navigate = useNavigate()
  const deleteTrip = useDeleteTrip()

  const [isEditModalOpen, setIsEditModalOpen] = useState(false)
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false)

  const allExpenses = useMemo(() => trip?.expenses || [], [trip])
  const categories = useMemo(() => trip?.expense_categories || [], [trip])
  const categoryBreakdown = useMemo(() => {
    const map: Record<string, { name: string; color: string; total: number; count: number; paidTotal: number; unpaidTotal: number; estimated_amount_paise: number }> = {}
    categories.forEach((cat: any) => {
      map[cat.id] = { name: cat.name, color: cat.color, total: 0, count: 0, paidTotal: 0, unpaidTotal: 0, estimated_amount_paise: cat.estimated_amount_paise || 0 }
    })
    let uncategorized = { total: 0, count: 0, paidTotal: 0, unpaidTotal: 0 }
    allExpenses.forEach(exp => {
      const isPaid = exp.is_paid !== false
      const category = exp.category_id ? map[exp.category_id] : undefined
      if (category) {
        category.total += exp.amount_paise
        category.count += 1
        if (isPaid) category.paidTotal += exp.amount_paise
        else category.unpaidTotal += exp.amount_paise
      } else {
        uncategorized.total += exp.amount_paise
        uncategorized.count += 1
        if (isPaid) uncategorized.paidTotal += exp.amount_paise
        else uncategorized.unpaidTotal += exp.amount_paise
      }
    })
    return { categories: map, uncategorized }
  }, [allExpenses, categories])

  if (deleteTrip.isPending || deleteTrip.isSuccess) {
    return <div className="flex h-full items-center justify-center"><div className="animate-pulse text-muted-foreground font-medium">Deleting event...</div></div>
  }
  if (isLoading) return <div className="flex h-full items-center justify-center"><div className="animate-pulse text-primary font-medium">Loading dashboard...</div></div>
  if (error || !trip) return <LoadError retry={refetch} />

  const { total: walletBalance, withPeople, toPayBack } = walletSplit(trip);

  const paidExpenses = allExpenses.filter(e => e.is_paid !== false)
  const totalPaid = paidExpenses.reduce((acc, exp) => acc + exp.amount_paise, 0)
  const isOverdrawn = walletBalance < 0;

  const roundingMode = (trip.rounding_mode || 'PAISE') as RoundingMode
  const showEstimatedPerHead = trip.show_estimated_per_head !== false

  let finalEstimatedTripCost = 0;
  const expensesByCat: Record<string, number> = {};
  let uncategorizedExpenses = 0;
  allExpenses.forEach(exp => {
    if (exp.category_id) expensesByCat[exp.category_id] = (expensesByCat[exp.category_id] || 0) + exp.amount_paise;
    else uncategorizedExpenses += exp.amount_paise;
  });

  (trip.expense_categories || []).forEach((cat: any) => {
    const spentAndPlanned = expensesByCat[cat.id] || 0;
    const catEstimate = cat.estimated_amount_paise || 0;
    finalEstimatedTripCost += Math.max(spentAndPlanned, catEstimate);
  });

  Object.keys(expensesByCat).forEach(catId => {
    if (!(trip.expense_categories || []).find((c: any) => c.id === catId)) uncategorizedExpenses += expensesByCat[catId] || 0;
  });
  finalEstimatedTripCost += uncategorizedExpenses;

  const handleDeleteTrip = async () => {
    try {
      await deleteTrip.mutateAsync(trip.id)
      localStorage.removeItem('lastSelectedTrip')
      toast({ title: 'Event deleted' })
      navigate({ to: '/trips', search: { all: true } })
    } catch (error) {
      toast({ title: 'The event was not deleted', description: error instanceof Error ? error.message : undefined, variant: 'destructive' })
    }
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6 animate-in-up pb-24 md:pb-8 md:px-8">
      <div className="flex flex-col md:flex-row md:items-center justify-between px-2 gap-3">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-foreground flex items-start gap-2"><EventKindIcon kind={trip.kind} className="mt-1 h-6 w-6 shrink-0 text-primary" /><span className="min-w-0 break-words">{trip.name}</span></h1>
          <p className="text-sm font-medium text-muted-foreground mt-0.5">{trip.note || `${eventKind(trip.kind).label} expenses`}</p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 self-end md:self-auto">
          <ShareDialog trip={trip}>
            <Button variant="outline" size="sm" className="rounded-full shadow-sm border-primary/20 hover:bg-primary/5 hover:text-primary transition-colors"><LinkIcon className="w-4 h-4 mr-1.5" /> Share</Button>
          </ShareDialog>
          <PayLinkDialog trip={trip}>
            <Button variant="outline" size="sm" className="rounded-full shadow-sm border-primary/20 hover:bg-primary/5 hover:text-primary transition-colors"><IndianRupee className="w-4 h-4 mr-1.5" /> UPI</Button>
          </PayLinkDialog>

          {(access.can('settings') || access.isOwner) && <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon" aria-label="Event actions" className="h-9 w-9 rounded-full">
                <MoreVertical className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              {access.can('settings') && <DropdownMenuItem onClick={() => setIsEditModalOpen(true)}>
                <Edit className="mr-2 h-4 w-4" />
                <span>Edit event</span>
              </DropdownMenuItem>}
              {access.isOwner && <><DropdownMenuSeparator />
              <DropdownMenuItem disabled={!online} onClick={() => setIsDeleteModalOpen(true)} className="text-destructive focus:text-destructive focus:bg-destructive/10">
                <Trash className="mr-2 h-4 w-4" />
                <span>Delete event{!online && ' (needs internet)'}</span>
              </DropdownMenuItem></>}
            </DropdownMenuContent>
          </DropdownMenu>}
        </div>
      </div>

      <ConfirmModal
        isOpen={isDeleteModalOpen}
        onClose={() => setIsDeleteModalOpen(false)}
        onConfirm={handleDeleteTrip}
        title="Delete event"
        description={`Are you sure you want to delete "${trip.name}"? This action cannot be undone and will delete all expenses, members, and transactions in it.`}
        requiredText="DELETE"
      />

      <EditEventDialog trip={trip} open={isEditModalOpen} onOpenChange={setIsEditModalOpen} />

      <div className="relative overflow-hidden rounded-3xl p-6 text-card-foreground shadow-xl bg-card border border-border">
        <div className="absolute top-0 right-0 p-32 bg-primary/10 rounded-full blur-3xl -mr-16 -mt-16 pointer-events-none"></div>
        <div className="absolute bottom-0 left-0 p-24 bg-primary/5 rounded-full blur-2xl -ml-12 -mb-12 pointer-events-none"></div>

        <div className="relative z-10 flex flex-col gap-6">
          <div className="space-y-1">
            <p className="text-muted-foreground text-xs font-semibold uppercase tracking-widest flex items-center">
              <Wallet className="w-4 h-4 mr-2" /> Total Balance
            </p>
            <h2 className="text-4xl md:text-5xl font-black tracking-tight">
              {formatMoney(walletBalance)}
            </h2>
            {(withPeople > 0 || toPayBack > 0) && <Link to="/trips/$tripId/funds" params={{ tripId: trip.id }} className="block w-fit rounded underline-offset-4 hover:underline"><WalletSplit trip={trip} className="pt-1" /></Link>}
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 bg-muted/50 p-4 rounded-2xl border border-border/50 backdrop-blur-sm">
            <div>
              <p className="text-muted-foreground text-[10px] font-bold uppercase tracking-wider mb-1 flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3 text-green-800 dark:text-green-300" /> Paid
              </p>
              <p className="text-lg font-bold flex items-center text-foreground">
                <TrendingDown className="w-4 h-4 mr-1.5 text-red-700 dark:text-red-300" />
                {formatMoney(totalPaid)}
              </p>
            </div>
            {finalEstimatedTripCost > 0 && (
              <div>
                <p className="text-muted-foreground text-[10px] font-bold uppercase tracking-wider mb-1 flex items-center gap-1">
                  <Clock className="w-3 h-3 text-amber-800 dark:text-amber-300" /> Expected Total
                </p>
                <p className="text-lg font-bold text-amber-800 dark:text-amber-300">
                  {formatMoney(finalEstimatedTripCost)}
                </p>
              </div>
            )}
            <div>
              <p className="text-muted-foreground text-[10px] font-bold uppercase tracking-wider mb-1">Per Head (Current)</p>
              <p className="text-lg font-bold text-foreground">
                {(trip.trip_members?.length || 0) > 0 ? formatMoney(applyRounding(Math.round(totalPaid / (trip.trip_members?.length || 1)), roundingMode, 'COLLECT')) : '—'}
              </p>
              {showEstimatedPerHead && finalEstimatedTripCost > 0 && (trip.trip_members?.length || 0) > 0 && (
                <p className="text-[10px] text-primary font-medium mt-1">
                  Est: {formatMoney(applyRounding(Math.round(finalEstimatedTripCost / (trip.trip_members?.length || 1)), roundingMode, 'COLLECT'))}
                </p>
              )}
            </div>
            <div>
              <p className="text-muted-foreground text-[10px] font-bold uppercase tracking-wider mb-1">Status</p>
              <div className="flex items-center h-7">
                {isOverdrawn ? (
                  <span className="text-xs font-bold text-red-700 dark:text-red-300 bg-red-400/10 px-2.5 py-0.5 rounded-md border border-red-400/20">Overdrawn</span>
                ) : (
                  <span className="text-xs font-bold text-green-800 dark:text-green-300 bg-green-400/10 px-2.5 py-0.5 rounded-md border border-green-400/20">Healthy</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between mt-2 bg-background/40 p-3 rounded-2xl border border-border/50 backdrop-blur-sm">
            <div className="flex items-center gap-3">
              <div className="bg-primary/20 text-primary p-2 rounded-xl">
                <Users className="w-5 h-5" />
              </div>
              <div className="flex flex-col">
                <span className="text-sm font-bold text-foreground">Total Members</span>
                <span className="text-xs text-muted-foreground font-medium">{trip.trip_members?.length || 0} active</span>
              </div>
            </div>
            <Link to="/trips/$tripId/members" params={{ tripId: trip.id }} aria-label="View members" className="flex -space-x-3 overflow-hidden hover:scale-105 transition-transform mr-1">
              {trip.trip_members?.slice(0, 5).map(m => (
                <div key={m.id} className="inline-block h-9 w-9 rounded-full bg-muted ring-4 ring-background flex items-center justify-center text-xs font-bold text-muted-foreground shadow-sm">
                  {m.name.substring(0, 2).toUpperCase()}
                </div>
              ))}
              {(trip.trip_members?.length || 0) > 5 && (
                <div className="inline-block h-9 w-9 rounded-full bg-primary/20 text-primary ring-4 ring-background flex items-center justify-center text-xs font-bold shadow-sm">
                  +{(trip.trip_members?.length || 0) - 5}
                </div>
              )}
            </Link>
          </div>
        </div>
      </div>

      <div className={`grid gap-3 md:gap-4 px-1 ${access.can('expenses.add') ? 'grid-cols-4' : 'grid-cols-3'}`}>
        {access.can('expenses.add') && <Link to="/trips/$tripId/expenses/new" params={{ tripId: trip.id }} className="flex flex-col items-center gap-2 group">
          <div className="w-14 h-14 md:w-16 md:h-16 rounded-2xl bg-primary/10 text-primary flex items-center justify-center group-hover:bg-primary group-hover:text-primary-foreground group-hover:shadow-lg group-hover:shadow-primary/30 transition-all duration-300">
            <Plus className="w-6 h-6 md:w-7 md:h-7" />
          </div>
          <span className="text-xs font-semibold text-muted-foreground group-hover:text-foreground transition-colors">Add</span>
        </Link>}
        <Link to="/trips/$tripId/expenses" params={{ tripId: trip.id }} className="flex flex-col items-center gap-2 group">
          <div className="w-14 h-14 md:w-16 md:h-16 rounded-2xl bg-muted/50 text-foreground/70 flex items-center justify-center group-hover:bg-accent group-hover:text-accent-foreground group-hover:shadow-lg transition-all duration-300">
            <Receipt className="w-6 h-6 md:w-7 md:h-7" />
          </div>
          <span className="text-xs font-semibold text-muted-foreground group-hover:text-foreground transition-colors">Expenses</span>
        </Link>
        <Link to="/trips/$tripId/funds" params={{ tripId: trip.id }} className="flex flex-col items-center gap-2 group">
          <div className="w-14 h-14 md:w-16 md:h-16 rounded-2xl bg-muted/50 text-foreground/70 flex items-center justify-center group-hover:bg-green-500/20 group-hover:text-green-600 group-hover:shadow-lg transition-all duration-300">
            <ArrowUpRight className="w-6 h-6 md:w-7 md:h-7" />
          </div>
          <span className="text-xs font-semibold text-muted-foreground group-hover:text-foreground transition-colors">Funds</span>
        </Link>
        <Link to="/trips/$tripId/members" params={{ tripId: trip.id }} className="flex flex-col items-center gap-2 group">
          <div className="w-14 h-14 md:w-16 md:h-16 rounded-2xl bg-muted/50 text-foreground/70 flex items-center justify-center group-hover:bg-indigo-500/20 group-hover:text-indigo-600 group-hover:shadow-lg transition-all duration-300">
            <Users className="w-6 h-6 md:w-7 md:h-7" />
          </div>
          <span className="text-xs font-semibold text-muted-foreground group-hover:text-foreground transition-colors">Members</span>
        </Link>
      </div>

      <CollectionCard trip={trip} />

      {(categories.length > 0 || allExpenses.length > 0) && (
        <div className="pt-2">
          <div className="flex items-center justify-between mb-4 px-2">
            <h3 className="text-lg font-bold tracking-tight flex items-center gap-2">
              <Tag className="w-5 h-5 text-primary" /> Categories
            </h3>
            <ManageCategoriesModal tripId={trip.id} />
          </div>

          <div className="bg-background/40 backdrop-blur-xl border border-border/50 rounded-3xl overflow-hidden shadow-sm">
            {categories.length > 0 && (
              <div className="divide-y divide-border/30">
                {categories.map((cat: any) => {
                  const data = categoryBreakdown.categories[cat.id]
                  if (!data || (data.total === 0 && data.estimated_amount_paise === 0)) return null;
                  return (
                    <div key={cat.id} className="flex items-center justify-between p-4 group">
                      <div className="flex items-center gap-3">
                        <div className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: cat.color }} />
                        <div>
                          <p className="font-semibold text-sm text-foreground">{cat.name}</p>
                          <p className="text-[10px] text-muted-foreground font-medium">{data.count} expense{data.count !== 1 ? 's' : ''}</p>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1 text-right">
                        <span className="text-xs text-muted-foreground"><span className="text-[10px] uppercase mr-1 ">Billed:</span>{formatMoney(data.paidTotal)}</span>
                        {Math.max(data.paidTotal + data.unpaidTotal, data.estimated_amount_paise) > 0 && (
                          <span className="text-xs font-bold text-primary"><span className="text-[10px] uppercase mr-1 ">Est:</span>{formatMoney(Math.max(data.paidTotal + data.unpaidTotal, data.estimated_amount_paise))}</span>
                        )}
                      </div>
                    </div>
                  )
                })}
                {categoryBreakdown.uncategorized.count > 0 && (
                  <div className="flex items-center justify-between p-4">
                    <div className="flex items-center gap-3">
                      <div className="w-3 h-3 rounded-full shrink-0 bg-muted-foreground/30" />
                      <div>
                        <p className="font-semibold text-sm text-muted-foreground">Uncategorized</p>
                        <p className="text-[10px] text-muted-foreground font-medium">{categoryBreakdown.uncategorized.count} expense{categoryBreakdown.uncategorized.count !== 1 ? 's' : ''}</p>
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1 text-right">
                      <span className="text-xs text-muted-foreground"><span className="text-[10px] uppercase mr-1 ">Billed:</span>{formatMoney(categoryBreakdown.uncategorized.paidTotal)}</span>
                      {categoryBreakdown.uncategorized.paidTotal + categoryBreakdown.uncategorized.unpaidTotal > 0 && (
                        <span className="text-xs font-bold text-primary"><span className="text-[10px] uppercase mr-1 ">Est:</span>{formatMoney(categoryBreakdown.uncategorized.paidTotal + categoryBreakdown.uncategorized.unpaidTotal)}</span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

          </div>
        </div>
      )}

      <div className="pt-6">
        <div className="flex items-center justify-between mb-4 px-2">
          <h3 className="text-lg font-bold tracking-tight">Recent Activity</h3>
          <Link to="/trips/$tripId/expenses" params={{ tripId: trip.id }} className="text-sm font-semibold text-primary hover:underline flex items-center">
            See all <ArrowRight className="w-4 h-4 ml-1" />
          </Link>
        </div>

        <div className="bg-background/40 backdrop-blur-xl border border-border/50 rounded-3xl overflow-hidden shadow-sm">
          {trip.expenses?.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
              <div className="w-16 h-16 bg-muted rounded-full flex items-center justify-center mb-4">
                <Receipt className="w-8 h-8 text-muted-foreground/50" />
              </div>
              <p className="font-semibold text-foreground">No expenses yet</p>
              <p className="text-sm text-muted-foreground mt-1 max-w-[200px]">{access.can('expenses.add') ? 'Add your first expense to get started.' : 'Expenses will appear here.'}</p>
              {access.can('expenses.add') && <Button asChild className="mt-6 rounded-full" variant="outline">
                <Link to="/trips/$tripId/expenses/new" params={{ tripId: trip.id }}>Add Expense</Link>
              </Button>}
            </div>
          ) : (
            <div className="divide-y divide-border/30">
              {[...trip.expenses].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0, 5).map(exp => {
                const category = exp.category_id ? categories.find((c: any) => c.id === exp.category_id) : null
                return (
                  <Link
                    key={exp.id}
                    to="/trips/$tripId/expenses/$expenseId/edit" params={{ tripId: trip.id, expenseId: exp.id }}
                    className="flex items-center justify-between p-4 hover:bg-muted/30 transition-colors group"
                  >
                    <div className="flex items-center gap-4">
                      <div className={`w-12 h-12 rounded-2xl flex items-center justify-center group-hover:scale-110 transition-transform ${exp.is_paid === false ? 'bg-amber-500/10 text-amber-800 dark:text-amber-300' : 'bg-primary/10 text-primary'}`}>
                        {exp.is_paid === false ? <Clock className="w-5 h-5" /> : <Receipt className="w-5 h-5" />}
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="font-bold text-foreground">{exp.title}</p>
                          {exp.is_paid === false && (
                            <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300 dark:text-amber-400">Est.</span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 mt-0.5">
                          <p className="text-xs font-medium text-muted-foreground">{fromDateOnly(exp.expense_date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</p>
                          {category && (
                            <span className="flex items-center gap-1 text-[10px] font-semibold text-muted-foreground">
                              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: category.color }} />
                              {category.name}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="font-black text-foreground">
                        {formatMoney(exp.amount_paise)}
                      </p>
                      <p className="text-xs font-medium text-muted-foreground mt-0.5 flex items-center justify-end">
                        {exp.payment_source === 'TRIP_WALLET' ? 'Wallet' : 'Member'}
                      </p>
                    </div>
                  </Link>
                )
              })}
            </div>
          )}
        </div>
      </div>

    </div>
  )
}
