import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { Page } from '@playwright/test'
import { personWallets } from '../src/lib/cash'
import { sharedOverview } from '../src/tests/shared-overview'
import { ownerId, sampleTrip } from './fixtures'
import type { PayerShare, TripDetails, UpiSettings } from '../src/types/trip'

const withoutGiven = (payers: PayerShare[]) => payers.map(({ member_id, amount_paise }) => ({ member_id, amount_paise }))

export interface MockAdmin { user_id: string; email: string; created_at: string; permissions: string[] }
// ₹ is in the second file.
const FONT = [['latin', 'U+0-FF, U+131, U+152-153, U+2000-206F, U+20AC, U+2122, U+2212'], ['latin-ext', 'U+100-130, U+132-151, U+154-24F, U+20A0-20AB, U+20AD-20C0']]
  .map(([part, range]) => [readFileSync(createRequire(import.meta.url).resolve(`@fontsource-variable/roboto/files/roboto-${part}-wght-normal.woff2`)).toString('base64'), range!] as const)
/** The font of Android phones, so every computer measures the same words. A Linux server without it draws much wider letters, and then text breaks that fits on every phone. */
const addPhoneFont = (page: Page) => page.addInitScript(files => {
  for (const [data, unicodeRange] of files) {
    const face = new FontFace('Phone', `url(data:font/woff2;base64,${data})`, { weight: '100 900', unicodeRange })
    document.fonts.add(face)
    void face.load()
  }
  const sheet = new CSSStyleSheet()
  sheet.replaceSync('html { font-family: Phone, sans-serif !important }')
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
}, FONT)

/** Always says whether everything is saved. Phones have it in the top bar, larger screens in the sidebar. */
export const syncButton = (page: Page) => page.getByRole('button', { name: /^Sync:/ }).first()
/** The animated messages. */
export const messages = (page: Page) => page.getByRole('region', { name: 'Notifications' })
/** Messages load a second after the page. The installed app has them on the device; a test that goes offline has to wait for them. */
export async function messagesReady(page: Page) {
  await page.waitForFunction(() => performance.getEntriesByType('resource').some(({ name }) => name.includes('show-toast')))
  await page.waitForLoadState('networkidle')
}
const otherOwner = { id: '10000000-0000-4000-8000-000000000009', email: 'olive@example.test' }

