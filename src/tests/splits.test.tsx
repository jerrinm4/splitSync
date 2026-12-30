import { createRef } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { SplitSelector, type SplitSelectorRef } from '../components/expenses/SplitSelector'
import { startingSplit } from '../lib/expense-draft'

it('preserves manual shares and rejects an over-allocation when another share is automatic', async () => {
  const ref = createRef<SplitSelectorRef>()
  render(<SplitSelector ref={ref} title="Shares" amountPaise={10000} currency="INR"
    members={[{ id: 'a', name: 'Alice' }, { id: 'b', name: 'Bob' }]}
    start={startingSplit([{ member_id: 'a', amount_paise: 5000 }, { member_id: 'b', amount_paise: 5000 }], 'CUSTOM')} />)
  await waitFor(() => expect(ref.current?.isAllAuto()).toBe(false))
  expect(ref.current?.getSplits()).toEqual([{ memberId: 'a', amountPaise: 5000 }, { memberId: 'b', amountPaise: 5000 }])
  fireEvent.click(screen.getByRole('button', { name: 'Automatic amount for Bob in Shares' }))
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
    start={startingSplit([{ member_id: 'a', amount_paise: 10000 }], 'CUSTOM')} />)
  expect(() => ref.current?.validate(10000)).not.toThrow()
  fireEvent.click(screen.getByRole('checkbox', { name: 'Include Bob in Shares' }))
  expect(() => ref.current?.validate(10000)).toThrow(/Nothing is left for Bob/)
})

describe('choosing a group', () => {
  const people = ['Asha', 'Bala', 'Chitra', 'Dev', 'Esha'].map(name => ({ id: name, name, status: 'ACTIVE' }))
  const open = (chosen: string[] = []) => render(<SplitSelector title="Shares" amountPaise={10000} currency="INR" showGroups members={people}
    groups={[{ id: 'g1', name: 'Drivers', member_ids: ['Asha', 'Bala'] }, { id: 'g2', name: 'Cooks', member_ids: ['Bala', 'Chitra'] }]}
    start={startingSplit(chosen.map(id => ({ member_id: id, amount_paise: 1000 })), 'EQUAL')} />)
  const tap = (name: string) => fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${name} ?\\(`) }))
  const chosen = () => people.filter(({ name }) => screen.getByLabelText(`Include ${name} in Shares`).getAttribute('data-state') === 'checked').map(({ name }) => name)
  const lit = () => screen.getAllByRole('button', { pressed: true }).map(button => button.textContent)

  it('keeps only the group when everyone was selected first', () => {
    open(); tap('All')
    expect(lit()).toEqual(['All(5)'])
    tap('Drivers')
    expect(chosen()).toEqual(['Asha', 'Bala'])
    expect(lit()).toEqual(['Drivers(2)'])
  })
  it('does the same when editing an expense that everyone shares', () => {
    open(people.map(({ id }) => id)); tap('Drivers')
    expect(chosen()).toEqual(['Asha', 'Bala'])
  })
  it('does the same when all but one person was selected', () => {
    open(['Asha', 'Bala', 'Chitra', 'Dev']); tap('Drivers')
    expect(chosen()).toEqual(['Asha', 'Bala'])
  })
  it('adds a second group, and a second tap takes a group off again', () => {
    open(); tap('Drivers'); tap('Cooks')
    expect(chosen()).toEqual(['Asha', 'Bala', 'Chitra'])
    expect(lit()).toEqual(['Drivers(2)', 'Cooks(2)'])
    tap('Drivers')
    expect(chosen()).toEqual(['Chitra'])
  })
  it('goes back to the group after everyone was added to it', () => {
    open(); tap('Drivers'); tap('All')
    expect(chosen()).toHaveLength(5)
    tap('Drivers')
    expect(chosen()).toEqual(['Asha', 'Bala'])
    tap('Drivers')
    expect(chosen()).toEqual([])
  })
  it('keeps someone added by hand next to the group', () => {
    open(); tap('Drivers')
    fireEvent.click(screen.getByLabelText('Include Esha in Shares'))
    expect(chosen()).toEqual(['Asha', 'Bala', 'Esha'])
    expect(lit()).toEqual(['Drivers(2)'])
  })
})

describe('when the people of the event change while the form is open', () => {
  const [asha, bala, chitra] = ['Asha', 'Bala', 'Chitra'].map(name => ({ id: name, name }))
  const show = (withNewPeople: boolean, ticked: string[], before: { id: string; name: string }[], after: { id: string; name: string }[]) => {
    const ref = createRef<SplitSelectorRef>()
    const start = startingSplit(ticked.map(member_id => ({ member_id, amount_paise: 0 })), 'EQUAL')
    const form = (members: typeof before) => <SplitSelector ref={ref} title="Shares" amountPaise={9000} currency="INR" withNewPeople={withNewPeople} start={start} members={members} />
    render(form(before)).rerender(form(after))
    return ref.current!.getSplits()
  }

  it('gives nothing to someone who is not on the list anymore', () => {
    expect(show(true, ['Asha', 'Bala', 'Chitra'], [asha!, bala!, chitra!], [asha!, chitra!])).toEqual([{ memberId: 'Asha', amountPaise: 4500 }, { memberId: 'Chitra', amountPaise: 4500 }])
  })
  it('includes someone new only in a new expense for everyone', () => {
    expect(show(true, ['Asha', 'Bala'], [asha!, bala!], [asha!, bala!, chitra!])).toHaveLength(3)
    expect(show(true, ['Asha'], [asha!, bala!], [asha!, bala!, chitra!])).toHaveLength(1)
    expect(show(false, ['Asha', 'Bala'], [asha!, bala!], [asha!, bala!, chitra!])).toHaveLength(2)
  })
})
