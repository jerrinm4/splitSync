import { AuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js'
import { QueryClient } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OutboxEntry, Operation } from '@/lib/offline/operations'
import type { TripDetails } from '@/types/trip'

const { saved, send, writes } = vi.hoisted(() => {
  // The test browser has no IndexedDB; the queue only checks that it exists before using idb-keyval.
  vi.stubGlobal('indexedDB', {})
  return { saved: new Map<string, unknown>(), send: vi.fn(), writes: vi.fn() }
})
vi.mock('idb-keyval', () => ({
  createStore: () => undefined,
  setMany: async (items: [string, unknown][]) => { writes(); for (const [key, value] of items) saved.set(key, structuredClone(value)) },
  delMany: async (keys: string[]) => { for (const key of keys) saved.delete(key) },
  values: async () => [...saved.values()].map(value => structuredClone(value)),
}))
vi.mock('@/lib/supabase', () => ({
  authStorageKey: 'sb-test-auth-token',
  supabase: { auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }), onAuthStateChange: () => ({}) } },
}))
vi.mock('@/lib/offline/send', async importOriginal => ({ ...await importOriginal<typeof import('@/lib/offline/send')>(), sendOperation: send }))

const { activeEntries, applyEntries, applyOperation, describeOperation, localTrip } = await import('@/lib/offline/operations')
const { SendError, toSendError } = await import('@/lib/offline/send')
const outbox = await import('@/lib/offline/outbox')
const { sendWhileClosed } = await import('@/lib/offline/send-closed')
const { saveUser } = await import('@/lib/offline/session')

const online = (value: boolean) => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value)
const fields = {
  title: 'Dinner', amount_paise: 1000, expense_date: '2026-12-27', payment_source: 'TRIP_WALLET', paid_by_member_id: null, split_method: 'EQUAL',
  note: '', receipt_url: null, is_paid: true, category_id: null, expense_splits: [{ member_id: 'm1', amount_paise: 1000 }], expense_payers: [],
}
const trip = {
  id: 'trip-1', name: 'Goa', trip_members: [{ id: 'm1', name: 'Maya' }], trip_member_groups: [], expense_categories: [], fund_transactions: [],
  expenses: [{ id: 'e1', version: 3, ...fields }],
} as unknown as TripDetails
const entry = (operation: Operation, values: Partial<OutboxEntry> = {}): OutboxEntry =>
  ({ id: 'request-1', order: 1, userId: 'user-1', tripId: 'trip-1', operation, createdAt: '2026-12-27T10:00:00Z', status: 'pending', attempts: 0, ...values })
const edit = (title: string, expectedVersion = 3): Operation => ({ kind: 'expense.update', id: 'e1', fields: { ...fields, title }, expectedVersion })
const queue = () => ([...saved.values()] as OutboxEntry[]).sort((a, b) => a.order - b.order)

const client = new QueryClient()
await outbox.startOutbox(client)

beforeEach(async () => {
  saveUser({ id: 'user-1' } as never)
  await outbox.discardAll('user-1')
  saved.clear()
  send.mockReset().mockResolvedValue(undefined)
  client.setQueryData(['trips', 'trip-1'], structuredClone(trip))
  online(true)
})

describe('a photo in a private Safari window, which keeps bytes but no files', () => {
  it('is saved with its expense and sent as the same photo', async () => {
    online(false)
    writes.mockImplementationOnce(() => { throw new DOMException('Files are not supported', 'DataCloneError') })
    await outbox.submitOperation('trip-1', { kind: 'expense.create', id: 'e2', fields, receipt: { path: 'trip-1/a.jpg', file: new Blob(['bill'], { type: 'image/jpeg' }) } })
    expect(queue()[0]!.operation).toMatchObject({ receipt: { path: 'trip-1/a.jpg', file: { bytes: expect.anything(), type: 'image/jpeg' } } })
    online(true)
    await outbox.flushOutbox()
    const { file } = send.mock.calls[0]![0].operation.receipt
    expect([file instanceof Blob, file.type, file.size]).toEqual([true, 'image/jpeg', 4])
  })
  it('still says so when nothing can be saved', async () => {
    writes.mockImplementationOnce(() => { throw new Error('Storage is full') })
    await expect(outbox.submitOperation('trip-1', edit('Lunch'))).rejects.toThrow('Storage is full')
  })
})