export async function setup(page: Page, signedIn = true, options: { theme?: string; empty?: boolean; error?: boolean; pin?: boolean; receipt?: boolean; receiptError?: boolean; upi?: UpiSettings; others?: TripDetails[]; admins?: MockAdmin[]; /** Signs in as a co-admin with this access instead of the owner. */ access?: string[] } = {}) {
  await addPhoneFont(page)
  const trip = structuredClone(sampleTrip)
  if (options.empty) { trip.expenses = []; trip.fund_transactions = []; trip.trip_members = [] }
  if (options.receipt) trip.expenses[0]!.receipt_url = `${trip.id}/demo.png`
  let admins = options.admins || []
  if (options.access) {
    trip.owner_id = otherOwner.id
    admins = [{ user_id: ownerId, email: 'traveler@example.test', created_at: '2026-12-01T00:00:00Z', permissions: options.access }]
    // One expense is theirs; the owner added the rest.
    trip.expenses.slice(1).forEach(expense => { expense.created_by = otherOwner.id })
  }
  trip.trip_admins = admins
  trip.cash_handovers = []
  /** Events made during the test, newest first. */
  const created: TripDetails[] = []
  const eventOf = (id: unknown) => created.find(event => event.id === id) || options.others?.find(event => event.id === id) || trip
  const signedRequests: Record<string, unknown>[] = []
  const user = { id: ownerId, email: 'traveler@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
  await page.addInitScript(({ signedIn, user, theme }) => {
    localStorage.setItem('app-theme', theme)
    if (signedIn) localStorage.setItem('sb-demo-auth-token', JSON.stringify({
      access_token: 'demo-access-token', refresh_token: 'demo-refresh-token', token_type: 'bearer', expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600, user,
    }))
  }, { signedIn, user, theme: options.theme || 'dark' })
  const writes: Record<string, unknown>[] = []
  const requests: string[] = []
  const lastChange = new Map<string, string>()
  await page.route('https://demo.supabase.co/**', async route => {
    const url = new URL(route.request().url())
    if (options.error && url.pathname.includes('/rest/v1/')) { await route.fulfill({ status: 500, json: { message: 'Test unavailable' } }); return }
    if (url.pathname.includes('/storage/v1/object/sign/receipts/')) {
      if (route.request().method() === 'POST') {
        signedRequests.push(route.request().postDataJSON())
        await route.fulfill(options.receiptError
          ? { status: 403, json: { message: 'Access denied' } }
          : { json: { signedURL: '/object/sign/receipts/' + trip.id + '/demo.png?token=demo' } })
      } else await route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64') })
      return
    }
    if (options.pin && url.pathname.endsWith('/trips') && url.searchParams.has('share_token') && route.request().headers()['x-share-pin'] !== '1234') {
      await route.fulfill({ status: 406, json: { message: 'Trip unavailable' } }); return
    }
    let result: unknown = []
    const method = route.request().method()
    // Like the real server: in a closed event nothing can change that changes a share.
    if (trip.closed_at && /\/rpc\/(create|update)_expense$|\/expenses$/.test(url.pathname) && method !== 'GET') {
      requests.push(`refused ${url.pathname.split('/').at(-1)}`)
      await route.fulfill({ status: 400, json: { code: 'P0001', message: 'This event is closed. Open it again on the closing sheet to change expenses or sponsor money.' } }); return
    }
    if (method !== 'GET' && !url.pathname.includes('/auth/')) requests.push(`${method} ${url.pathname.split('/').at(-1)}`)
    const id = url.searchParams.get('id')?.replace('eq.', '')
    if (url.pathname.endsWith('/auth/v1/user')) result = user
    else if (url.pathname.endsWith('/auth/v1/logout')) result = {}
    else if (url.pathname.endsWith('/rpc/check_trip_pin_required')) result = options.pin || false
    else if (url.pathname.endsWith('/rpc/open_shared_payment')) {
      const code = route.request().postDataJSON().p_code
      const payToken = options.upi?.pay_token ?? (options.upi ? 'pay0token0123456' : undefined)
      result = options.upi && payToken === code
        ? { name: trip.name, upi: options.upi.enabled ? { ...options.upi, pay_token: undefined } : null }
        : null
    }
    else if (url.pathname.endsWith('/rpc/open_pay_link')) result = trip.share_enabled && trip.share_token?.replaceAll('-', '').slice(0, 16) === route.request().postDataJSON().p_code ? trip.share_token : null
    else if (url.pathname.endsWith('/rpc/get_trip_owner')) result = [options.access ? { owner_id: otherOwner.id, email: otherOwner.email } : { owner_id: ownerId, email: user.email }]
    else if (url.pathname.endsWith('/rpc/get_trip_audit_logs')) result = options.empty ? [] : ['CREATE', 'UPDATE', 'DELETE', 'ADD_FUNDS', 'REMOVE_FUNDS'].map((action, index) => ({
      id: 'audit-' + index, trip_id: trip.id, actor_user_id: ownerId, actor_email: user.email,
      entity_type: index > 2 ? 'FUND_TRANSACTION' : 'EXPENSE', entity_id: trip.expenses[0]?.id, action,
      after_data: { title: 'Beachside villa', amount_paise: 1200000, note: 'Updated booking', splits: trip.expenses[0]?.expense_splits },
      before_data: action === 'UPDATE' ? { title: 'Original booking', amount_paise: 1000000 } : null,
      created_at: '2026-09-25T10:00:00Z',
    }))
    else if (url.pathname.endsWith('/rpc/get_trip_admins')) result = admins
    // Like the real server: only the people who were given money, and not how much they still have to spend or return.
    else if (url.pathname.endsWith('/rpc/shared_overview')) {
      // A database without the last update does not know it.
      if (trip.share_show_people === undefined) { await route.fulfill({ status: 404, json: { code: 'PGRST202', message: 'Could not find the function public.shared_overview' } }); return }
      result = sharedOverview(trip)
    }
    else if (url.pathname.endsWith('/rpc/shared_person_money')) result = Object.entries(personWallets(trip))
      .filter(([id]) => trip.cash_handovers!.some(handover => handover.member_id === id) || trip.expenses.some(expense => expense.cash_member_id === id || expense.expense_payers.some(payer => payer.member_id === id && payer.given_paise)))
      .map(([member_id, wallet]) => ({ member_id, own_paid_paise: wallet.own, kept_paise: Math.min(wallet.inHand, Math.max(wallet.balance, 0)) }))
    else if (url.pathname.endsWith('/rpc/add_trip_admin_by_email')) {
      const input = route.request().postDataJSON()
      writes.push(input)
      admins.push({ user_id: crypto.randomUUID(), email: input.p_email, created_at: '2026-12-27T00:00:00Z', permissions: input.p_permissions })
    } else if (url.pathname.endsWith('/trip_admins')) {
      const matches = admins.filter(admin => `eq.${admin.user_id}` === url.searchParams.get('user_id'))
      if (method === 'PATCH') { const changes = route.request().postDataJSON(); writes.push(changes); matches.forEach(admin => Object.assign(admin, changes)) }
      result = matches
    }
    else if (url.pathname.endsWith('/rpc/create_expense') || url.pathname.endsWith('/rpc/update_expense')) {
      const input = route.request().postDataJSON()
      writes.push(input)
      const values = {
        title: input.p_title, amount_paise: input.p_amount_paise, expense_date: input.p_expense_date, payment_source: input.p_payment_source, paid_by_member_id: input.p_paid_by_member_id,
        split_method: input.p_split_method, note: input.p_note, is_paid: input.p_is_paid, category_id: input.p_category_id, receipt_url: input.p_receipt_url,
        expense_splits: input.p_splits,
        // Like the real server: an edit that does not say which money paid keeps the part, or the person.
        expense_payers: ((input.p_payers || []) as PayerShare[]).map(payer => ({ given_paise: trip.expenses.find(item => item.id === input.p_expense_id)?.expense_payers.find(item => item.member_id === payer.member_id)?.given_paise ?? 0, ...payer })),
        ...(input.p_payment_source === 'MEMBER' ? { cash_member_id: null } : 'p_cash_member_id' in input ? { cash_member_id: input.p_cash_member_id } : {}),
      }
      if (url.pathname.endsWith('create_expense')) eventOf(input.p_trip_id).expenses.push({ ...sampleTrip.expenses[0]!, cash_member_id: null, ...values, id: input.p_id, version: 1, created_at: new Date().toISOString() })
      else {
        const expense = trip.expenses.find(item => item.id === input.p_expense_id)!
        // Like the real server: a repeat of the change saved last is accepted and changes nothing.
        if (input.p_mutation_id && lastChange.get(expense.id) === input.p_mutation_id) { await route.fulfill({ json: null }); return }
        if (input.p_expected_version !== null && input.p_expected_version !== expense.version) {
          await route.fulfill({ status: 500, json: { code: '40001', message: 'This expense was changed by someone else. Reload before editing.' } }); return
        }
        Object.assign(expense, values, { version: expense.version + 1 })
        lastChange.set(expense.id, input.p_mutation_id)
      }
      result = input.p_id || null
    } else if (url.pathname.endsWith('/rpc/add_funds') || url.pathname.endsWith('/rpc/remove_funds')) {
      const input = route.request().postDataJSON()
      writes.push(input)
      eventOf(input.p_trip_id).fund_transactions.push({ ...sampleTrip.fund_transactions[0]!, id: crypto.randomUUID(), member_id: input.p_member_id, transaction_type: url.pathname.endsWith('add_funds') ? 'ADD' : 'REMOVE', amount_paise: input.p_amount_paise, note: input.p_note, occurred_at: new Date().toISOString(), idempotency_key: input.p_idempotency_key })
    } else if (url.pathname.endsWith('/rpc/move_cash')) {
      const input = route.request().postDataJSON()
      writes.push(input)
      const now = new Date().toISOString()
      trip.cash_handovers!.push({
        id: crypto.randomUUID(), trip_id: trip.id, member_id: input.p_member_id, type: input.p_type, amount_paise: input.p_amount_paise, note: input.p_note,
        occurred_at: now, created_at: now, created_by: ownerId, idempotency_key: input.p_idempotency_key,
      })
    } else if (url.pathname.endsWith('/expenses')) {
      const version = url.searchParams.get('version')?.replace('eq.', '')
      const matches = trip.expenses.filter(item => item.id === id && (!version || String(item.version) === version))
      if (method === 'DELETE') trip.expenses = trip.expenses.filter(item => !matches.includes(item))
      result = matches.map(item => ({ id: item.id }))
    } else if (url.pathname.endsWith('/trip_upi_settings')) {
      if (method === 'POST') {
        const previousToken = options.upi?.pay_token ?? 'pay0token0123456'
        const saved = route.request().postDataJSON()
        writes.push({ ...saved })
        options.upi = { ...saved, pay_token: saved.pay_token ?? previousToken }
      }
      const visible = options.upi && (options.upi.enabled || !route.request().headers()['x-share-token'])
      result = visible ? [{ ...options.upi, pay_token: options.upi.pay_token ?? 'pay0token0123456' }] : []
    } else if (url.pathname.endsWith('/trips')) {
      if (method === 'PATCH') { const changes = route.request().postDataJSON(); writes.push(changes); Object.assign(trip, changes) }
      // Like the real server: one row only when the app asks for a single object.
      if (method === 'PATCH') result = route.request().headers().accept?.includes('pgrst.object') ? trip : [trip]
      else if (method === 'POST') {
        const values = route.request().postDataJSON()
        writes.push(values)
        if (created.some(event => event.id === values.id)) { await route.fulfill({ status: 409, json: { code: '23505', message: 'duplicate key value violates unique constraint "trips_pkey"' } }); return }
        created.unshift({ ...structuredClone(sampleTrip), note: null, share_enabled: false, share_token: null, created_at: new Date().toISOString(), ...values, trip_members: [], trip_member_groups: [], trip_admins: [], expense_categories: [], expenses: [], fund_transactions: [], cash_handovers: [] })
        result = created[0]
      }
      else result = url.searchParams.has('id') || url.searchParams.has('share_token') ? eventOf(id) : [...created, trip, ...(options.others || [])]
    } else if (url.pathname.endsWith('/trip_member_groups')) {
      const groups = trip.trip_member_groups
      if (method === 'POST') {
        const group = route.request().postDataJSON()
        writes.push(group)
        eventOf(group.trip_id).trip_member_groups.push({ ...group, created_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      }
      const matches = groups.filter(group => group.id === id)
      if (method === 'PATCH') { const changes = route.request().postDataJSON(); writes.push(changes); matches.forEach(group => Object.assign(group, changes)) }
      if (method === 'DELETE') trip.trip_member_groups = groups.filter(group => group.id !== id)
      result = matches
    } else if (url.pathname.endsWith('/trip_members')) {
      if (method === 'POST') { const member = route.request().postDataJSON(); writes.push(member); eventOf(member.trip_id).trip_members.push({ ...sampleTrip.trip_members[0]!, note: '', ...member }) }
      const matches = trip.trip_members.filter(member => member.id === id)
      if (method === 'PATCH') { const changes = route.request().postDataJSON(); writes.push(changes); matches.forEach(member => Object.assign(member, changes)) }
      result = method === 'GET' ? trip.trip_members : matches
    }
    else if (url.pathname.endsWith('/expense_categories')) {
      // Kept like the real server does. Otherwise the list grows and shrinks again, and buttons move away under a click.
      if (method === 'POST') { const category = route.request().postDataJSON(); eventOf(category.trip_id).expense_categories.push({ ...sampleTrip.expense_categories[0]!, ...category }) }
      result = trip.expense_categories
    }
    // What was paid with given money is a table of its own, next to each expense.
    if (result === trip || created.includes(result as TripDetails)) {
      const event = result as TripDetails
      // The shared page does not ask for it, and would not get it.
      result = url.searchParams.has('share_token')
        ? { ...event, cash_handovers: undefined, trip_member_groups: undefined, fund_transactions: event.share_show_people === false ? [] : event.fund_transactions, expenses: event.expenses.map(({ cash_member_id: _hidden, ...expense }) => ({ ...expense, expense_splits: event.share_show_split ? expense.expense_splits : [], expense_payers: withoutGiven(expense.expense_payers) })) }
        : { ...event, expenses: event.expenses.map(({ cash_member_id, ...expense }) => ({
            ...expense, expense_payers: withoutGiven(expense.expense_payers),
            expense_cash: cash_member_id ? [{ member_id: cash_member_id, amount_paise: null }] : expense.expense_payers.filter(payer => payer.given_paise).map(payer => ({ member_id: payer.member_id, amount_paise: payer.given_paise })),
          })) }
    }
    await route.fulfill({ json: result })
  })
  return { trip, created, writes, requests, signedRequests }
}
