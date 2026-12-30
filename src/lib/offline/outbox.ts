import { useMemo, useSyncExternalStore } from 'react'
import { createStore, del, set, values } from 'idb-keyval'
import type { QueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import type { Trip, TripDetails, UpiSettings } from '@/types/trip'
import { activeEntries, applyOperation, creationOf, needsAnswer, newTrip, relatedEntries, type Operation, type OutboxEntry } from './operations'
import { SendError, sendOperation } from './send'
import { lastUserId } from './session'

const REPLY_WAIT_MS = 10_000
const QUICK_RETRY_MS = 3_000
const MAX_SERVER_FAILURES = 5
const RETRY_EVERY_MS = 30_000

const listeners = new Set<() => void>()
const channel = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel('splitsync-outbox')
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
let openedStore: ReturnType<typeof createStore> | undefined
const store = () => openedStore ??= createStore('splitsync-outbox', 'entries')

function show(next: OutboxEntry[]) {
  entries = next
  listeners.forEach(listener => listener())
}

async function readAll() {
  if (!storageWorks) return
  try {
    const saved = await values<OutboxEntry>(store())
    show(saved.sort((a, b) => a.order - b.order))
  } catch (error) {
    storageWorks = false
    console.error('Offline storage is unavailable', error)
  }
}

async function save(entry: OutboxEntry) {
  if (storageWorks) await set(entry.id, entry, store())
  else if (!navigator.onLine) throw new Error('This browser does not allow saving offline. Reconnect and try again.')
  show([...entries.filter(item => item.id !== entry.id), entry].sort((a, b) => a.order - b.order))
  channel?.postMessage('changed')
}

async function remove(ids: string[]) {
  if (storageWorks) for (const id of ids) await del(id, store())
  show(entries.filter(entry => !ids.includes(entry.id)))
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

/** Moves a sent change into the saved server data, so it stays visible until the next refresh. */
async function settle(entry: OutboxEntry) {
  const { tripId, operation } = entry
  // A reload that began before this change was sent would bring back the old values.
  for (const queryKey of [['trips'], ['trips', tripId], ['trip-upi', tripId]]) {
    if (queryClient?.getQueryData(queryKey)) await queryClient.cancelQueries({ queryKey, exact: true })
  }
  if (operation.kind === 'trip.create') {
    const trip = newTrip(entry)!
    queryClient?.setQueryData<TripDetails | null>(['trips', tripId], saved => saved ?? trip)
    queryClient?.setQueryData<Trip[]>(['trips'], trips => trips?.some(item => item.id === tripId) ? trips : [trip, ...(trips || [])])
  }
  queryClient?.setQueryData<TripDetails | null>(['trips', tripId], trip => trip && applyOperation(trip, entry, false))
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
  await remove([entry.id])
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
  if (misses > 1) setDelayed(true)
  else quickRetry = setTimeout(() => { flushOutbox().catch(error => console.error('Sync failed', error)) }, QUICK_RETRY_MS)
}

async function watchSlow<T>(work: Promise<T>): Promise<T> {
  const timer = setTimeout(() => setDelayed(true), REPLY_WAIT_MS)
  try { return await work } finally { clearTimeout(timer) }
}

async function sendAll() {
  await readAll()
  if (!activeEntries(mine()).length) return setDelayed(false)
  if (!navigator.onLine) return
  const { data: { session } } = await watchSlow(supabase.auth.getSession())
  if (!session || session.user.id !== lastUserId()) return missed()
  const touched = new Set<string>()
  try {
    for (;;) {
      const entry = activeEntries(mine())[0]
      if (!entry) return
      try {
        await watchSlow(sendOperation(entry))
        await settle(entry)
        touched.add(entry.tripId)
        setDelayed(false)
      } catch (error) {
        const failure = error instanceof SendError ? error : new SendError(error instanceof Error ? error.message : 'The change could not be saved.', 'later', false, true)
        const attempts = entry.attempts + (failure.offline ? 0 : 1)
        if (failure.outcome === 'later' && attempts < MAX_SERVER_FAILURES) {
          if (attempts !== entry.attempts) await save({ ...entry, attempts })
          return missed()
        }
        await save({ ...entry, attempts, status: 'failed', error: failure.message, conflict: failure.conflict })
        touched.add(entry.tripId)
        setDelayed(false)
      }
    }
  } finally { touched.forEach(refresh) }
}

/** Sends waiting changes in order. A browser-wide lock keeps two open tabs from sending the same one. */
export async function flushOutbox(): Promise<void> {
  // A change saved during a running pass may have been missed by it, so look once more afterwards.
  while (running) await running.catch(() => undefined)
  running = (navigator.locks ? navigator.locks.request('splitsync-outbox', sendAll) : sendAll()).then(() => undefined).finally(() => { running = undefined })
  return running
}

/**
 * Saves a change on this device, then sends it. The server is far away, so most changes do not keep the person waiting:
 * a refusal shows up in SyncStatus. With `wait` this resolves once the change is sent, or safely waiting after 10 seconds, and throws if it is refused.
 */
export async function submitOperation(tripId: string, operation: Operation, wait = needsAnswer(operation)): Promise<'sent' | 'waiting'> {
  const userId = lastUserId()
  if (!userId) throw new Error('Sign in again to save this change.')
  const entry: OutboxEntry = {
    id: crypto.randomUUID(), order: Math.max(Date.now(), (entries.at(-1)?.order ?? 0) + 1), userId, tripId, operation,
    createdAt: new Date().toISOString(), status: 'pending', attempts: 0,
  }
  await save(entry)
  if (!navigator.onLine) return 'waiting'
  const sending = flushOutbox().catch(error => { console.error('Sync failed', error) })
  // Without storage the change lives only in this page, so do not say it is saved too early.
  if (!wait && storageWorks) return 'waiting'
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([
    sending,
    new Promise<void>(resolve => { timer = setTimeout(resolve, REPLY_WAIT_MS) }),
  ])
  clearTimeout(timer)
  const current = entries.find(item => item.id === entry.id)
  if (current?.status === 'failed') {
    await remove([entry.id])
    throw new Error(current.error)
  }
  return current ? 'waiting' : 'sent'
}

/** Tries again. For a conflict, this version and later edits to the same item replace the other person's. */
export async function retryEntry(entry: OutboxEntry) {
  for (const item of entry.conflict ? relatedEntries(entries, entry) : [entry]) {
    const operation = entry.conflict && 'expectedVersion' in item.operation ? { ...item.operation, expectedVersion: undefined } : item.operation
    await save({ ...item, operation, status: 'pending', attempts: 0, error: undefined, conflict: undefined })
  }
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

export async function startOutbox(client: QueryClient) {
  queryClient = client
  const flush = () => { flushOutbox().catch(error => console.error('Sync failed', error)) }
  window.addEventListener('online', flush)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') flush() })
  channel?.addEventListener('message', () => { void readAll() })
  setInterval(() => { if (navigator.onLine && activeEntries(mine()).length) flush() }, RETRY_EVERY_MS)
  supabase.auth.onAuthStateChange((_event, session) => { if (session) setTimeout(flush) })
  await readAll()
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