describe('changes shown on top of the saved trip', () => {
  it('gives the same result when the server already has the change', () => {
    const changes: Operation[] = [
      { kind: 'expense.create', id: 'e2', fields }, { kind: 'fund', id: 'f1', action: 'ADD', memberId: 'm1', amountPaise: 500, note: '' },
      { kind: 'cash', id: 'c1', action: 'GIVE', memberId: 'm1', amountPaise: 500, note: '' }, { kind: 'expense.create', id: 'e3', fields: { ...fields, cash_member_id: 'm1' } },
      { kind: 'member.create', id: 'm2', name: 'Rohan' }, { kind: 'group.create', id: 'g1', name: 'Car', memberIds: ['m1'] }, { kind: 'group.create', id: 'g2', name: 'Veg', memberIds: [], amountPaise: 50000 }, { kind: 'expense.delete', id: 'e1', title: 'Dinner' },
    ]
    for (const operation of changes) {
      const once = applyOperation(trip, entry(operation))
      expect(applyOperation(once, entry(operation)), operation.kind).toEqual(once)
    }
  })
  it('keeps whose money paid when a change does not say', () => {
    const held = { ...trip, expenses: trip.expenses.map(expense => ({ ...expense, cash_member_id: 'm1' })) }
    expect(applyOperation(held, entry(edit('Late dinner'))).expenses[0]).toMatchObject({ title: 'Late dinner', cash_member_id: 'm1' })
    expect(applyOperation(held, entry({ kind: 'expense.update', id: 'e1', fields: { ...fields, cash_member_id: null } })).expenses[0]!.cash_member_id).toBeNull()
  })
  it('describes money given and taken back', () => {
    const cash = (action: 'GIVE' | 'RETURN') => entry({ kind: 'cash', id: 'c1', action, memberId: 'm1', amountPaise: 700000, note: '' })
    expect([describeOperation(cash('GIVE'), trip), describeOperation(cash('RETURN'), trip)]).toEqual(['Give ₹7,000 to Maya', 'Take back ₹7,000 from Maya'])
  })
  it('shows a sponsor who was added, renamed and made a normal member without internet', () => {
    const add: Operation = { kind: 'member.create', id: 'm2', name: 'ABC Traders', sponsorLabel: 'Sponsor' }
    const added = applyOperation(trip, entry(add))
    expect([describeOperation(entry(add), trip), added.trip_members[1]]).toEqual(['Add sponsor ABC Traders', expect.objectContaining({ name: 'ABC Traders', sponsor_label: 'Sponsor', pending: true })])
    const change = (sponsor_label: string | null) => applyOperation(added, entry({ kind: 'member.update', id: 'm2', changes: { name: 'ABC', sponsor_label } })).trip_members[1]
    expect([change('Food partner'), change(null)]).toEqual([expect.objectContaining({ name: 'ABC', sponsor_label: 'Food partner' }), expect.objectContaining({ sponsor_label: null })])
    expect(applyOperation(trip, entry({ kind: 'member.create', id: 'm3', name: 'Asha' })).trip_members[1]!.sponsor_label).toBeNull()
  })
  it('builds later edits on earlier ones and hides a change that needs attention', () => {
    const first = entry(edit('First')); const second = entry(edit('Second', 4), { id: 'request-2', order: 2 })
    expect(applyEntries(trip, [first, second]).expenses[0]).toMatchObject({ title: 'Second', version: 5, pending: true })
    expect(applyEntries(trip, [{ ...first, status: 'failed' }, second]).expenses[0]).toMatchObject({ title: 'Dinner', version: 3 })
  })
})

