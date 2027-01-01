import type { ClosingSheet } from './closing'
import { applyRounding, formatMoney } from './money'
import type { TripDetails } from '@/types/trip'

const LINE = '-----------------------------'
const count = (people: number) => people === 1 ? '1 person' : `${people} people`

const ROUNDED = {
  PAISE: '', FLOOR: 'To pay is rounded up and to get back is rounded down, to whole rupees.', CEIL: 'To pay is rounded down and to get back is rounded up, to whole rupees.',
}

/** The end of the event for a group chat: what it cost, what is left to pay and what goes back, and why. Without names unless they are asked for. Stars make it bold in WhatsApp. */
export function closingMessage(trip: Pick<TripDetails, 'name' | 'currency' | 'rounding_mode'>, sheet: ClosingSheet, names: boolean): string {
  const money = (amount: number) => formatMoney(amount, trip.currency)
  // Rounded like the amounts to pay, so paid and share give exactly the amount in the line.
  const shareText = (amount: number) => money(applyRounding(amount, trip.rounding_mode, 'COLLECT'))
  const { costs, collect, give, done, sponsorUsed, result } = sheet
  const listed = (people: { name: string }[]) => names ? [`    • ${people.map(({ name }) => name).join(', ')}`] : []
  const rounding = ROUNDED[trip.rounding_mode || 'PAISE']
  return [
    `*🧾 ${trip.name} 🧾*`, LINE,
    `${sheet.expenses} ${sheet.expenses === 1 ? 'expense' : 'expenses'}: ${money(sheet.spent)}`, ...(sponsorUsed > 0 ? [`Paid by sponsors: ${money(sponsorUsed)}`] : []), LINE,
    ...(costs.length ? ["*Each person's share*", ...costs.flatMap(({ name, people, share, lowest, highest }) => {
      const even = highest - lowest <= sheet.expenses + 1
      return [`${name ? `${name}, ` : ''}${count(people.length)}: ${even ? shareText(share) : `${shareText(lowest)} to ${shareText(highest)}`}`, ...listed(people)]
    }), LINE] : []),
    ...(collect.length ? ['*🚨 Left to pay 🚨*', ...collect.flatMap(({ name, people, putIn, amount }) =>
      [`${name ? `${name}, paid` : 'Paid'} ${money(putIn)}: ${money(amount)}${people.length > 1 ? ' each' : ''} (${count(people.length)})`, ...listed(people)]), `*Total left to pay: ${money(result.collect.amount)}*`, LINE] : []),
    ...(give.length ? ['*✅ Gets back ✅*', ...(names ? give.flatMap(({ member, putIn, share, kept, amount }, index) =>
      [`${index + 1}. ${member.name} - ${money(amount)}`, `    • Paid ${money(putIn)}${kept > 0 ? `, got back ${money(kept)}` : ''}, share ${shareText(share)}`]) : [count(give.length)]), `*Total to give back: ${money(result.give.amount)}*`, LINE] : []),
    ...(collect.length || give.length ? [] : [`*Everyone is settled ✅*`, LINE]),
    ...(done.length && (collect.length || give.length) ? [`Settled already: ${count(done.length)}`] : []),
    `Share = ${sponsorUsed > 0 ? 'the costs, less the sponsor money' : 'the costs'}, for the expenses someone is in. What was paid is taken off.`, ...(rounding && (collect.length || give.length) ? [rounding] : []),
  ].join('\n')
}
