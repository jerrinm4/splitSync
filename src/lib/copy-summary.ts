import { format } from 'date-fns'
import type { Balance } from './balances'
import { fromDateOnly } from './dates'
import { expectedByMember, paidBy, type Expected } from './expected'
import { formatMoney } from './money'
import type { TripDetails, TripMember } from '@/types/trip'

export type CopyWho = 'EVERYONE' | 'PAID' | 'NOT_PAID'

export const COPY_CHOICES: { id: CopyWho; label: string }[] = [
  { id: 'EVERYONE', label: 'Everyone' },
  { id: 'PAID', label: 'Paid' },
  { id: 'NOT_PAID', label: 'Not paid yet' },
]

const LINE = '-----------------------------'
const LAST_USED = 'copy-who'

export function lastCopyChoice(): CopyWho {
  const saved = localStorage.getItem(LAST_USED)
  return COPY_CHOICES.find(choice => choice.id === saved)?.id || 'EVERYONE'
}
export const saveCopyChoice = (who: CopyWho) => localStorage.setItem(LAST_USED, who)

type Event = Pick<TripDetails, 'currency' | 'expenses' | 'expense_categories' | 'fund_transactions' | 'trip_members' | 'trip_member_groups' | 'per_head_paise'>
type Person = Pick<TripMember, 'id' | 'name'>

/** What each person has put in so far. Someone who paid only part of an expected amount is in both lists. */
export function groupByPaid(people: Person[], balances: Record<string, Balance>, expected: Record<string, Expected>): Record<CopyWho, (Person & { paid: number; left: number })[]> {
  const list = people.map(({ id, name }) => ({ id, name, paid: paidBy(balances[id]), left: expected[id]?.left || 0 }))
  return { EVERYONE: list, PAID: list.filter(person => person.paid > 0), NOT_PAID: list.filter(person => expected[person.id] ? person.left > 0 : person.paid <= 0) }
}

const paidExpenses = (event: Event) => event.expenses.filter(expense => expense.is_paid !== false && expense.status !== 'VOIDED')

/** One line for each time this person gave or took back money, oldest first. They add up to the amount beside the name. */
function paymentLines(event: Event, personId: string, money: (amount: number) => string): string[] {
  const payments = [
    ...event.fund_transactions.filter(fund => fund.member_id === personId && fund.status !== 'VOIDED').map(fund => ({
      date: new Date(fund.occurred_at), text: `${money(fund.amount_paise)} ${fund.transaction_type === 'ADD' ? 'to wallet' : 'taken back'}`,
    })),
    ...paidExpenses(event).filter(expense => expense.payment_source === 'MEMBER').flatMap(expense => {
      const payers = expense.expense_payers?.length ? expense.expense_payers : [{ member_id: expense.paid_by_member_id, amount_paise: expense.amount_paise }]
      return payers.filter(payer => payer.member_id === personId).map(payer => ({ date: fromDateOnly(expense.expense_date), text: `${money(payer.amount_paise)} for ${expense.title}` }))
    }),
  ]
  return payments.sort((a, b) => a.date.getTime() - b.date.getTime()).map(({ date, text }) => `    • ${format(date, 'd MMM')}: ${text}`)
}

/** A message for a group chat about who has paid. Stars make it bold in WhatsApp. */
export function copySummary({ event, people, balances, who, detailed }: { event: Event; people: Person[]; balances: Record<string, Balance>; who: CopyWho; detailed: boolean }): string {
  const money = (amount: number) => formatMoney(amount, event.currency)
  const groups = groupByPaid(people, balances, expectedByMember(event, balances))
  const status = (paid: number, left: number) => left > 0 ? ` - ${paid > 0 ? `${money(paid)}, ` : ''}${money(left)} left 🚨` : paid > 0 ? ` - ${money(paid)}✅` : ' 🚨'
  const names = groups[who].flatMap(({ id, name, paid, left }, index) => [
    `${index + 1}. ${name}${status(paid, left)}`,
    ...(detailed ? paymentLines(event, id, money) : []),
  ])
  if (who === 'NOT_PAID') return ['*🚨 Not Paid Yet 🚨*', LINE, ...names, LINE, `*Paid so far: ${people.length - groups.NOT_PAID.length} of ${people.length}*`, LINE].join('\n')

  const billed = paidExpenses(event)
  const total = groups.PAID.reduce((sum, person) => sum + person.paid, 0)
  const used = billed.reduce((sum, expense) => sum + expense.amount_paise, 0)
  return [
    detailed ? '*🧾 Detailed Ledger 📊*' : '*💰 Fund Overview ✨*', LINE,
    ...names,
    LINE, `*${detailed ? 'Total Paid' : 'Total'}: ${money(total)}*`, `*Total Used: ${money(used)}*`, LINE,
    ...(detailed && billed.length ? ['', '*Expenses*', LINE, ...billed.map(expense =>
      `${expense.title} (${event.expense_categories?.find(category => category.id === expense.category_id)?.name || 'General'}) - ${money(expense.amount_paise)}`), LINE] : []),
    ...(detailed ? [`*Remaining Balance: ${money(total - used)}*`, LINE] : []),
  ].join('\n')
}
