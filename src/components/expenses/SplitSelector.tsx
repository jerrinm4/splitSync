import { useState, useMemo, useCallback, useEffect, forwardRef, useImperativeHandle } from 'react'
import { withAllGroup } from '@/lib/groups'
import { parseMoneyToPaise, formatMoney, calculateSmartSplits } from '@/lib/money'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/ui/segmented'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import type { ExpenseShare, MemberGroup, TripMember } from '@/types/trip'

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
  title: string;
  amountPaise: number;
  currency: string;
  members: (Pick<TripMember, 'id' | 'name'> & { status?: string })[];
  groups?: Pick<MemberGroup, 'id' | 'name' | 'member_ids'>[];
  initialSplits?: ExpenseShare[];
  initialSplitMethod?: 'EQUAL' | 'CUSTOM';
  showGroups?: boolean;
  /** Told about every change, for showing the result somewhere else. */
  onSummary?: (summary: SplitSummary) => void;
}

/** Who shares an amount. Equally: tick people. Custom: type what some pay, and the others share the rest. */
export const SplitSelector = forwardRef<SplitSelectorRef, SplitSelectorProps>(({
  title,
  amountPaise,
  currency,
  members,
  groups = [],
  initialSplits = [],
  initialSplitMethod = 'EQUAL',
  showGroups = false,
  onSummary,
}, ref) => {
  const [mode, setMode] = useState(initialSplitMethod)
  const [selectedMembers, setSelectedMembers] = useState<Set<string>>(() => new Set(initialSplits.map(split => split.member_id)))
  const [autoSplitMembers, setAutoSplitMembers] = useState<Set<string>>(() => new Set(initialSplitMethod === 'EQUAL' ? initialSplits.map(split => split.member_id) : []))
  const [manualAmounts, setManualAmounts] = useState<Record<string, string>>(() => initialSplitMethod === 'CUSTOM'
    ? Object.fromEntries(initialSplits.map(split => [split.member_id, (split.amount_paise / 100).toFixed(2)])) : {})

  const [tappedGroups, setTappedGroups] = useState<Set<string>>(new Set())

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

  const handleAutoToggle = useCallback((memberId: string, autoOn: boolean) => {
    if (autoOn) {
      setAutoSplitMembers(prev => new Set(prev).add(memberId))
      setManualAmounts(prev => {
        const next = { ...prev }
        delete next[memberId]
        return next
      })
    } else {
      const currentSplit = smartSplits.find(s => s.memberId === memberId)
      setAutoSplitMembers(prev => {
        const next = new Set(prev)
        next.delete(memberId)
        return next
      })
      if (currentSplit) {
        setManualAmounts(prev => ({
          ...prev,
          [memberId]: (currentSplit.amountPaise / 100).toFixed(2)
        }))
      }
    }
  }, [smartSplits])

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
        throw new Error(`Amounts for ${title} (${formatMoney(splitsTotal, currency)}) don't match the total (${formatMoney(expectedTotal, currency)}). Adjust amounts or turn on auto-split for at least one member.`)
      }
      // The other amounts already make up the total. Saving would quietly leave these people out.
      const empty = members.filter(member => selectedMembers.has(member.id) && !smartSplits.some(s => s.memberId === member.id && s.amountPaise > 0))
      if (empty.length) {
        throw new Error(`Nothing is left for ${empty.map(member => member.name).join(', ')} in ${title}. Lower another amount, or untick them.`)
      }
    }
  }), [smartSplits, isAllAuto, selectedMembers, autoSplitMembers, manualAmounts, members, title, currency])

  return (
    <div className="space-y-3">
      <Segmented label={`How to share: ${title}`} value={mode} onChange={changeMode} options={[{ value: 'EQUAL', label: 'Equally' }, { value: 'CUSTOM', label: 'Custom amounts' }]} />

      {showGroups && quickGroups.length > 0 && (
        <div role="group" aria-label="Choose a group" className="flex flex-wrap gap-2">
          {quickGroups.map(group => (
            <button type="button" key={group.id} aria-pressed={isGroupOn(group)} onClick={() => handleGroupToggle(group)} className="chip">
              <span>{group.name}</span><span className="text-xs">({group.member_ids.length})</span>
            </button>
          ))}
        </div>
      )}

      {mode === 'CUSTOM' && <p className="text-xs text-muted-foreground">Type what some people pay. Everyone on Auto shares the rest.</p>}

      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
        {members.map(member => {
          const isSelected = selectedMembers.has(member.id)
          const isAuto = autoSplitMembers.has(member.id)
          const amount = smartSplits.find(s => s.memberId === member.id)?.amountPaise || 0
          return (
            <li key={member.id} className="flex flex-wrap items-center justify-end gap-x-3 px-3">
              <label className="flex min-h-12 min-w-0 flex-[1_1_8rem] cursor-pointer items-center gap-3 py-2">
                <Checkbox aria-label={`Include ${member.name} in ${title}`} checked={isSelected} onCheckedChange={checked => handleMemberToggle(member.id, !!checked)} />
                <span className={cn('min-w-0 flex-1 text-sm font-medium', !isSelected && 'text-muted-foreground')}>
                  {member.name}{member.status === 'INACTIVE' && <span className="text-xs text-muted-foreground"> (Inactive)</span>}
                </span>
                {isSelected && mode === 'EQUAL' && <span className="shrink-0 text-sm font-semibold tabular-nums">{formatMoney(amount, currency)}</span>}
              </label>
              {isSelected && mode === 'CUSTOM' && (
                <div className="flex shrink-0 items-center gap-2 py-1.5">
                  <span aria-hidden="true" className="text-xs text-muted-foreground">Auto</span>
                  <Switch aria-label={`Auto-split for ${member.name} in ${title}`} checked={isAuto} onCheckedChange={checked => handleAutoToggle(member.id, checked)} />
                  <div className="relative w-28">
                    <span aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">₹</span>
                    <Input
                      aria-label={`Amount for ${member.name} in ${title}`} type="number" inputMode="decimal" step="0.01" min="0" placeholder="0.00"
                      className={cn('pl-7 text-right tabular-nums', isAuto ? 'text-muted-foreground' : 'font-semibold')}
                      value={isAuto ? (amount ? (amount / 100).toFixed(2) : '') : manualAmounts[member.id] || ''}
                      onFocus={event => event.target.select()}
                      onWheel={event => event.currentTarget.blur()}
                      onChange={event => handleManualAmountChange(member.id, event.target.value)}
                    />
                  </div>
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
