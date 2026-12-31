import { act, renderHook } from '@testing-library/react'
import { useForm } from 'react-hook-form'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const photos = vi.hoisted(() => new Map<string, unknown>())
vi.mock('idb-keyval', () => ({
  createStore: () => undefined,
  get: async (key: string) => photos.get(key), set: async (key: string, value: unknown) => { photos.set(key, value) }, del: async (key: string) => { photos.delete(key) },
  keys: async () => [...photos.keys()], clear: async () => { photos.clear() },
}))
vi.mock('@/lib/supabase', () => ({ authStorageKey: 'sb-test-auth-token', supabase: {} }))

const { draftKey, forgetDrafts, readDraftPhoto, writeDraft, writeDraftPhoto } = await import('@/lib/draft-storage')
const { useExpenseDraft } = await import('@/features/expenses/hooks/useExpenseDraft')
const { readDraft, sameSplit, splitForNow, startingSplit } = await import('@/lib/expense-draft')

const equal = (...ids: string[]) => startingSplit(ids.map(member_id => ({ member_id, amount_paise: 0 })), 'EQUAL')
beforeEach(() => { localStorage.clear(); photos.clear(); localStorage.setItem('splitsync-user', JSON.stringify({ id: 'user-1' })) })

describe('unfinished expenses', () => {
  it('keeps what was filled in, and ignores a draft that cannot be read', () => {
    const key = draftKey('trip-1', '')
    writeDraft(key, { fields: { title: 'Dinner', expenseDate: '2026-12-24' }, split: equal('a') })
    expect(readDraft(key)).toEqual({ fields: { title: 'Dinner', expenseDate: '2026-12-24' }, split: equal('a') })
    for (const broken of ['', '{', 'null', '{"fields":{"title":5}}', '{"fields":{"expenseDate":"2026-13-99"}}', '{"fields":{},"split":{"mode":"HALF"}}']) {
      localStorage.setItem(key, broken)
      expect(readDraft(key), broken).toBeUndefined()
    }
    writeDraft(key, undefined)
    expect(localStorage.getItem(key)).toBeNull()
  })

  it('from before, with someone\'s given money, is paid by that person now', () => {
    const key = draftKey('trip-1', '')
    localStorage.setItem(key, JSON.stringify({ fields: { title: 'Snacks', paymentSource: 'TRIP_WALLET', cashMemberId: 'maya' } }))
    expect(readDraft(key)).toEqual({ fields: { title: 'Snacks', paymentSource: 'MEMBER', payerMode: 'SINGLE', paidByMemberId: 'maya' } })
    localStorage.setItem(key, JSON.stringify({ fields: { title: 'Snacks', cashMemberId: null } }))
    expect(readDraft(key)).toEqual({ fields: { title: 'Snacks' } })
  })

  it('belongs to one person, one event and one way to start', () => {
    const keys = [draftKey('trip-1', ''), draftKey('trip-1', 'expense-1'), draftKey('trip-2', '')]
    localStorage.setItem('splitsync-user', JSON.stringify({ id: 'user-2' }))
    expect(new Set([...keys, draftKey('trip-1', '')]).size).toBe(4)
  })

  it('goes away with its event, and all of them when signing out', async () => {
    const [first, second] = [draftKey('trip-1', ''), draftKey('trip-2', '')]
    for (const key of [first, second]) {
      writeDraft(key, { fields: { title: 'Dinner' }, photo: true })
      expect(await writeDraftPhoto(key, new Blob(['x'], { type: 'image/jpeg' }))).toBe(true)
    }
    localStorage.setItem('app-theme', 'dark')
    await forgetDrafts('trip-1')
    expect([readDraft(first), await readDraftPhoto(first)]).toEqual([undefined, undefined])
    expect([readDraft(second)?.photo, (await readDraftPhoto(second))?.type]).toEqual([true, 'image/jpeg'])
    await forgetDrafts()
    expect([readDraft(second), photos.size, localStorage.getItem('app-theme')]).toEqual([undefined, 0, 'dark'])
  })
})

