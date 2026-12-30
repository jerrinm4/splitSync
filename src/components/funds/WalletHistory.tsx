import { useState } from 'react'
import { format } from 'date-fns'
import { ArrowDownLeft, ArrowUpRight, HandCoins } from 'lucide-react'
import { PendingBadge } from '@/components/layout/SyncStatus'
import { Button } from '@/components/ui/button'
import { ListRow } from '@/components/ui/list-row'
import { Money } from '@/components/ui/money'
import { toDateOnly } from '@/lib/dates'
import { dayLabel } from '@/lib/expense-list'
import { cn } from '@/lib/utils'

export interface WalletEntry { id: string; title: string; /** MOVED: given to a buyer, or taken back. It stays in the total, so it has no plus or minus. */ type: 'ADD' | 'REMOVE' | 'MOVED'; amount_paise: number; note: string | null; occurred_at: string; pending?: boolean }

const LOOK = {
  ADD: { icon: ArrowDownLeft, sign: '+', tone: 'positive', circle: 'bg-positive/15 text-positive' },
  REMOVE: { icon: ArrowUpRight, sign: '−', tone: 'negative', circle: 'bg-negative/15 text-negative' },
  MOVED: { icon: HandCoins, sign: undefined, tone: 'plain', circle: 'bg-muted text-foreground' },
} as const
const FIRST_SHOWN = 30

/** What went in and out of the wallet, newest day first. */
export function WalletHistory({ entries, currency }: { entries: WalletEntry[]; currency: string }) {
  const [showAll, setShowAll] = useState(false)
  const sorted = [...entries].sort((a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime())
  const days = new Map<string, WalletEntry[]>()
  for (const entry of showAll ? sorted : sorted.slice(0, FIRST_SHOWN)) {
    const day = toDateOnly(new Date(entry.occurred_at))
    days.set(day, [...(days.get(day) || []), entry])
  }
  return (
    <section aria-label="Wallet transactions" className="space-y-3">
      {[...days].map(([day, list]) => (
        <div key={day}>
          <h3 className="text-xs font-semibold text-muted-foreground">{dayLabel(day)}</h3>
          <ul className="divide-y divide-border">
            {list.map(({ id, title, type, amount_paise, note, occurred_at, pending }) => {
              const { icon: Icon, sign, tone, circle } = LOOK[type]
              return (
                <li key={id}>
                  <ListRow
                    leading={<span aria-hidden="true" className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-full', circle)}><Icon className="h-5 w-5" /></span>}
                    title={title}
                    detail={<>{[format(new Date(occurred_at), 'h:mm a'), note].filter(Boolean).join(' · ')} <PendingBadge show={pending} /></>}
                    trailing={<Money paise={amount_paise} currency={currency} tone={tone} sign={sign} />}
                  />
                </li>
              )
            })}
          </ul>
        </div>
      ))}
      {!showAll && sorted.length > FIRST_SHOWN && <Button type="button" variant="outline" className="w-full" onClick={() => setShowAll(true)}>Show all {sorted.length}</Button>}
    </section>
  )
}
