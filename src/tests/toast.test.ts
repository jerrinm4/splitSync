import { act, render } from '@testing-library/react'
import { createElement } from 'react'
import { sileo, Toaster } from 'sileo'
import { expect, it, vi } from 'vitest'

const { done, loads } = vi.hoisted(() => ({ done: [] as string[], loads: [] as (() => void)[] }))
vi.mock('@/components/ui/show-toast', () => ({ showToast: ({ title }: { title: string }) => done.push(`show ${title}`), dismissToast: (id: string) => done.push(`hide ${id}`) }))
vi.mock('@/lib/app-update', () => ({
  loadQuietly: async (load: () => Promise<unknown>) => { await new Promise<void>(resolve => { loads.push(resolve) }); return load() },
}))
const { hideToast, toast } = await import('@/hooks/use-toast')

it('hides a message after it was shown, however the message code loads', async () => {
  toast({ id: 'sync', title: 'First' })
  hideToast('sync')
  // A second load can finish before the first one.
  for (const finish of loads.reverse()) { finish(); await new Promise(resolve => setTimeout(resolve, 20)) }
  await vi.waitFor(() => expect(done).toHaveLength(2))
  expect(done).toEqual(['show First', 'hide sync'])
})

// See patches/sileo: the library took a new message away together with the old one of the same name.
it('keeps a message that comes while the last one is leaving', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} })
  const { container } = render(createElement(Toaster))
  // The library accepts an id, but its types leave it out.
  const show = (message: { id: string; title: string }) => act(async () => { sileo.show(message) })
  const wait = (ms: number) => act(() => new Promise(resolve => setTimeout(resolve, ms)))
  await show({ id: 'sync', title: 'Sending' })
  await act(async () => { sileo.dismiss('sync') })
  await wait(100)
  await show({ id: 'sync', title: 'All saved' })
  await wait(900)
  expect(container.textContent).toContain('All saved')
  await act(async () => { sileo.dismiss('sync') })
  await wait(900)
  expect(container.textContent).toBe('')
})
