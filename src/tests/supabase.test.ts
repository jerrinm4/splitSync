import { expect, it, vi } from 'vitest'

it('puts a time limit on saves only', async () => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://demo.supabase.co')
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'demo-public-key')
  const request = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }))
  vi.stubGlobal('fetch', request)
  const { supabase } = await import('@/lib/supabase')
  const limited = async (work: () => PromiseLike<unknown>) => { request.mockClear(); await work(); return request.mock.calls.map(([, init]) => init?.signal instanceof AbortSignal) }
  expect(await limited(() => supabase.from('trips').insert({ name: 'Goa' }))).toEqual([true])
  expect(await limited(() => supabase.rpc('create_expense', {}))).toEqual([true])
  expect(await limited(() => supabase.from('trips').select('id'))).toEqual([false])
  expect(request.mock.calls[0]?.[1]?.keepalive).toBeFalsy()
  await supabase.rpc('create_expense', { p_title: 'Dinner' })
  expect(request.mock.lastCall?.[1]?.keepalive).toBe(true)
  await supabase.rpc('create_expense', { p_note: 'x'.repeat(20_000) })
  expect(request.mock.lastCall?.[1]?.keepalive).toBe(false)
  // A lost login reply could sign the person out, and a photo may need longer.
  expect(await limited(() => supabase.auth.signInWithPassword({ email: 'a@example.com', password: 'test' }))).toEqual([false])
  expect(await limited(() => supabase.storage.from('receipts').upload('a.png', 'photo'))).toEqual([false])
})