describe('an event made on this device', () => {
  const make: Operation = { kind: 'trip.create', id: 'trip-9', name: 'Picnic', eventKind: 'TRIP', currency: 'INR', perHeadPaise: null }
  const member: Operation = { kind: 'member.create', id: 'm9', name: 'Asha' }
  const inEvent = (operation: Operation, order: number, values: Partial<OutboxEntry> = {}) => entry(operation, { id: `r${order}`, order, tripId: 'trip-9', ...values })

  it('is shown with everything in it before the server knows it', () => {
    expect(localTrip(undefined, [inEvent(make, 1), inEvent(member, 2)], 'trip-9')).toMatchObject({ name: 'Picnic', pending: true, trip_members: [{ name: 'Asha' }], expenses: [] })
    expect(localTrip(undefined, [inEvent(member, 2)], 'trip-9')).toBeUndefined()
  })

  it('holds back only its own changes when the server refuses it, and still shows them', () => {
    const entries = [inEvent(make, 1, { status: 'failed' }), inEvent(member, 2), entry(edit('Late dinner'), { id: 'r3', order: 3 })]
    expect(activeEntries(entries).map(({ id }) => id)).toEqual(['r3'])
    expect(localTrip(undefined, entries, 'trip-9')!.trip_members).toHaveLength(1)
  })

  it('is sent before what is in it, and is dropped together with it', async () => {
    online(false)
    await outbox.submitOperation('trip-9', make)
    await outbox.submitOperation('trip-9', member)
    expect(send).not.toHaveBeenCalled()
    send.mockRejectedValueOnce(new SendError('Event limit reached', 'rejected'))
    online(true)
    await outbox.flushOutbox()
    expect(send.mock.calls.map(([sent]) => (sent as OutboxEntry).operation.kind)).toEqual(['trip.create'])
    await outbox.discardEntry(queue().find(({ status }) => status === 'failed')!)
    expect(queue()).toEqual([])
    expect(client.getQueryData(['trips', 'trip-9'])).toBeFalsy()
  })
})

