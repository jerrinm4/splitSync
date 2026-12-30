import { readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage } from 'node:http'
import path from 'node:path'
import { ownerId, sampleTrip } from '../e2e/fixtures'

const TYPES: Record<string, string> = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', svg: 'image/svg+xml', ttf: 'font/ttf', webmanifest: 'application/manifest+json' }
const read = async (request: IncomingMessage) => { let body = ''; for await (const part of request) body += part; return body ? JSON.parse(body) : {} }
const user = { id: ownerId, email: 'traveler@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }

/**
 * The published app and a small stand-in for Supabase at one address. Unlike `e2e/mock-app.ts` it answers real requests,
 * because the service worker sends its own after every page is closed.
 */
export async function startServer(port: number, folder: string) {
  const state = {
    folder,
    /** Like a server that cannot be reached. */
    down: false,
    trip: structuredClone(sampleTrip),
    /** Every change that arrived, in order. */
    changes: [] as { path: string; body: Record<string, unknown>; login: string; /** The page or the service worker. */ from: string }[],
    renewals: 0,
    signIns: 0,
  }
  // A renewed login replaces the one before. Only the last one and the one before that still work, as at Supabase.
  let valid = ['refresh-0']
  const login = (expiresIn: number, number = state.renewals) => ({
    access_token: `access-${number}`, refresh_token: `refresh-${number}`, token_type: 'bearer', expires_in: expiresIn, expires_at: Math.floor(Date.now() / 1000) + expiresIn, user,
  })

  const server = createServer(async (request, response) => {
    const url = new URL(request.url!, `http://127.0.0.1:${port}`)
    const json = (body: unknown, status = 200) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(body)) }
    if (!/^\/(rest|auth|storage)\/v1\//.test(url.pathname)) {
      const name = path.extname(url.pathname) ? url.pathname : '/index.html'
      try {
        const file = await readFile(path.join(state.folder, name))
        response.writeHead(200, { 'content-type': TYPES[path.extname(name).slice(1)] || 'application/octet-stream', 'cache-control': 'no-cache' })
        response.end(file)
      } catch { response.writeHead(404); response.end() }
      return
    }
    if (state.down) { request.socket.destroy(); return }
    const name = url.pathname.split('/').at(-1)!
    if (name === 'token') {
      const { refresh_token } = await read(request)
      if (!valid.includes(refresh_token)) { json({ code: 'refresh_token_already_used', message: 'Invalid Refresh Token: Already Used' }, 400); return }
      state.renewals += 1
      valid = [refresh_token, `refresh-${state.renewals}`]
      json(login(3600)); return
    }
    if (name === 'user') { json(user); return }
    const change = request.method !== 'GET' && !name.startsWith('get_')
    if (change) {
      const body = await read(request)
      state.changes.push({ path: name, body, login: String(request.headers.authorization).replace('Bearer ', ''), from: String(request.headers.referer) })
      if (name === 'create_expense') state.trip.expenses.push({
        ...sampleTrip.expenses[1]!, id: body.p_id, title: body.p_title, amount_paise: body.p_amount_paise, expense_date: body.p_expense_date, idempotency_key: body.p_idempotency_key,
        expense_splits: body.p_splits, expense_payers: body.p_payers || [], created_at: new Date().toISOString(),
      })
      json(null); return
    }
    if (name === 'trips') json(request.headers.accept?.includes('pgrst.object') || url.searchParams.has('id') ? state.trip : [state.trip])
    else if (name === 'get_trip_owner') json([{ owner_id: ownerId, email: user.email }])
    else json([])
  })
  await new Promise<void>(resolve => server.listen(port, '127.0.0.1', resolve))
  return { state, login, close: () => new Promise(resolve => { server.closeAllConnections(); server.close(resolve) }) }
}
