import { useState, useMemo, useCallback, useEffect, forwardRef, useImperativeHandle } from 'react'
import { RotateCcw } from 'lucide-react'
import { withAllGroup } from '@/lib/groups'
import { parseMoneyToPaise, formatMoney, calculateSmartSplits } from '@/lib/money'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/ui/segmented'
import { cn } from '@/lib/utils'
import { splitForNow, startingSplit, type SplitState } from '@/lib/expense-draft'
import type { MemberGroup, TripMember } from '@/types/trip'

export interface SplitSelectorRef {
  getSplits: () => { memberId: string; amountPaise: number }[];
  isAllAuto: () => boolean;
  validate: (totalPaise: number) => void;
}

export interface SplitSummary {
  people: number
  /** The smallest share, when everyone pays the same. */
  each: number | null
  /** False when some people pay one paisa more than others. */
  exact: boolean
  /** What is not given to anyone yet. Below zero when the amounts are more than the total. */
  left: number
}

interface SplitSelectorProps {
  /** Names the fields for screen readers and in messages. */
  title: string;
  /** Shown on the same line as the choice between equal and custom. */
  heading?: string;
  amountPaise: number;
  currency: string;
  members: (Pick<TripMember, 'id' | 'name'> & { status?: string })[];
  groups?: Pick<MemberGroup, 'id' | 'name' | 'member_ids'>[];
  /** Who is ticked and what is typed at first. */
  start?: SplitState;
  /** Someone who joins while everyone is ticked is ticked too. Not for an expense that was shared before they came. */
  withNewPeople?: boolean;
  showGroups?: boolean;
  onChange?: (state: SplitState) => void;
  /** Told about every change, for showing the result somewhere else. */
  onSummary?: (summary: SplitSummary) => void;
  /** The amount of each person, also while it is not complete yet. */
  onShares?: (shares: { memberId: string; amountPaise: number }[]) => void;
}

const NOBODY = startingSplit([], 'EQUAL')