describe('waiting changes', () => {
  it('keeps changes made offline and sends them once, in order', async () => {
    online(false)
    expect(await outbox.submitOperation('trip-1', { kind: 'member.create', id: 'm2', name: 'Rohan' })).toBe('waiting')
    expect(await outbox.submitOperation('trip-1', { kind: 'fund', id: 'f1', action: 'ADD', memberId: 'm2', amountPaise: 500, note: '' })).toBe('waiting')
    expect(send).not.toHaveBeenCalled()
    expect(queue()).toHaveLength(2)
    online(true)
    await Promise.all([outbox.flushOutbox(), outbox.flushOutbox(), outbox.flushOutbox()])
    expect(send.mock.calls.map(([sent]) => sent.operation.kind)).toEqual(['member.create', 'fund'])
    expect(queue()).toHaveLength(0)
    expect(client.getQueryData<TripDetails>(['trips', 'trip-1'])?.trip_members).toHaveLength(2)
  })
  it('repeats the same request when the reply is lost', async () => {
    send.mockRejectedValueOnce(new SendError('Failed to fetch', 'later', false, true))
    expect(await outbox.submitOperation('trip-1', { kind: 'expense.create', id: 'e2', fields })).toBe('waiting')
    await outbox.flushOutbox()
    expect(send).toHaveBeenCalledTimes(2)
    expect(send.mock.calls[1]![0].id).toBe(send.mock.calls[0]![0].id)
    expect(queue()).toHaveLength(0)
  })
  it('mentions waiting changes only when they really do not get through', async () => {
    vi.useFakeTimers()
    try {
      const lost = () => new SendError('Failed to fetch', 'later', false, true)
      const { result: delayed } = renderHook(() => outbox.useSaveDelayed())
      const add = (id: string) => outbox.submitOperation('trip-1', { kind: 'expense.create', id, fields })
      send.mockRejectedValueOnce(lost())
      expect(await add('e2')).toBe('waiting')
      await act(() => vi.advanceTimersByTimeAsync(3000))
      expect([queue().length, delayed.current]).toEqual([0, false])

      send.mockRejectedValueOnce(lost()).mockRejectedValueOnce(lost())
      await add('e3')
      expect(delayed.current).toBe(false)
      await act(() => vi.advanceTimersByTimeAsync(3000))
      expect([queue().length, delayed.current]).toEqual([1, true])
      await act(() => outbox.flushOutbox())
      expect([queue().length, delayed.current]).toEqual([0, false])

      let reply = () => {}
      send.mockReturnValueOnce(new Promise<void>(resolve => { reply = resolve }))
      const slow = add('e4')
      await act(() => vi.advanceTimersByTimeAsync(9000))
      expect(delayed.current).toBe(false)
      await act(() => vi.advanceTimersByTimeAsync(1000))
      expect([await slow, delayed.current]).toEqual(['waiting', true])
      await act(async () => { reply(); await vi.advanceTimersByTimeAsync(0) })
      expect([queue().length, delayed.current]).toEqual([0, false])
    } finally { vi.useRealTimers() }
  })
  it('does not keep the person waiting for the server, and holds a refused change for them', async () => {
    let refuse = (_error: Error) => {}
    send.mockReturnValueOnce(new Promise((_resolve, reject) => { refuse = reject }))
    expect(await outbox.submitOperation('trip-1', { kind: 'expense.create', id: 'e2', fields })).toBe('waiting')
    expect(queue()).toMatchObject([{ status: 'pending' }])
    refuse(new SendError('Category must belong to this trip', 'rejected'))
    await outbox.flushOutbox()
    expect(queue()).toMatchObject([{ status: 'failed', error: 'Category must belong to this trip' }])
  })
  it('waits when the answer matters, or when asked to', async () => {
    const answered = async (operation: Operation, wait?: boolean) => {
      let reply = () => {}; let done = false
      send.mockReturnValueOnce(new Promise<void>(resolve => { reply = resolve }))
      const saving = outbox.submitOperation('trip-1', operation, wait).then(() => { done = true })
      await vi.waitFor(() => expect(send).toHaveBeenCalled())
      const early = done
      reply(); await saving; await outbox.flushOutbox(); send.mockClear()
      return !early
    }
    const money = { kind: 'fund', id: 'f1', memberId: 'm1', amountPaise: 500, note: '' } as const
    expect(await answered({ ...money, action: 'ADD' })).toBe(false)
    expect(await answered({ kind: 'member.create', id: 'm2', name: 'Rohan' })).toBe(false)
    expect(await answered(edit('Quick'))).toBe(false)
    expect(await answered(edit('One of many'), true)).toBe(true)
    expect(await answered({ ...money, action: 'REMOVE' })).toBe(true)
    expect(await answered({ kind: 'expense.delete', id: 'e1', title: 'Dinner' })).toBe(true)
  })
  it('reports a refused change to the open form and does not keep it', async () => {
    const shown: string[] = []
    const { unmount } = renderHook(() => { shown.push(...outbox.useOutbox().map(({ status }) => status)) })
    send.mockRejectedValueOnce(new SendError('Insufficient funds in trip wallet', 'rejected'))
    await expect(outbox.submitOperation('trip-1', { kind: 'fund', id: 'f1', action: 'REMOVE', memberId: 'm1', amountPaise: 500, note: '' })).rejects.toThrow('Insufficient funds')
    expect(queue()).toHaveLength(0)
    // Not even for a moment, or the app would say that a change needs attention.
    expect(new Set(shown)).toEqual(new Set(['pending']))
    unmount()
  })
  it('saves many changes in one step, sends different expenses at the same time, and says what became of each', async () => {
    const many = Array.from({ length: 20 }, (_, index) => ({ id: `many-${index}`, version: 1, ...fields }))
    client.setQueryData(['trips', 'trip-1'], { ...structuredClone(trip), expenses: many })
    writes.mockClear()
    let busy = 0; let most = 0
    send.mockImplementation(async ({ operation }: OutboxEntry) => {
      most = Math.max(most, ++busy)
      await new Promise(resolve => setTimeout(resolve))
      busy--
      if (operation.id === 'many-7') throw new SendError('Changed', 'rejected', true)
    })
    const results = await outbox.submitOperations('trip-1', many.map(({ id }) => ({ kind: 'expense.update', id, fields: { ...fields, title: 'Changed' }, expectedVersion: 1 })), true)
    expect(results.map(result => result instanceof Error ? result.message : result)).toEqual(many.map(({ id }) => id === 'many-7' ? 'Changed' : 'sent'))
    expect(most).toBe(6)
    expect(writes).toHaveBeenCalledTimes(1)
    expect(queue()).toHaveLength(0)
    expect(client.getQueryData<TripDetails>(['trips', 'trip-1'])!.expenses.map(({ title, version }) => `${title} ${version}`)).toEqual(many.map(({ id }) => id === 'many-7' ? 'Dinner 1' : 'Changed 2'))
  })
  it('never sends changes that may depend on each other at the same time', async () => {
    const order: string[] = []
    send.mockImplementation(async ({ operation }: OutboxEntry) => {
      order.push(`start ${operation.id}`)
      await new Promise(resolve => setTimeout(resolve))
      order.push(`end ${operation.id}`)
    })
    await outbox.submitOperations('trip-1', [{ kind: 'member.update', id: 'm1', changes: { status: 'INACTIVE' } }, edit('First'), edit('Second', 4), { kind: 'expense.update', id: 'e2', fields }], true)
    expect(order).toEqual(['start m1', 'end m1', 'start e1', 'end e1', 'start e1', 'start e2', 'end e1', 'end e2'])
  })
  it('tries only what got no answer again', async () => {
    send.mockImplementation(async ({ operation }: OutboxEntry) => { if (operation.id === 'e2') throw new SendError('Failed to fetch', 'later', false, true) })
    await outbox.submitOperations('trip-1', [edit('First'), { kind: 'expense.update', id: 'e2', fields }], true)
    expect(queue().map(({ operation, status }) => [operation.id, status])).toEqual([['e2', 'pending']])
    send.mockReset().mockResolvedValue(undefined)
    await outbox.flushOutbox()
    expect(send).toHaveBeenCalledTimes(1)
    expect(queue()).toHaveLength(0)
  })
  it('holds a conflict, sends unrelated changes, then keeps mine', async () => {
    online(false)
    await outbox.submitOperation('trip-1', edit('Mine'))
    await outbox.submitOperation('trip-1', edit('Mine again', 4))
    await outbox.submitOperation('trip-1', { kind: 'member.create', id: 'm2', name: 'Rohan' })
    online(true)
    send.mockRejectedValueOnce(new SendError('Changed', 'rejected', true))
    await outbox.flushOutbox()
    expect(queue().map(item => [item.operation.kind, item.status])).toEqual([['expense.update', 'failed'], ['expense.update', 'pending']])
    await outbox.retryEntry(queue()[0]!)
    const sent = send.mock.calls.slice(-2).map(([item]) => item.operation)
    expect(sent.map(item => [item.fields.title, item.expectedVersion])).toEqual([['Mine', undefined], ['Mine again', undefined]])
    expect(queue()).toHaveLength(0)
  })
  it('discards a conflict together with the edits built on it', async () => {
    online(false)
    await outbox.submitOperation('trip-1', edit('Mine'))
    await outbox.submitOperation('trip-1', edit('Mine again', 4))
    online(true)
    send.mockRejectedValueOnce(new SendError('Changed', 'rejected', true))
    await outbox.flushOutbox()
    await outbox.discardEntry(queue()[0]!)
    expect(queue()).toHaveLength(0)
    expect(send).toHaveBeenCalledTimes(1)
  })
  it('never sends one person\'s changes as another', async () => {
    online(false)
    await outbox.submitOperation('trip-1', edit('Mine'))
    online(true)
    saveUser({ id: 'user-2' } as never)
    await outbox.flushOutbox()
    expect(send).not.toHaveBeenCalled()
    expect(queue()).toHaveLength(1)
  })
  it('separates connection problems from refusals', () => {
    expect(toSendError({ message: 'TypeError: Failed to fetch' }, 0)).toMatchObject({ outcome: 'later', offline: true })
    expect(toSendError({ message: 'TimeoutError: signal timed out' }, 0)).toMatchObject({ outcome: 'later', offline: true })
    expect(toSendError({ message: 'JWT expired' }, 401)).toMatchObject({ outcome: 'later', offline: true })
    expect(toSendError({ message: 'Unavailable' }, 503)).toMatchObject({ outcome: 'later', offline: false })
    expect(toSendError({ message: 'Changed', code: '40001' }, 500)).toMatchObject({ outcome: 'rejected', conflict: true })
    expect(toSendError({ message: 'Bad split', code: 'P0001' }, 400)).toMatchObject({ outcome: 'rejected', conflict: false })
  })
})

