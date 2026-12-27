import { createRef } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it } from 'vitest'
import { SplitSelector, type SplitSelectorRef } from '../components/expenses/SplitSelector'

it('preserves manual shares and rejects an over-allocation when another share is automatic', async () => {
  const ref = createRef<SplitSelectorRef>()
  render(<SplitSelector ref={ref} title="Shares" amountPaise={10000} currency="INR"
    members={[{ id: 'a', name: 'Alice' }, { id: 'b', name: 'Bob' }]}
    initialSplits={[{ member_id: 'a', amount_paise: 5000 }, { member_id: 'b', amount_paise: 5000 }]}
    initialSplitMethod="CUSTOM" />)
  await waitFor(() => expect(ref.current?.isAllAuto()).toBe(false))
  expect(ref.current?.getSplits()).toEqual([{ memberId: 'a', amountPaise: 5000 }, { memberId: 'b', amountPaise: 5000 }])
  fireEvent.click(screen.getByRole('switch', { name: 'Auto-split for Bob in Shares' }))
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Amount for Alice in Shares' }), { target: { value: '101' } })
  expect(() => ref.current?.validate(10000)).toThrow(/don't match/)
})

it('offers a built-in All group that selects every active member, without any saved groups', () => {
  const ref = createRef<SplitSelectorRef>()
  render(<SplitSelector ref={ref} title="Shares" amountPaise={10000} currency="INR" showGroups
    members={[{ id: 'a', name: 'Alice' }, { id: 'b', name: 'Bob' }, { id: 'c', name: 'Cara', status: 'INACTIVE' }]} />)
  fireEvent.click(screen.getByRole('button', { name: /^All/ }))
  expect(ref.current?.getSplits().map(split => split.memberId)).toEqual(['a', 'b'])
  fireEvent.click(screen.getByRole('button', { name: /^All/ }))
  expect(ref.current?.getSplits()).toEqual([])
})

it('never selects a disabled member who is hidden from the list', () => {
  const ref = createRef<SplitSelectorRef>()
  render(<SplitSelector ref={ref} title="Shares" amountPaise={10000} currency="INR" showGroups groups={[{ id: 'g', name: 'Couple', member_ids: ['a', 'hidden'] }]}
    members={[{ id: 'a', name: 'Alice' }, { id: 'b', name: 'Bob' }]} />)
  fireEvent.click(screen.getByRole('button', { name: /^Couple/ }))
  expect(ref.current?.getSplits()).toEqual([{ memberId: 'a', amountPaise: 10000 }])
})

it('refuses to save when a selected member would get nothing, instead of leaving them out', () => {
  const ref = createRef<SplitSelectorRef>()
  render(<SplitSelector ref={ref} title="Shares" amountPaise={10000} currency="INR" members={[{ id: 'a', name: 'Alice' }, { id: 'b', name: 'Bob' }]}
    initialSplits={[{ member_id: 'a', amount_paise: 10000 }]} initialSplitMethod="CUSTOM" />)
  expect(() => ref.current?.validate(10000)).not.toThrow()
  fireEvent.click(screen.getByRole('checkbox', { name: 'Include Bob in Shares' }))
  expect(() => ref.current?.validate(10000)).toThrow(/Nothing is left for Bob/)
})