/** Who shares an amount. Equally: tick people. Custom: type what some pay, and the others share the rest. */
export const SplitSelector = forwardRef<SplitSelectorRef, SplitSelectorProps>(({
  title,
  heading,
  amountPaise,
  currency,
  members,
  groups = [],
  start = NOBODY,
  withNewPeople = false,
  showGroups = false,
  onChange,
  onSummary,
  onShares,
}, ref) => {
  const [mode, setMode] = useState(start.mode)
  const [selectedMembers, setSelectedMembers] = useState<Set<string>>(() => new Set(start.selected))
  const [autoSplitMembers, setAutoSplitMembers] = useState<Set<string>>(() => new Set(start.auto))
  const [manualAmounts, setManualAmounts] = useState<Record<string, string>>(start.amounts)
  const [tappedGroups, setTappedGroups] = useState<Set<string>>(new Set())

  const state = useMemo((): SplitState => ({ mode, selected: [...selectedMembers], auto: [...autoSplitMembers], amounts: manualAmounts }), [mode, selectedMembers, autoSplitMembers, manualAmounts])
  const isEveryone = (people: { id: string }[]) => withNewPeople && people.every(({ id }) => selectedMembers.has(id))
  // The list can change while it is open: the saved copy of an event is shown first, and the newest one a moment later. Nobody may keep a share without being on it.
  const [listed, setListed] = useState(members)
  if (listed !== members) {
    setListed(members)
    const next = splitForNow({ ...state, everyone: isEveryone(listed) }, members.map(({ id }) => id))
    setSelectedMembers(new Set(next.selected))
    setAutoSplitMembers(new Set(next.auto))
    setManualAmounts(next.amounts)
  }

  // Only members listed here can be selected; a saved group may still name a disabled one.
  const quickGroups = useMemo(() => withAllGroup(groups, members).map(group => ({
    ...group, member_ids: (group.member_ids || []).filter((id: string) => members.some(member => member.id === id)),
  })).filter(group => group.member_ids.length > 0), [groups, members])

  const smartSplits = useMemo(() => {
    if (amountPaise <= 0 || selectedMembers.size === 0) return []

    const lockedAmounts: Record<string, number> = {}
    selectedMembers.forEach(id => {
      if (!autoSplitMembers.has(id) && manualAmounts[id]) {
        lockedAmounts[id] = parseMoneyToPaise(manualAmounts[id])
      }
    })

    const autoIds = Array.from(selectedMembers).filter(id => autoSplitMembers.has(id))
    return calculateSmartSplits(amountPaise, lockedAmounts, autoIds)
  }, [amountPaise, selectedMembers, autoSplitMembers, manualAmounts])

  const splitTotalPaise = useMemo(() => {
    return smartSplits.reduce((sum, s) => sum + s.amountPaise, 0)
  }, [smartSplits])

  const hasRemainder = useMemo(() => {
    const autoSplits = smartSplits.filter(s => autoSplitMembers.has(s.memberId))
    if (autoSplits.length <= 1) return false
    const firstAmount = autoSplits[0]?.amountPaise
    return autoSplits.some(s => s.amountPaise !== firstAmount)
  }, [smartSplits, autoSplitMembers])

  const isAllAuto = useMemo(() => {
    if (selectedMembers.size === 0) return true
    return Array.from(selectedMembers).every(id => autoSplitMembers.has(id))
  }, [selectedMembers, autoSplitMembers])

  const handleManualAmountChange = useCallback((memberId: string, value: string) => {
    setAutoSplitMembers(prev => {
      const next = new Set(prev)
      next.delete(memberId)
      return next
    })
    setManualAmounts(prev => ({ ...prev, [memberId]: value }))
  }, [])

  const makeAutomatic = useCallback((memberId: string) => {
    setAutoSplitMembers(prev => new Set(prev).add(memberId))
    setManualAmounts(prev => {
      const next = { ...prev }
      delete next[memberId]
      return next
    })
  }, [])

  const handleMemberToggle = useCallback((memberId: string, included: boolean) => {
    if (included) {
      setSelectedMembers(prev => new Set(prev).add(memberId))
      setAutoSplitMembers(prev => new Set(prev).add(memberId))
      setManualAmounts(prev => {
        const next = { ...prev }
        delete next[memberId]
        return next
      })
    } else {
      setSelectedMembers(prev => {
        const next = new Set(prev)
        next.delete(memberId)
        return next
      })
      setAutoSplitMembers(prev => {
        const next = new Set(prev)
        next.delete(memberId)
        return next
      })
      setManualAmounts(prev => {
        const next = { ...prev }
        delete next[memberId]
        return next
      })
    }
  }, [])

  const hasAll = (group: { member_ids: string[] }) => group.member_ids.every(id => selectedMembers.has(id))
  /** A group is on when it was tapped, or when it is exactly who is selected. Being part of a larger selection is not enough. */
  const isGroupOn = (group: { id: string; member_ids: string[] }) => hasAll(group) && (tappedGroups.has(group.id) || selectedMembers.size === group.member_ids.length)

  const handleGroupToggle = (group: { id: string; member_ids: string[] }) => {
    const ids = group.member_ids
    if (isGroupOn(group)) {
      const without = (list: Set<string>) => new Set([...list].filter(id => !ids.includes(id)))
      setSelectedMembers(without)
      setAutoSplitMembers(without)
      setTappedGroups(current => new Set([...current].filter(id => id !== group.id)))
    } else if (hasAll(group)) {
      // Everyone in it is selected already, along with others: keep only this group.
      setSelectedMembers(new Set(ids))
      setAutoSplitMembers(new Set(ids))
      setTappedGroups(new Set([group.id]))
    } else {
      setSelectedMembers(current => new Set([...current, ...ids]))
      setAutoSplitMembers(current => new Set([...current, ...ids]))
      // A smaller group inside this one is no longer a choice of its own.
      const inside = quickGroups.filter(other => other.member_ids.every((id: string) => ids.includes(id))).map(other => other.id)
      setTappedGroups(current => new Set([...[...current].filter(id => !inside.includes(id)), group.id]))
    }
  }

  const handleResetEqual = useCallback(() => {
    setAutoSplitMembers(new Set(selectedMembers))
    setManualAmounts({})
  }, [selectedMembers])

  const changeMode = (next: 'EQUAL' | 'CUSTOM') => {
    setMode(next)
    if (next === 'EQUAL') handleResetEqual()
  }

  const autoShares = smartSplits.filter(split => autoSplitMembers.has(split.memberId)).map(split => split.amountPaise)
  const people = selectedMembers.size
  const each = isAllAuto && autoShares.length ? Math.min(...autoShares) : null
  const left = people && amountPaise > 0 ? amountPaise - splitTotalPaise : 0
  useEffect(() => { onSummary?.({ people, each, exact: !hasRemainder, left }) }, [onSummary, people, each, hasRemainder, left])
  useEffect(() => { onShares?.(smartSplits) }, [onShares, smartSplits])
  const everyone = isEveryone(members)
  useEffect(() => { onChange?.({ ...state, everyone }) }, [onChange, state, everyone])

  useImperativeHandle(ref, () => ({
    getSplits: () => smartSplits.filter(s => s.amountPaise > 0),
    isAllAuto: () => isAllAuto,
    validate: (expectedTotal: number) => {
      if (selectedMembers.size === 0) {
        throw new Error(`At least one member must be selected for ${title}.`)
      }
      const splitsTotal = smartSplits.reduce((sum, s) => sum + s.amountPaise, 0)
      if (Array.from(selectedMembers).some(id => !autoSplitMembers.has(id) && parseMoneyToPaise(manualAmounts[id] || '') <= 0)) {
        throw new Error('Enter a positive amount with at most two decimal places for each custom share.')
      }
      if (splitsTotal !== expectedTotal) {
        throw new Error(`Amounts for ${title} (${formatMoney(splitsTotal, currency)}) don't match the total (${formatMoney(expectedTotal, currency)}). Change an amount, or set one back to automatic.`)
      }
      // The other amounts already make up the total. Saving would quietly leave these people out.
      const empty = members.filter(member => selectedMembers.has(member.id) && !smartSplits.some(s => s.memberId === member.id && s.amountPaise > 0))
      if (empty.length) {
        throw new Error(`Nothing is left for ${empty.map(member => member.name).join(', ')} in ${title}. Lower another amount, or untick them.`)
      }
    }
  }), [smartSplits, isAllAuto, selectedMembers, autoSplitMembers, manualAmounts, members, title, currency])

  const choice = <Segmented label={`How to share: ${title}`} value={mode} onChange={changeMode} options={[{ value: 'EQUAL', label: 'Equally' }, { value: 'CUSTOM', label: 'Custom' }]} />
  return (
    <div className="space-y-3">
      {heading ? <div className="flex items-center justify-between gap-3"><h2 className="text-base font-bold tracking-tight">{heading}</h2>{choice}</div> : choice}

      {showGroups && quickGroups.length > 0 && (
        // One line that slides sideways, up to the edges of the card.
        <div role="group" aria-label="Choose a group" className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 py-1 md:-mx-5 md:px-5">
          {quickGroups.map(group => (
            <button type="button" key={group.id} aria-pressed={isGroupOn(group)} onClick={() => handleGroupToggle(group)} className="chip">
              <span>{group.name}</span><span className="text-xs">({group.member_ids.length})</span>
            </button>
          ))}
        </div>
      )}

      {mode === 'CUSTOM' && <p className="text-xs text-muted-foreground">Type an amount to fix it. The others share the rest.</p>}

      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
        {members.map(member => {
          const isSelected = selectedMembers.has(member.id)
          const isAuto = autoSplitMembers.has(member.id)
          const amount = smartSplits.find(s => s.memberId === member.id)?.amountPaise || 0
          return (
            <li key={member.id} className="flex items-center gap-2 pl-3 pr-1.5 max-[359px]:gap-1 max-[359px]:pl-2">
              <label className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-3 py-1.5 max-[359px]:gap-2">
                <Checkbox aria-label={`Include ${member.name} in ${title}`} checked={isSelected} onCheckedChange={checked => handleMemberToggle(member.id, !!checked)} />
                <span className={cn('line-clamp-2 min-w-0 flex-1 text-sm font-medium leading-snug', !isSelected && 'text-muted-foreground')}>
                  {member.name}{member.status === 'INACTIVE' && <span className="text-xs text-muted-foreground"> (Inactive)</span>}
                </span>
                {isSelected && mode === 'EQUAL' && <span className="shrink-0 pr-1.5 text-sm font-semibold tabular-nums">{formatMoney(amount, currency)}</span>}
              </label>
              {isSelected && mode === 'CUSTOM' && (
                <div className="relative w-[7.25rem] shrink-0 max-[359px]:w-[6.75rem]">
                  {/* An amount that was typed can go back to an automatic one. The arrow takes the place of the rupee sign, so nothing moves. */}
                  {isAuto
                    ? <span aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">₹</span>
                    : <button type="button" aria-label={`Automatic amount for ${member.name} in ${title}`} title="Back to automatic" onClick={() => makeAutomatic(member.id)}
                        className="absolute inset-y-0 left-0 z-10 grid w-9 place-items-center rounded-l-xl text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"><RotateCcw aria-hidden="true" className="h-4 w-4" /></button>}
                  <Input
                    aria-label={`Amount for ${member.name} in ${title}`} type="number" inputMode="decimal" step="0.01" min="0" placeholder="0.00"
                    className={cn('pl-8 pr-2.5 text-right max-[359px]:pl-7 max-[359px]:pr-1.5 tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none', isAuto ? 'border-transparent bg-muted/60 text-muted-foreground' : 'border-primary/50 font-semibold')}
                    value={isAuto ? (amount ? (amount / 100).toFixed(2) : '') : manualAmounts[member.id] || ''}
                    onFocus={event => event.target.select()}
                    onWheel={event => event.currentTarget.blur()}
                    onChange={event => handleManualAmountChange(member.id, event.target.value)}
                    // Left empty means: work it out for me.
                    onBlur={event => { if (!isAuto && !event.target.value && !event.target.validity.badInput) makeAutomatic(member.id) }}
                  />
                </div>
              )}
            </li>
          )
        })}
      </ul>

      {hasRemainder && <p className="text-xs text-muted-foreground">This does not divide exactly, so some people pay {formatMoney(1, currency)} more.</p>}
    </div>
  )
})
SplitSelector.displayName = 'SplitSelector'
