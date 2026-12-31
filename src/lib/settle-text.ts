import type { Position } from './expected'

/** "₹7,250 given money left − ₹1,050 paid extra": how the amount of someone with given money came about. */
export function settleParts({ settle: { given, pay, back } }: Position, money: (paise: number) => string): string {
  return `${money(given)} given money left${pay > 0 ? ` + ${money(pay)} left to pay` : back > 0 ? ` − ${money(back)} paid extra` : ''}`
}

/** Someone who owes nothing can still have money of the event, and gives that back. In every other case it is the usual text. */
export function listText(position: Position) {
  const { label, tone, amount, holding, settle } = position
  return label === 'Settled' && holding > 0 && settle.net > 0 ? { label: 'Gives' as const, tone: 'warning' as const, amount: settle.net } : { label, tone, amount }
}
