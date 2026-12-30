import { beforeEach, expect, it, vi } from 'vitest'

const KEY = 'sb-demo-auth-token'
const copy = new Map<string, string>()
const broken = { value: false }
vi.mock('idb-keyval', () => {
  const answer = async <T>(work: () => T) => { if (broken.value) throw new Error('Blocked'); return work() }
  return {
    createStore: () => undefined,
    get: (key: string) => answer(() => copy.get(key)),
    set: (key: string, value: string) => answer(() => { copy.set(key, value) }),
    del: (key: string) => answer(() => { copy.delete(key) }),
  }
})
const login = (expires_at: number, user = 'user-1') => JSON.stringify({ access_token: `token-${expires_at}`, refresh_token: `refresh-${expires_at}`, expires_at, user: { id: user } })
const settle = () => new Promise(done => setTimeout(done))

/** Chrome and Edge have a SyncManager; other browsers do not. */
async function start(chrome = true) {
  vi.resetModules()
  vi.stubEnv('VITE_SUPABASE_URL', 'https://demo.supabase.co')
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'demo-public-key')
  vi.stubGlobal('indexedDB', {})
  if (chrome) vi.stubGlobal('SyncManager', class {})
  else Reflect.deleteProperty(window, 'SyncManager')
  return import('@/lib/offline/login-storage')
}

beforeEach(() => { localStorage.clear(); copy.clear(); broken.value = false })

it('keeps somebody signed in who updates from an older version, and makes the copy', async () => {
  const { copiesLogin, loginStorage } = await start()
  expect(copiesLogin).toBe(true)
  localStorage.setItem(KEY, login(100))
  expect(await loginStorage.getItem(KEY)).toBe(login(100))
  await settle()
  expect(copy.get(KEY)).toBe(login(100))
})
it('uses the login that was renewed while the app was closed, but never an older one or somebody else’s', async () => {
  const { loginStorage } = await start()
  localStorage.setItem(KEY, login(100))
  copy.set(KEY, login(200))
  expect(await loginStorage.getItem(KEY)).toBe(login(200))
  expect(localStorage.getItem(KEY)).toBe(login(200))

  for (const other of [login(50), login(900, 'user-2'), 'not a login']) {
    copy.set(KEY, other)
    expect(await loginStorage.getItem(KEY)).toBe(login(200))
    await settle()
    expect(copy.get(KEY)).toBe(login(200))
  }
})
it('signs out in both places, and a leftover copy cannot sign anybody in', async () => {
  const { loginStorage } = await start()
  await loginStorage.setItem(KEY, login(100))
  expect([localStorage.getItem(KEY), copy.get(KEY)]).toEqual([login(100), login(100)])
  await loginStorage.removeItem(KEY)
  expect([localStorage.getItem(KEY), copy.get(KEY)]).toEqual([null, undefined])
  copy.set(KEY, login(200))
  expect(await loginStorage.getItem(KEY)).toBeNull()
  await settle()
  expect(copy.has(KEY)).toBe(false)
})
it('does not bring back a login when somebody signs out at that moment', async () => {
  const { loginStorage } = await start()
  localStorage.setItem(KEY, login(100))
  copy.set(KEY, login(200))
  const reading = loginStorage.getItem(KEY)
  await loginStorage.removeItem(KEY)
  expect(await reading).toBeNull()
  await settle()
  expect([localStorage.getItem(KEY), copy.get(KEY)]).toEqual([null, undefined])
})
it('still signs in when the copy cannot be made, and leaves other browsers as they were', async () => {
  const { loginStorage } = await start()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  broken.value = true
  await loginStorage.setItem(KEY, login(100))
  expect(await loginStorage.getItem(KEY)).toBe(login(100))
  expect((await start(false)).copiesLogin).toBe(false)
})
