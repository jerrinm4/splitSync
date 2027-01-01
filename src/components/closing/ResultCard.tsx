import { CircleCheck, TriangleAlert } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { SectionTitle } from '@/components/ui/page-header'
import { addsUp, type ClosingSheet } from '@/lib/closing'
import { formatMoney } from '@/lib/money'
import { cn } from '@/lib/utils'
import type { TripDetails } from '@/types/trip'

const count = (people: number) => people === 1 ? '1 person' : `${people} people`

/** Where all the money goes, from what is in the wallet now to what is left when everyone is settled. */
export function ResultCard({ trip, sheet }: { trip: TripDetails; sheet: ClosingSheet }) {
  const { result: { wallet, collect, hold, give, left }, sponsorMoney, sponsorUsed } = sheet
  const money = (paise: number) => formatMoney(paise, trip.currency)
  // Always with paise, so the amounts stand exactly below each other.
  const exact = (paise: number) => money(paise).replace(/^([^.]*)$/, '$1.00')
  const rounded = (trip.rounding_mode || 'PAISE') !== 'PAISE'
  const rounding = left.amount - left.exact
  const [correct, unused] = [addsUp(sheet), sponsorMoney - sponsorUsed]
  const rows = [
    { label: 'In the wallet now', exact: wallet, amount: wallet, sign: '' },
    { label: 'To collect', who: collect.people, exact: collect.exact, amount: collect.amount, sign: '+' },
    ...(hold.people > 0 ? [{ label: 'Event money to return', who: hold.people, exact: hold.exact, amount: hold.amount, sign: '+' }] : []),
    { label: 'To give back', who: give.people, exact: give.exact, amount: give.amount, sign: '−' },
  ]
  const Icon = correct ? CircleCheck : TriangleAlert
  const notes = correct
    ? ['Everything adds up.', rounding !== 0 && `${money(Math.abs(rounding))} ${rounding > 0 ? 'is' : 'is missing'} from rounding.`, unused > 0 && `${money(unused)} of the sponsor money is not needed, and stays.`]
    : [`This does not add up. ${money(Math.abs(left.exact - unused))} was spent that nobody has to pay for.`]
  return (
    <Card className="px-4 pb-4 pt-2.5 md:px-5 md:pt-4">
      <section aria-labelledby="closing-result" className="space-y-3">
        <SectionTitle id="closing-result">Result</SectionTitle>
        <table className="w-full text-sm max-[359px]:text-xs">
          <thead className={cn('text-xs text-muted-foreground', !rounded && 'sr-only')}><tr><th scope="col"><span className="sr-only">What</span></th>{rounded && <th scope="col" className="pb-1 pl-2 text-right font-medium">Exact</th>}<th scope="col" className="pb-1 pl-2 text-right font-medium">{rounded ? 'Rounded' : 'Amount'}</th></tr></thead>
          <tbody>
            {rows.map(({ label, who, sign, ...row }) => (
              <tr key={label}>
                <th scope="row" className="py-1.5 text-left font-normal text-muted-foreground">{label}{who !== undefined && who > 0 && <>, <span className="whitespace-nowrap">{count(who)}</span></>}</th>
                {rounded && <td className="whitespace-nowrap py-1.5 pl-2 text-right align-top tabular-nums text-muted-foreground">{sign}{exact(row.exact)}</td>}
                <td className="whitespace-nowrap py-1.5 pl-2 text-right align-top font-medium tabular-nums">{sign}{money(row.amount)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr className="border-t border-border font-bold">
            <th scope="row" className="pt-2 text-left">Left at the end</th>
            {rounded && <td className="whitespace-nowrap pl-2 pt-2 text-right tabular-nums">{exact(left.exact)}</td>}
            <td className="whitespace-nowrap pl-2 pt-2 text-right tabular-nums">{money(left.amount)}</td>
          </tr></tfoot>
        </table>
        <p className={cn('flex items-start gap-2 text-sm', correct ? 'text-muted-foreground' : 'font-medium text-warning')}><Icon aria-hidden="true" className={cn('mt-0.5 h-4 w-4 shrink-0', correct && 'text-positive')} /> {notes.filter(Boolean).join(' ')}</p>
      </section>
    </Card>
  )
}
