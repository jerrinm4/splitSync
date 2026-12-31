import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { format } from 'date-fns'
import { ArrowDownLeft, ArrowUpRight, ChevronRight, HandCoins, Plus, ShoppingBag } from 'lucide-react'
import { PendingBadge } from '@/components/layout/SyncStatus'
import { Button } from '@/components/ui/button'
import { NO_FILTERS, saveFilters, savePlace } from '@/lib/expense-list'
import { MONEY_LABEL, MONEY_SIGN, type MoneyEntry, type MoneyKind } from '@/lib/member-money'
import { formatMoney } from '@/lib/money'

const ICON: Record<MoneyKind, typeof Plus> = { ADD: Plus, REMOVE: ArrowUpRight, BUY: ShoppingBag, GIVE: HandCoins, RETURN: ArrowDownLeft, SPEND: ShoppingBag }
const FIRST_SHOWN = 10

/** One person's money by date, oldest first. With `left`, each line also says what was left after it. An expense opens in the list of expenses. */
export function MoneyEntries({ label, tripId, currency, entries }: { label: string; tripId: string; currency: string; entries: (MoneyEntry & { left?: number })[] }) {
  const [showAll, setShowAll] = useState(false)
  const shown = showAll ? entries : entries.slice(-FIRST_SHOWN)
  return (
    <div className="space-y-2">
      {shown.length < entries.length && <Button type="button" variant="outline" size="sm" className="w-full" onClick={() => setShowAll(true)}>Show {entries.length - shown.length} earlier</Button>}
      <ul aria-label={label} className="divide-y divide-border">
        {shown.map(entry => {
          const [Icon, what] = [ICON[entry.kind], MONEY_LABEL[entry.kind]]
          // A list of given money does not have to say again which money paid.
          const about = entry.kind === 'SPEND' ? '' : entry.expenseId ? what : entry.text
          const content = <>
            <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1">
              <span className="block break-words font-medium">{entry.expenseId ? entry.text : what}</span>
              <span className="block break-words text-xs text-muted-foreground">{[format(entry.day, 'd MMM yyyy'), about].filter(Boolean).join(' · ')}</span>
              <PendingBadge show={entry.pending} />
            </span>
            <span className="shrink-0 text-right">
              <span className="block font-semibold tabular-nums">{MONEY_SIGN[entry.kind]}{formatMoney(entry.amount, currency)}</span>
              {entry.left !== undefined && <span className="block text-xs tabular-nums text-muted-foreground">Left {entry.left < 0 && '−'}{formatMoney(Math.abs(entry.left), currency)}</span>}
            </span>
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
    </div>
  )
}
