import type { CSSProperties } from 'react'
import { Link } from '@tanstack/react-router'
import { Segmented } from '@/components/ui/segmented'
import { useMoneyView } from '@/features/trips/hooks/useMoneyBoard'
import type { BoardFilter, MoneyBoard as Board } from '@/lib/expected'
import { formatMoney } from '@/lib/money'
import { cn } from '@/lib/utils'
import type { TripDetails } from '@/types/trip'

const TILES: { id: BoardFilter | 'WALLET'; label: string; color: string; chosen?: string }[] = [
  { id: 'COLLECT', label: 'To collect', color: 'text-negative', chosen: 'aria-pressed:border-negative aria-pressed:bg-negative/15' },
  { id: 'GIVE', label: 'To give back', color: 'text-positive', chosen: 'aria-pressed:border-positive aria-pressed:bg-positive/15' },
  { id: 'WALLET', label: 'In the wallet', color: '' },
  { id: 'HOLDING', label: 'With people', color: '', chosen: 'aria-pressed:border-primary aria-pressed:bg-primary/15' },
]
const TILE = 'balance-tile block min-w-0 rounded-2xl border border-border bg-card px-3 py-2.5 text-left transition active:scale-[0.98] hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

interface MoneyBoardProps {
  trip: TripDetails
  board: Board
  /** On the page with the people, a tile keeps only the people it is about. Everywhere else it opens the page about it. */
  filter?: { value: BoardFilter | undefined; onChange: (value: BoardFilter | undefined) => void }
  /** Where the card with the spend limit is, that says what is left in full. */
  hideLeft?: boolean
}

/** Who still has to pay, what really has to be given back, and where the money is now. */
export function MoneyBoard({ trip, board, filter, hideLeft }: MoneyBoardProps) {
  const { view, choose, canChoose } = useMoneyView(trip)
  const count = (people: number) => people === 0 ? 'nobody' : people === 1 ? '1 person' : `${people} people`
  const values = {
    COLLECT: { amount: board.toCollect.amount, detail: count(board.toCollect.people) }, GIVE: { amount: board.toGive.amount, detail: count(board.toGive.people) },
    WALLET: { amount: board.inWallet, detail: board.inWallet < 0 ? 'overdrawn' : 'now' }, HOLDING: { amount: board.withPeople.amount, detail: board.withPeople.people ? 'not spent yet' : 'nobody' },
  }
  return (
    <section aria-label="Number board" className="space-y-2">
      {canChoose && <div className="space-y-1.5">
        <Segmented label="What each person should pay" value={view} onChange={choose} options={[{ value: 'PER_HEAD', label: 'Per head' }, { value: 'ACTUAL', label: 'Actual cost' }]} />
        <p className="px-1 text-xs text-muted-foreground">{view === 'PER_HEAD' ? 'Everyone pays the amount per head, or their share when that is more.' : 'Everyone pays only their share of what was spent. Use this at the end.'}</p>
      </div>}
      <div role={filter && 'group'} aria-label={filter && 'Filter members'} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {TILES.map(({ id, label, color, chosen }) => {
          const { amount, detail } = values[id]
          const large = formatMoney(amount, trip.currency)
          const content = <>
            <span className="block truncate text-xs font-semibold text-muted-foreground">{label}</span>{' '}
            <span style={{ '--letters': large.length } as CSSProperties} className={cn('tile-amount my-0.5 block font-extrabold tabular-nums', id === 'WALLET' && amount < 0 ? 'text-negative' : color)}>{large}</span>{' '}
            <span className="block truncate text-xs text-muted-foreground">{detail}</span>
          </>
          if (id === 'WALLET' || !filter) return <Link key={id} to={id === 'WALLET' || id === 'HOLDING' ? '/trips/$tripId/funds' : '/trips/$tripId/members'} params={{ tripId: trip.id }} className={TILE}>{content}</Link>
          return <button key={id} type="button" aria-pressed={filter.value === id} onClick={() => filter.onChange(filter.value === id ? undefined : id)} className={cn(TILE, chosen)}>{content}</button>
        })}
      </div>
      {!hideLeft && (board.leftAfter !== 0 || board.inWallet !== 0) && <p className={cn('px-1 text-sm', board.leftAfter < 0 ? 'text-negative' : 'text-muted-foreground')}>
        <strong className={cn('tabular-nums', board.leftAfter >= 0 && 'text-foreground')}>{formatMoney(Math.abs(board.leftAfter), trip.currency)}</strong> {board.leftAfter < 0 ? 'still missing' : 'left for the event'} when everyone has settled
      </p>}
    </section>
  )
}