describe('the form of a new expense', () => {
  const values = {
    title: '', amountString: '', expenseDate: new Date(2026, 11, 30), paymentSource: 'TRIP_WALLET' as 'TRIP_WALLET' | 'MEMBER', payerMode: 'SINGLE' as const, paidByMemberId: undefined,
    splitMethod: 'CUSTOM' as const, note: '', isPaid: true, categoryId: null,
  }
  const untouched = { values, split: equal('a', 'b'), payers: equal(), paidWith: { a: { mode: 'OWN' as const } } }
  const open = (key: string) => renderHook(() => {
    const form = useForm({ defaultValues: values })
    return { form, ...useExpenseDraft(key, readDraft(key), form as never, untouched) }
  }).result

  it('keeps only what is different, and nothing once it is empty again', () => {
    const key = draftKey('trip-1', '')
    const form = open(key)
    act(() => form.current.form.setValue('title', 'Dinner'))
    expect([readDraft(key), form.current.filled]).toEqual([{ fields: { title: 'Dinner' } }, true])
    act(() => form.current.keep({ split: equal('a'), payers: equal('b') }))
    expect(readDraft(key)).toEqual({ fields: { title: 'Dinner' }, split: equal('a') })
    // Which money someone paid with only matters while a member pays.
    const paidWith = { a: { mode: 'SPLIT' as const, field: 'GIVEN' as const, text: '500' } }
    act(() => form.current.keep({ paidWith }))
    expect(readDraft(key)).not.toHaveProperty('paidWith')
    act(() => form.current.form.setValue('paymentSource', 'MEMBER'))
    expect(readDraft(key)).toMatchObject({ paidWith })
    act(() => { form.current.form.setValue('paymentSource', 'TRIP_WALLET'); form.current.keep({ paidWith: untouched.paidWith }) })
    act(() => { form.current.form.setValue('title', ''); form.current.keep({ split: equal('b', 'a') }) })
    expect([readDraft(key), form.current.filled]).toEqual([undefined, false])
  })
  it('is still untouched when someone joins the event meanwhile', () => {
    const key = draftKey('trip-1', '')
    const form = open(key)
    act(() => form.current.keep({ split: { ...equal('a', 'b', 'c'), everyone: true } }))
    expect([readDraft(key), form.current.filled]).toEqual([undefined, false])
  })
  it('keeps nothing after it was saved', () => {
    const key = draftKey('trip-1', '')
    const form = open(key)
    act(() => { form.current.form.setValue('title', 'Dinner'); form.current.finish(); form.current.form.setValue('title', 'Lunch') })
    expect(readDraft(key)).toBeUndefined()
  })
})

describe('the split of an unfinished expense', () => {
  it('is the same in any order', () => {
    expect(sameSplit(equal('a', 'b'), equal('b', 'a'))).toBe(true)
    expect(sameSplit(equal('a', 'b'), equal('a'))).toBe(false)
    expect(sameSplit(equal('a'), { ...equal('a'), mode: 'CUSTOM' })).toBe(false)
  })

  it('leaves out people who are gone', () => {
    const custom = startingSplit([{ member_id: 'a', amount_paise: 5000 }, { member_id: 'b', amount_paise: 2550 }], 'CUSTOM')
    expect(splitForNow(custom, ['b', 'c'])).toEqual({ mode: 'CUSTOM', selected: ['b'], auto: [], amounts: { b: '25.50' } })
  })

  it('takes in someone who joined, but only when everyone shared it', () => {
    expect(splitForNow({ ...equal('a', 'b'), everyone: true }, ['a', 'b', 'c'])).toMatchObject({ selected: ['a', 'b', 'c'], auto: ['a', 'b', 'c'] })
    expect(splitForNow({ ...equal('a'), everyone: false }, ['a', 'b', 'c'])).toMatchObject({ selected: ['a'], auto: ['a'] })
  })
})
