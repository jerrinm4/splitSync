import { useMemo, useSyncExternalStore } from 'react'
import type { QueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import type { Trip, TripDetails, UpiSettings } from '@/types/trip'
import { activeEntries, applyOperation, creationOf, isHeld, needsAnswer, newTrip, relatedEntries, UNDO_MS, type Operation, type OutboxEntry } from './operations'
import { attempt, deleteEntries, OUTBOX, readEntries, writeEntries } from './queue'
import { lastUserId } from './session'

const REPLY_WAIT_MS = 10_000
const QUICK_RETRY_MS = 3_000
const RETRY_EVERY_MS = 30_000
/** How many different expenses are sent at the same time. The server is far away, so one after another takes long. */
const TOGETHER = 6

/** Changes that an open form waits for, with the reason once one is refused. The form says it, so they never show up as something that needs attention. */
const asking = new Map<string, Error | undefined>()

const listeners = new Set<() => void>()
const channel = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(OUTBOX)
let entries: OutboxEntry[] = []
let queryClient: QueryClient | undefined
let running: Promise<void> | undefined
let ready = false
/** Online, but the latest changes are not getting through. A normal save, or one that works on the second try, is not worth a message. */
let delayed = false
let misses = 0
let quickRetry: ReturnType<typeof setTimeout> | undefined
// Some private windows block storage. Online saving must still work there.
let storageWorks = typeof indexedDB !== 'undefined'
let holdTimer: ReturnType<typeof setTimeout> | undefined
let worker: SyncRegistration | undefined

function show(next: OutboxEntry[]) {
  entries = next
  listeners.forEach(listener => listener())
}

async function readAll() {
  if (!storageWorks) return
  try {
    show(await readEntries())
  } catch (error) {
    storageWorks = false
    console.error('Offline storage is unavailable', error)
  }
}

/** Every save redraws the page, so changes that belong together are saved together. */
async function save(...changed: OutboxEntry[]) {
  if (!changed.length) return
  if (storageWorks) await writeEntries(changed)
  else if (!navigator.onLine) throw new Error('This browser does not allow saving offline. Reconnect and try again.')
  const ids = new Set(changed.map(entry => entry.id))
  show([...entries.filter(entry => !ids.has(entry.id)), ...changed].sort((a, b) => a.order - b.order))
  channel?.postMessage('changed')
}

async function remove(ids: string[]) {
  if (!ids.length) return
  if (storageWorks) await deleteEntries(ids)
  const gone = new Set(ids)
  show(entries.filter(entry => !gone.has(entry.id)))
  channel?.postMessage('changed')
}

const mine = () => {
  const userId = lastUserId()
  return entries.filter(entry => entry.userId === userId)
}

const refreshTimers = new Map<string, ReturnType<typeof setTimeout>>()
/** Reloads a trip from the server once, even after a run of many changes. */
function refresh(tripId: string) {
  clearTimeout(refreshTimers.get(tripId))
  refreshTimers.set(tripId, setTimeout(() => {
    refreshTimers.delete(tripId)
    void queryClient?.invalidateQueries({ queryKey: ['trips'], exact: true })
    for (const key of ['trips', 'audit_logs', 'trip-upi']) void queryClient?.invalidateQueries({ queryKey: [key, tripId] })
  }, 300))
}

/** Moves sent changes into the saved server data, so they stay visible until the next refresh. */
async function settle(sent: OutboxEntry[]) {
  for (const tripId of new Set(sent.map(entry => entry.tripId))) {
    const own = sent.filter(entry => entry.tripId === tripId)
    // A reload that began before these changes were sent would bring back the old values.
    for (const queryKey of [['trips'], ['trips', tripId], ['trip-upi', tripId]]) {
      if (queryClient?.getQueryData(queryKey)) await queryClient.cancelQueries({ queryKey, exact: true })
    }
    const creation = creationOf(own, tripId)
    if (creation) {
      const trip = newTrip(creation)!
      queryClient?.setQueryData<TripDetails | null>(['trips', tripId], saved => saved ?? trip)
      queryClient?.setQueryData<Trip[]>(['trips'], trips => trips?.some(item => item.id === tripId) ? trips : [trip, ...(trips || [])])
    }
    queryClient?.setQueryData<TripDetails | null>(['trips', tripId], trip => trip && own.reduce((result, entry) => applyOperation(result, entry, false), trip))
    for (const { operation } of own) {
      if (operation.kind === 'trip.update') {
        queryClient?.setQueryData<Trip[]>(['trips'], trips => trips?.map(trip => trip.id === tripId ? { ...trip, ...operation.changes } : trip))
      }
      if (operation.kind === 'upi.save') {
        queryClient?.setQueryData<UpiSettings | null>(['trip-upi', tripId], current => ({
          ...operation.values,
          trip_id: tripId,
          pay_token: operation.values.pay_token ?? current?.pay_token,
        }))
      }
    }
  }
  await remove(sent.map(entry => entry.id))
}

function setDelayed(value: boolean) {
  if (!value) { misses = 0; clearTimeout(quickRetry) }
  if (delayed === value) return
  delayed = value
  listeners.forEach(listener => listener())
}

/** The first miss is tried again quietly; phones often lose one request when they change network. */
function missed() {
  misses += 1
  sendWhenClosed()
  if (misses > 1) setDelayed(true)
  else quickRetry = setTimeout(flushSoon, QUICK_RETRY_MS)
}

async function watchSlow<T>(work: Promise<T>): Promise<T> {
  const timer = setTimeout(() => setDelayed(true), REPLY_WAIT_MS)
  try { return await work } finally { clearTimeout(timer) }
}

const flushSoon = () => { flushOutbox().catch(error => console.error('Sync failed', error)) }

/** What the service worker sent while the app was closed only has to be added to the saved copy. */
async function settleSent() {
  const sent = mine().filter(entry => entry.status === 'sent')
  await settle(sent)
  for (const { tripId } of sent) refresh(tripId)
}

const onOneExpense = ({ operation: { kind } }: OutboxEntry) => kind === 'expense.update' || kind === 'expense.delete'
/** The next change, together with the ones right behind it when they are about other expenses. Everything else goes one by one, because it may depend on what was before. */
function nextToSend(waiting: OutboxEntry[]) {
  const expenses = new Set<string>()
  const end = waiting.findIndex((entry, index) => {
    if (index && (index === TOGETHER || isHeld(entry) || !onOneExpense(entry) || !onOneExpense(waiting[0]!) || expenses.has(entry.operation.id))) return true
    expenses.add(entry.operation.id)
    return false
  })
  return end < 0 ? waiting : waiting.slice(0, end)
}

async function sendAll() {
  await readAll()
  await settleSent()
  if (!activeEntries(mine()).length) return setDelayed(false)
  if (!navigator.onLine) return
  const { data: { session } } = await watchSlow(supabase.auth.getSession())
  if (!session || session.user.id !== lastUserId()) return missed()
  const touched = new Set<string>()
  try {
    for (;;) {
      const waiting = activeEntries(mine())
      const first = waiting[0]
      if (!first) return
      // Later changes wait behind one that can still be undone, because they may depend on it.
      if (isHeld(first)) {
        clearTimeout(holdTimer)
        holdTimer = setTimeout(flushSoon, first.sendAfter! - Date.now() + 50)
        return
      }
      const batch = nextToSend(waiting)
      const results = await watchSlow(Promise.all(batch.map(entry => attempt(entry, supabase))))
      for (const { status, tripId } of results) if (status !== 'pending') touched.add(tripId)
      await settle(batch.filter((_, index) => results[index]!.status === 'sent'))
      const refused = results.filter(({ status }) => status === 'failed')
      const answers = refused.filter(({ id }) => asking.has(id))
      for (const { id, error } of answers) asking.set(id, new Error(error))
      await remove(answers.map(({ id }) => id))
      await save(...refused.filter(entry => !answers.includes(entry)), ...results.filter(({ status, attempts }, index) => status === 'pending' && attempts !== batch[index]!.attempts))
      if (results.some(({ status }) => status === 'pending')) return missed()
      setDelayed(false)
    }
  } finally { touched.forEach(refresh) }
}

/** Sends waiting changes in order. A browser-wide lock keeps two open tabs from sending the same one. */
export async function flushOutbox(): Promise<void> {
  // A change saved during a running pass may have been missed by it, so look once more afterwards.
  while (running) await running.catch(() => undefined)
  running = (navigator.locks ? navigator.locks.request(OUTBOX, sendAll) : sendAll()).then(() => undefined).finally(() => { running = undefined })
  return running
}

const newEntries = (tripId: string, operations: Operation[], sendAfter?: number): OutboxEntry[] => {
  const userId = lastUserId()
  if (!userId) throw new Error('Sign in again to save this change.')
  const order = Math.max(Date.now(), (entries.at(-1)?.order ?? 0) + 1)
  return operations.map((operation, index) => ({
    id: crypto.randomUUID(), order: order + index, userId, tripId, operation,
    createdAt: new Date().toISOString(), ...(sendAfter && { sendAfter }), status: 'pending', attempts: 0,
  }))
}

interface SyncRegistration extends ServiceWorkerRegistration { /** Chrome and Edge only, so TypeScript leaves it out. */ sync?: { register(tag: string): Promise<void> } }
/** Asks the browser to wake the service worker (src/sw.ts) when there is internet, also after the app is closed. Where that is not possible, changes are sent the next time the app opens. */
function sendWhenClosed() {
  if (!storageWorks || !activeEntries(mine()).length) return
  // Asked at every save, because a page that is closed at once has no time for it anymore. Nothing may be waited for before this call.
  worker?.sync?.register(OUTBOX).catch(() => { /* Turned off by the person or the browser. */ })
}

/** The next change takes the place of the Undo button, so what could be undone is sent now and holds up nothing. */
async function release() {
  await save(...mine().filter(entry => isHeld(entry)).map(entry => ({ ...entry, sendAfter: undefined })))
}

/**
 * Deletes on this device at once, and on the server a few seconds later. The result takes it back: false means it was too late.
 * When the app is closed before that, the service worker sends it, or the app does the next time.
 */
export async function submitWithUndo(tripId: string, operations: Operation[]): Promise<() => Promise<boolean>> {
  await release()
  // Without storage it would be lost when the page closes, so it is sent right away.
  const sendAfter = storageWorks ? Date.now() + UNDO_MS : undefined
  const added = newEntries(tripId, operations, sendAfter)
  const ids = added.map(entry => entry.id)
  await save(...added)
  sendWhenClosed()
  flushSoon()
  return async () => {
    const waiting = entries.filter(entry => ids.includes(entry.id) && entry.status !== 'sent')
    // Offline nothing has left this device yet, however long ago it was.
    if (waiting.length !== ids.length || (navigator.onLine && !waiting.every(entry => isHeld(entry)))) return false
    await remove(ids)
    void flushOutbox()
    return true
  }
}

/**
 * Saves changes on this device, then sends them. The server is far away, so most changes do not keep the person waiting:
 * a refusal shows up as a message and in the sync button. With `wait` this resolves once they are sent, or safely waiting after 10 seconds.
 * The result says for each change what became of it. An error is the reason why the server refused it; that change is dropped.
 */
export async function submitOperations(tripId: string, operations: Operation[], wait = operations.some(needsAnswer)): Promise<('sent' | 'waiting' | Error)[]> {
  const added = newEntries(tripId, operations)
  if (wait) for (const { id } of added) asking.set(id, undefined)
  try {
    await save(...added)
    await release()
    sendWhenClosed()
    if (!navigator.onLine) return added.map(() => 'waiting')
    const sending = flushOutbox().catch(error => { console.error('Sync failed', error) })
    // Without storage the changes live only in this page, so do not say they are saved too early.
    if (!wait && storageWorks) return added.map(() => 'waiting')
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([
      sending,
      new Promise<void>(resolve => { timer = setTimeout(resolve, REPLY_WAIT_MS) }),
    ])
    clearTimeout(timer)
    const left = new Map(entries.map(entry => [entry.id, entry]))
    // Another tab may have sent it. That one does not know that a form waits here.
    const refusedElsewhere = added.filter(({ id }) => left.get(id)?.status === 'failed')
    for (const { id } of refusedElsewhere) asking.set(id, new Error(left.get(id)!.error))
    await remove(refusedElsewhere.map(({ id }) => id))
    return added.map(({ id }) => asking.get(id) ?? (left.has(id) ? 'waiting' : 'sent'))
  } finally {
    for (const { id } of added) asking.delete(id)
  }
}

/** The same for one change. Throws when the server refuses it. */
export async function submitOperation(tripId: string, operation: Operation, wait?: boolean): Promise<'sent' | 'waiting'> {
  const [result] = await submitOperations(tripId, [operation], wait)
  if (result instanceof Error) throw result
  return result!
}

/** Tries again. For a conflict, this version and later edits to the same item replace the other person's. */
export async function retryEntry(entry: OutboxEntry) {
  await save(...(entry.conflict ? relatedEntries(entries, entry) : [entry]).map(item => ({
    ...item, operation: entry.conflict && 'expectedVersion' in item.operation ? { ...item.operation, expectedVersion: undefined } : item.operation,
    status: 'pending' as const, attempts: 0, error: undefined, conflict: undefined,
  })))
  await flushOutbox()
}

/** Drops this change and any later ones that were built on it. For an event that is not made yet, that is everything in it. */
export async function discardEntry(entry: OutboxEntry) {
  await remove(relatedEntries(entries, entry).map(item => item.id))
  refresh(entry.tripId)
  await flushOutbox()
}

/** Removes an event that exists only on this device. Returns false when the server has it, and then it must be deleted there. */
export async function discardUnsentTrip(tripId: string): Promise<boolean> {
  // It may be on its way right now, so wait for that answer first.
  while (running && creationOf(entries, tripId)) await running.catch(() => undefined)
  if (!creationOf(entries, tripId)) return false
  await discardForTrip(tripId)
  return true
}

export const discardAll = (userId: string) => remove(entries.filter(entry => entry.userId === userId).map(entry => entry.id))

export const discardForTrip = (tripId: string) => remove(entries.filter(entry => entry.tripId === tripId).map(entry => entry.id))

/** `restored` is when the saved copy of the events is loaded. Changes that were sent while the app was closed are added to it. */
export async function startOutbox(client: QueryClient, restored?: Promise<void>) {
  queryClient = client
  void navigator.serviceWorker?.ready.then(registration => { worker = registration })
  window.addEventListener('online', flushSoon)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') flushSoon(); else sendWhenClosed() })
  channel?.addEventListener('message', () => { void readAll().then(() => { if (mine().some(entry => entry.status === 'sent')) flushSoon() }) })
  setInterval(() => { if (navigator.onLine && activeEntries(mine()).length) flushSoon() }, RETRY_EVERY_MS)
  await Promise.all([readAll(), restored])
  await settleSent()
  supabase.auth.onAuthStateChange((_event, session) => { if (session) setTimeout(flushSoon) })
  ready = true
  show(entries)
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
/** This person's changes that are not on the server yet, oldest first. */
export function useOutbox() {
  const all = useSyncExternalStore(subscribe, () => entries, () => entries)
  return useMemo(() => all.filter(entry => entry.userId === lastUserId()), [all])
}
/** True when waiting changes are worth mentioning although there is internet. */
export const useSaveDelayed = () => useSyncExternalStore(subscribe, () => delayed, () => delayed)
export const useOutboxReady = () => useSyncExternalStore(subscribe, () => ready, () => ready)

export function pendingReceipt(path: string): Blob | undefined {
  for (const { operation } of entries) if ('receipt' in operation && operation.receipt?.path === path) return operation.receipt.file
  return undefined
}
