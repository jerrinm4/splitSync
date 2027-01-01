import { format } from 'date-fns'
import { Card } from '@/components/ui/card'
import { SectionTitle } from '@/components/ui/page-header'
import type { ClosingSheet } from '@/lib/closing'
import { fromDateOnly } from '@/lib/dates'
import { formatMoney } from '@/lib/money'
import type { TripDetails } from '@/types/trip'

/** Shows why an amount that was sent earlier is different now: every later expense made the costs higher. */
export function GrowthCard({ trip, sheet: { days, columns } }: { trip: TripDetails; sheet: ClosingSheet }) {
  if (!days.length) return null
  // Whole rupees: this is about how it grew, and the paise are in the lines above.
  const money = (paise: number) => formatMoney(Math.round(paise / 100) * 100, trip.currency)
  const head = 'pb-1.5 pl-2 text-right align-bottom font-medium'
  return (
    <Card className="px-4 pb-4 pt-2.5 md:px-5 md:pt-4">
      <div>
        <SectionTitle id="closing-growth">How the costs grew</SectionTitle>
        {columns.length > 0 && <p className="mb-2 text-sm text-muted-foreground">What was spent each day, and what one person had to pay for by then. Without sponsor money.</p>}
        <div role="region" aria-labelledby="closing-growth" tabIndex={0} className="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <table className="w-full text-sm tabular-nums max-[359px]:text-xs">
            <thead className="text-xs text-muted-foreground"><tr><th scope="col" className="pb-1.5 text-left align-bottom font-medium">Day</th><th scope="col" className={head}>Spent</th>{columns.map((name, index) => <th key={`${index}-${name}`} scope="col" className={head}><span className="ml-auto block max-w-[6rem] break-words">{name}</span></th>)}</tr></thead>
            <tbody className="divide-y divide-border">
              {days.map(({ day, spent, shares }) => (
                <tr key={day}><th scope="row" className="whitespace-nowrap py-1.5 text-left font-normal">{format(fromDateOnly(day), 'd MMM')}</th><td className="whitespace-nowrap py-1.5 pl-2 text-right">{money(spent)}</td>
                  {shares.map((share, index) => <td key={`${index}-${columns[index]}`} className="whitespace-nowrap py-1.5 pl-2 text-right font-medium">{money(share)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Card>
  )
}