describe('taking a deletion back', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })
  const remove = (id = 'e1'): Operation => ({ kind: 'expense.delete', id, title: 'Dinner', expectedVersion: 3 })
  const later = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  const kinds = () => send.mock.calls.map(([sent]) => sent.operation.kind)

  it('sends nothing when it is taken back in time', async () => {
    const undo = await outbox.submitWithUndo('trip-1', [remove(), remove('e2')])
    expect(queue()).toHaveLength(2)
    expect(applyEntries(trip, queue()).expenses).toEqual([])
    await later(5000)
    expect(await undo()).toBe(true)
    await later(20_000)
    expect(queue()).toEqual([])
    expect(send).not.toHaveBeenCalled()
  })
  it('sends it once after that, and then says it is too late', async () => {
    const undo = await outbox.submitWithUndo('trip-1', [remove()])
    await later(6500)
    expect(send).not.toHaveBeenCalled()
    await later(1000)
    expect(kinds()).toEqual(['expense.delete'])
    expect(await undo()).toBe(false)
    expect(queue()).toEqual([])
  })
  it('can be taken back without internet, however long ago it was', async () => {
    online(false)
    const undo = await outbox.submitWithUndo('trip-1', [remove()])
    await later(60_000)
    expect(await undo()).toBe(true)
    online(true)
    await outbox.flushOutbox()
    expect(send).not.toHaveBeenCalled()
  })
  it('is sent at once, and first, when something else is changed', async () => {
    const undo = await outbox.submitWithUndo('trip-1', [remove()])
    await outbox.submitOperation('trip-1', { kind: 'member.create', id: 'm2', name: 'Rohan' })
    await later(0)
    expect(kinds()).toEqual(['expense.delete', 'member.create'])
    expect(await undo()).toBe(false)
  })
  it('is sent at once when something else is deleted, which can then be taken back', async () => {
    const first = await outbox.submitWithUndo('trip-1', [remove()])
    const second = await outbox.submitWithUndo('trip-1', [remove('e2')])
    await later(0)
    expect(send.mock.calls.map(([sent]) => sent.operation.id)).toEqual(['e1'])
    expect([await first(), await second()]).toEqual([false, true])
  })
  it('is still sent after the app was closed in between', async () => {
    saved.set('left', entry(remove(), { id: 'left', sendAfter: Date.now() + 4000 }))
    await outbox.flushOutbox()
    expect(send).not.toHaveBeenCalled()
    await later(4100)
    expect(kinds()).toEqual(['expense.delete'])
  })
  it('is not held for hours when the clock was turned back', async () => {
    saved.set('left', entry(remove(), { id: 'left', sendAfter: Date.now() + 3_600_000 }))
    await outbox.flushOutbox()
    expect(kinds()).toEqual(['expense.delete'])
  })
})

