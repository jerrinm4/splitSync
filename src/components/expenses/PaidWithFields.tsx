import { useId } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Segmented } from '@/components/ui/segmented'
import { amountText, formatMoney } from '@/lib/money'
import { paidParts, paidWithProblem, type PaidWith } from '@/lib/paid-with'
import { cn } from '@/lib/utils'

const MODES = [{ value: 'GIVEN', label: 'Given money' }, { value: 'OWN', label: 'Own pocket' }, { value: 'SPLIT', label: 'Split' }] as const

interface PaidWithFieldsProps {
  name: string
  /** What this person paid of the expense. */
  amount: number
  /** The given money they have without this expense. */
  left: number
  currency: string
  isPaid: boolean
  /** Names the person, where several people paid. */
  named?: boolean
  choice: PaidWith | undefined
  onChange: (choice: PaidWith) => void
}

/** Asks which money paid: wallet money this person was given, their own pocket, or some of both. Only for someone who has given money left. */
export function PaidWithFields({ name, amount, left, currency, isPaid, named, choice, onChange }: PaidWithFieldsProps) {
  const id = useId()
  const money = (paise: number) => formatMoney(paise, currency)
  const parts = paidParts(choice, amount, left)
  const { mode, given, own } = parts
  const problem = parts.problem && amount > 0 ? paidWithProblem(parts.problem, name, amount, left, currency) : ''
  const beyond = mode === 'GIVEN' && own > 0
  const text = !isPaid ? `An estimate does not use the ${money(left)} ${name} was given until it is marked paid.`
    : beyond ? `Only ${money(left)} of given money is left, so ${money(own)} is from ${name}'s own pocket.`
      : mode === 'OWN' ? `It is added to what ${name} paid. The ${money(left)} of given money stays as it is.`
        : given > 0 ? `${money(left - given)} of given money will be left.` : `${money(left)} of given money left.`

  const field = (which: 'GIVEN' | 'OWN', label: string, value: number) => {
    const typed = choice?.mode === 'SPLIT' && choice.field === which
    return (
      <div className="min-w-0 space-y-1">
        <Label htmlFor={`${id}-${which}`} className="text-xs">{label}</Label>
        <div className="relative">
          <span aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">₹</span>
          <Input id={`${id}-${which}`} aria-label={`${label}, ${name}`} aria-describedby={`${id}-text`} aria-invalid={!!problem && typed} type="number" inputMode="decimal" step="0.01" min="0" placeholder="0"
            className="pl-7 pr-2.5 text-right font-semibold tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
            value={typed ? choice.text ?? '' : amountText(value)}
            onFocus={event => event.target.select()}
            onWheel={event => event.currentTarget.blur()}
            onChange={event => onChange({ mode: 'SPLIT', field: which, text: event.target.value })}
            // Left empty means: work it out for me.
            onBlur={event => { if (typed && !event.target.value && !event.target.validity.badInput) onChange({ mode: 'SPLIT' }) }} />
        </div>
      </div>
    )
  }

  return (
    <div role="group" aria-label={`Paid with, ${name}`} className="space-y-2.5 rounded-xl border border-border bg-muted/40 p-3">
      <p className="text-sm font-medium">{named ? `${name} paid ${money(amount)} with` : 'Paid with'}</p>
      <Segmented label={`Which money ${name} paid with`} value={mode} options={MODES} onChange={next => onChange({ mode: next })} />
      {(mode === 'SPLIT' || beyond) && <div className="grid grid-cols-2 gap-2.5">{field('GIVEN', 'Given money', given)}{field('OWN', 'Own pocket', own)}</div>}
      {problem
        ? <p id={`${id}-text`} role="alert" className="text-xs font-medium text-destructive">{problem}</p>
        : <p id={`${id}-text`} role="status" className={cn('text-xs', beyond && isPaid ? 'font-medium text-warning' : 'text-muted-foreground')}>{text}</p>}
    </div>
  )
}
