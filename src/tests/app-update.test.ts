import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'

type Options = { onNeedRefresh: () => void; onNeedReload: () => void; onRegisteredSW: (url: string, registration: unknown) => void }
let options: Options
const activate = vi.fn(async () => {})
vi.mock('virtual:pwa-register', () => ({ registerSW: (given: Options) => { options = given; return activate } }))

const worker = { waiting: {}, installing: null as unknown, update: vi.fn(async () => {}) }

async function start() {
  vi.resetModules()
  const updates = await import('../lib/app-update')
  updates.startUpdates()
  options.onRegisteredSW('/sw.js', worker)
  return { updates, status: renderHook(() => updates.useUpdateStatus()).result }
}

describe('app updates', () => {
  beforeEach(() => {
    sessionStorage.clear()
    activate.mockClear()
    worker.update.mockClear()
    Object.assign(worker, { waiting: {}, installing: null })
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: new EventTarget() })
  })

  it('updates by itself when nothing was touched yet', async () => {
    const { status } = await start()
    act(() => options.onNeedRefresh())
    expect(activate).toHaveBeenCalledOnce()
    expect(status.current).toBe('updating')
  })

  it('asks first once someone is using the page', async () => {
    const { updates, status } = await start()
    window.dispatchEvent(new Event('keydown'))
    act(() => options.onNeedRefresh())
    expect(activate).not.toHaveBeenCalled()
    expect(status.current).toBe('ready')
    await act(() => updates.applyUpdate())
    expect(activate).toHaveBeenCalledOnce()
  })

  it('never reloads twice in a row by itself', async () => {
    sessionStorage.setItem('splitsync-reloaded-at', String(Date.now() - 5000))
    const { status } = await start()
    act(() => options.onNeedRefresh())
    expect(activate).not.toHaveBeenCalled()
    expect(status.current).toBe('ready')
  })

  it('asks before reloading when another tab updated and something may be typed here', async () => {
    const { status } = await start()
    window.dispatchEvent(new Event('pointerdown'))
    act(() => options.onNeedReload())
    expect(status.current).toBe('ready')
  })

  it('reports the result of a manual check', async () => {
    const { updates, status } = await start()
    Object.assign(worker, { waiting: null })
    await act(() => updates.checkForUpdate(true))
    expect(status.current).toBe('current')
    worker.update.mockRejectedValueOnce(new Error('offline'))
    await act(() => updates.checkForUpdate(true))
    expect(status.current).toBe('failed')
    const download = Object.assign(new EventTarget(), { state: 'installing' })
    Object.assign(worker, { installing: download })
    await act(() => updates.checkForUpdate(true))
    expect(status.current).toBe('downloading')
    // The new version was refused, for example because a file was not on the server yet.
    download.state = 'redundant'
    act(() => { download.dispatchEvent(new Event('statechange')) })
    expect(status.current).toBe('failed')
  })
})
