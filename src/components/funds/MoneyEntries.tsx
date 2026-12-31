import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { format } from 'date-fns'
import { ArrowDownLeft, ChevronRight, HandCoins, Minus, Plus, ShoppingBag } from 'lucide-react'
import { PendingBadge } from '@/components/layout/SyncStatus'
import { Button } from '@/components/ui/button'
import { NO_FILTERS, saveFilters, savePlace } from '@/lib/expense-list'
import type { MoneyEntry, MoneyKind } from '@/lib/member-money'
import { formatMoney } from '@/lib/money'

const LOOK: Record<MoneyKind, { icon: typeof Plus; label: string }> = {
  ADD: { icon: Plus, label: 'Added to the wallet' }, REMOVE: { icon: Minus, label: 'Taken out of the wallet' },
  GIVE: { icon: HandCoins, label: 'Given from the wallet' }, RETURN: { icon: ArrowDownLeft, label: 'Taken back to the wallet' }, BUY: { icon: ShoppingBag, label: 'Paid for an expense' },
}
/** What an entry does to the amount above the list: to what someone put in, or to what they have in hand. */
const SIGN: Record<'PUT_IN' | 'IN_HAND', Record<MoneyKind, '+' | '−'>> = {
  PUT_IN: { ADD: '+', BUY: '+', RETURN: '+', GIVE: '−', REMOVE: '−' },
  IN_HAND: { GIVE: '+', ADD: '−', BUY: '−', RETURN: '−', REMOVE: '−' },
}
const FIRST_SHOWN = 10

/** One person's money by date, newest first. An expense opens in the list of expenses. */
export function MoneyEntries({ label, tripId, currency, entries, about }: { label: string; tripId: string; currency: string; entries: MoneyEntry[]; about: keyof typeof SIGN }) {
  const [showAll, setShowAll] = useState(false)
  const newest = [...entries].reverse()
  return (
    <div className="space-y-2">
      <ul aria-label={label} className="divide-y divide-border">
        {(showAll ? newest : newest.slice(0, FIRST_SHOWN)).map(entry => {
          const { icon: Icon, label: what } = LOOK[entry.kind]
          const content = <>
            <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1">
              <span className="block break-words font-medium">{entry.kind === 'BUY' ? entry.text : what}</span>
              <span className="block break-words text-xs text-muted-foreground">{[format(entry.day, 'd MMM yyyy'), entry.kind === 'BUY' ? what : entry.text].filter(Boolean).join(' · ')}</span>
              <PendingBadge show={entry.pending} />
            </span>
            <span className="shrink-0 font-semibold tabular-nums">{SIGN[about][entry.kind]}{formatMoney(entry.amount, currency)}</span>
          </>
          return (
            <li key={entry.id} className="text-sm">
              {entry.expenseId
                ? <Link to="/trips/$tripId/expenses" params={{ tripId }} onClick={() => { saveFilters(tripId, NO_FILTERS); savePlace(tripId, entry.expenseId!) }}
                    className="flex items-center gap-3 rounded-xl py-2 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{content}<ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" /></Link>
                : <div className="flex items-center gap-3 py-2">{content}</div>}
            </li>
          )
        })}
      </ul>
      {!showAll && newest.length > FIRST_SHOWN && <Button type="button" variant="outline" className="w-full" onClick={() => setShowAll(true)}>Show all {newest.length}</Button>}
    </div>
  )
}
