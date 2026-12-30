import { useId, useState } from 'react'
import { Search, SlidersHorizontal, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { filterChips, NO_CATEGORY, NO_FILTERS, SORTS, WALLET, type ExpenseFilters as Filters, type ExpenseSort } from '@/lib/expense-list'
import type { TripDetails } from '@/types/trip'

const STATUSES = [{ id: 'ALL', label: 'All' }, { id: 'PAID', label: 'Paid' }, { id: 'ESTIMATED', label: 'Estimated' }] as const

function Choice({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string) => void; children: React.ReactNode }) {
  const id = useId()
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select id={id} value={value} onChange={event => onChange(event.target.value)}>{children}</Select>
    </div>
  )
}

interface ExpenseFiltersProps {
  trip: TripDetails
  filters: Filters
  sort: ExpenseSort
  /** How many expenses the filters show now. */
  count: number
  /** Paid and estimated only need telling apart when the event has both. */
  showStatus: boolean
  onFilters: (filters: Filters) => void
  onSort: (sort: ExpenseSort) => void
}

/** Search, paid or estimated, one pop-up with every other filter, and a chip for each filter in use. Choices work at once, without a Save button. */
export function ExpenseFilters({ trip, filters, sort, count, showStatus, onFilters, onSort }: ExpenseFiltersProps) {
  const [open, setOpen] = useState(false)
  const set = (values: Partial<Filters>) => onFilters({ ...filters, ...values })
  // The status has its own buttons on the page.
  const chips = filterChips(filters, trip).filter(({ key }) => key !== 'status')
  const people = [...trip.trip_members].sort((a, b) => a.name.localeCompare(b.name))

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" enterKeyHint="search" aria-label="Search expenses" placeholder="Search" value={filters.search} onChange={event => set({ search: event.target.value })} className="bg-card pl-10" />
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button variant="outline" aria-label={chips.length ? `Filters, ${chips.length} in use` : 'Filters'}>
              <SlidersHorizontal /> Filters
              {chips.length > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-xs font-bold text-primary-foreground">{chips.length}</span>}
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Filter and sort</DialogTitle>
              <DialogDescription>The list changes as you choose.</DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <Choice label="Category" value={filters.category} onChange={category => set({ category })}>
                <option value="">All categories</option>
                {trip.expense_categories.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                <option value={NO_CATEGORY}>No category</option>
              </Choice>
              <Choice label="Paid by" value={filters.paidBy} onChange={paidBy => set({ paidBy })}>
                <option value="">Anyone</option>
                <option value={WALLET}>Shared wallet</option>
                {people.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </Choice>
              <Choice label="Person included" value={filters.includes} onChange={includes => set({ includes })}>
                <option value="">Anyone</option>
                {people.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </Choice>
              <div className="grid gap-3 min-[360px]:grid-cols-2">
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="filter-from">From</Label>
                  <Input id="filter-from" type="date" value={filters.from} max={filters.to || undefined} onChange={event => set({ from: event.target.value })} />
                </div>
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="filter-to">Until</Label>
                  <Input id="filter-to" type="date" value={filters.to} min={filters.from || undefined} onChange={event => set({ to: event.target.value })} />
                </div>
              </div>
              <Choice label="Sort by" value={sort} onChange={value => onSort(value as ExpenseSort)}>
                {SORTS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
              </Choice>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={!chips.length} onClick={() => onFilters({ ...NO_FILTERS, search: filters.search, status: filters.status })}>Remove filters</Button>
              <Button type="button" onClick={() => setOpen(false)}>Show {count} {count === 1 ? 'expense' : 'expenses'}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {(showStatus || chips.length > 0) && <div className="flex flex-wrap gap-2">
        {showStatus && <div role="group" aria-label="Status" className="flex flex-wrap gap-2">
          {STATUSES.map(({ id, label }) => <button key={id} type="button" aria-pressed={filters.status === id} onClick={() => set({ status: id })} className="chip">{label}</button>)}
        </div>}
        {chips.length > 0 && <ul aria-label="Filters in use" className="contents">
          {chips.map(({ key, label }) => (
            <li key={key} className="min-w-0 max-w-full">
              <button type="button" aria-label={`Remove filter: ${label}`} onClick={() => set({ [key]: NO_FILTERS[key] })} className="chip max-w-full border-primary/50 bg-primary/10">
                <span className="truncate">{label}</span> <X aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
              </button>
            </li>
          ))}
        </ul>}
      </div>}
    </div>
  )
}