describe('sending while the app is closed', () => {
  const signedIn = (id = 'user-1') => ({ auth: { getSession: async () => ({ data: { session: { user: { id } } }, error: null }) } }) as unknown as SupabaseClient
  const add = (id: string, order: number, values: Partial<OutboxEntry> = {}) => saved.set(`request-${id}`, entry({ kind: 'expense.create', id, fields }, { id: `request-${id}`, order, ...values }))

  it('sends in order and leaves the changes marked, so the app can add them to its saved copy', async () => {
    add('e3', 2); add('e2', 1)
    await sendWhileClosed(signedIn())
    expect(send.mock.calls.map(([sent]) => sent.operation.id)).toEqual(['e2', 'e3'])
    expect(queue().map(item => item.status)).toEqual(['sent', 'sent'])
    // Until then the page shows them like any other change.
    expect(applyEntries(trip, queue()).expenses.map(expense => expense.id)).toEqual(['e1', 'e2', 'e3'])

    // The app opens without internet: nothing is sent again, and nothing is missing.
    online(false)
    send.mockClear()
    await outbox.flushOutbox()
    expect(send).not.toHaveBeenCalled()
    expect(queue()).toEqual([])
    expect(client.getQueryData<TripDetails>(['trips', 'trip-1'])?.expenses.map(expense => expense.id)).toEqual(['e1', 'e2', 'e3'])
  })
  it('sends only what belongs to the person who is signed in', async () => {
    add('e2', 1, { userId: 'user-2' }); add('e3', 2)
    await sendWhileClosed(signedIn())
    expect(queue().map(item => [item.operation.id, item.status])).toEqual([['e2', 'pending'], ['e3', 'sent']])
  })
  it('asks to be called again when there is no answer, and keeps the order', async () => {
    add('e2', 1); add('e3', 2)
    send.mockRejectedValueOnce(new SendError('Failed to fetch', 'later', false, true))
    await expect(sendWhileClosed(signedIn())).rejects.toThrow()
    expect(send).toHaveBeenCalledTimes(1)
    expect(queue().map(item => item.status)).toEqual(['pending', 'pending'])
  })
  it('keeps a refused change for the person to decide, and sends the rest', async () => {
    add('e2', 1); add('e3', 2)
    send.mockRejectedValueOnce(new SendError('Category must belong to this trip', 'rejected'))
    await sendWhileClosed(signedIn())
    expect(queue()).toMatchObject([{ status: 'failed', error: 'Category must belong to this trip' }, { status: 'sent' }])
  })
  it('does nothing after signing out, and tries again later when the login could not be renewed', async () => {
    add('e2', 1)
    const answer = (error: unknown) => ({ auth: { getSession: async () => ({ data: { session: null }, error }) } }) as unknown as SupabaseClient
    await sendWhileClosed(answer(null))
    await expect(sendWhileClosed(answer(new AuthRetryableFetchError('Failed to fetch', 0)))).rejects.toThrow()
    expect(send).not.toHaveBeenCalled()
    expect(queue()).toMatchObject([{ status: 'pending' }])
  })
  it('waits until a deletion can no longer be taken back', async () => {
    vi.useFakeTimers()
    try {
      saved.set('left', entry({ kind: 'expense.delete', id: 'e1', title: 'Dinner' }, { id: 'left', sendAfter: Date.now() + 4000 }))
      const sending = sendWhileClosed(signedIn())
      await vi.advanceTimersByTimeAsync(3900)
      expect(send).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(300)
      await sending
      expect(send).toHaveBeenCalledOnce()
    } finally { vi.useRealTimers() }
  })
})
