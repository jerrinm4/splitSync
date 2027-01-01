import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { readFile, readdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { runnerImport } from 'vite'
import { PERMISSIONS, PRESETS } from '../src/lib/permissions.ts'

// Minimal Supabase platform schemas; every application migration runs unchanged.
const db = new PGlite({ extensions: { pgcrypto } })
try {
  await db.exec(`
    CREATE SCHEMA auth; CREATE SCHEMA storage; CREATE SCHEMA extensions;
    CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_user::text; $$;
    CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean);
    CREATE TABLE storage.objects (id uuid DEFAULT gen_random_uuid(), bucket_id text, name text);
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    CREATE FUNCTION storage.foldername(text) RETURNS text[] LANGUAGE sql AS $$ SELECT string_to_array($1, '/'); $$;
    GRANT USAGE ON SCHEMA public, auth, storage TO anon, authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO anon, authenticated;
    SELECT set_config('request.headers', '{}', false);
  `)
  const migrations = (await readdir('supabase/migrations')).filter(file => file.endsWith('.sql')).sort()
  const early = { owner: '10000000-0000-4000-8000-000000000011', admin: '10000000-0000-4000-8000-000000000012', trip: '20000000-0000-4000-8000-000000000011' }
  for (const file of migrations) {
    // A co-admin added before permissions existed.
    if (file.endsWith('_admin_permissions.sql')) await db.exec(`
      INSERT INTO auth.users VALUES ('${early.owner}', 'early-owner@example.test', NULL), ('${early.admin}', 'early-admin@example.test', NULL);
      INSERT INTO trips (id, owner_id, name) VALUES ('${early.trip}', '${early.owner}', 'Early');
      INSERT INTO trip_admins (trip_id, user_id) VALUES ('${early.trip}', '${early.admin}');
    `)
    try { await db.exec(await readFile(`supabase/migrations/${file}`, 'utf8')) }
    catch (error) { throw new Error(`Migration ${file}: ${error.message}`, { cause: error }) }
  }
  const owner = '10000000-0000-4000-8000-000000000001'
  const outsider = '10000000-0000-4000-8000-000000000002'
  const admin = '10000000-0000-4000-8000-000000000003'
  const trip = '20000000-0000-4000-8000-000000000001'
  const otherTrip = '20000000-0000-4000-8000-000000000002'
  const first = '30000000-0000-4000-8000-000000000001'
  const second = '30000000-0000-4000-8000-000000000002'
  const foreign = '30000000-0000-4000-8000-000000000003'
  await db.exec(`
    INSERT INTO auth.users VALUES ('${owner}', 'owner@example.test', '{"full_name": "Olive Owner"}'), ('${outsider}', 'other@example.test', NULL), ('${admin}', 'admin@example.test', NULL);
    INSERT INTO trips (id, owner_id, name, share_enabled, share_token, share_pin)
      VALUES ('${trip}', '${owner}', 'Test', true, 'test-token', '1234'), ('${otherTrip}', '${outsider}', 'Other', false, 'other-token', NULL);
    INSERT INTO trip_admins (trip_id, user_id) VALUES ('${trip}', '${admin}');
    INSERT INTO trip_members (id, trip_id, name) VALUES ('${first}', '${trip}', 'Alice'), ('${second}', '${trip}', 'Bob'), ('${foreign}', '${otherTrip}', 'Other');
  `)
  const login = async (id, role = 'authenticated', headers = {}) => {
    await db.exec('RESET ROLE')
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, false), set_config('request.headers', $2, false)", [id, JSON.stringify(headers)])
    await db.exec(`SET ROLE ${role}`)
  }
  const shares = [{ member_id: first, amount_paise: 500 }, { member_id: second, amount_paise: 500 }]
  const create = (split = shares, payers = shares, key = crypto.randomUUID()) => db.query(`SELECT create_expense(
    $1::uuid, 'Dinner', 1000::bigint, '2026-09-26'::date, 'MEMBER', NULL::uuid, 'EQUAL', '',
    $2::uuid, $3::jsonb, NULL, true, NULL, $4::jsonb) AS id`, [trip, key, JSON.stringify(split), JSON.stringify(payers)])
  await login(owner)
  const key = crypto.randomUUID()
  const id = (await create(shares, shares, key)).rows[0].id
  assert.equal((await create(shares, shares, key)).rows[0].id, id, 'create retry is idempotent')
  assert.equal((await db.query('SELECT count(*)::int AS n FROM expense_payers')).rows[0].n, 2)
  await assert.rejects(create([{ member_id: foreign, amount_paise: 1000 }]), /Members must belong/)
  await assert.rejects(create([{ member_id: first, amount_paise: 900 }]), /Shares must equal/)
  await assert.rejects(create(shares, [{ member_id: first, amount_paise: 900 }]), /Shares must equal/)
  await assert.rejects(create([{ member_id: first, amount_paise: 500 }, { member_id: first, amount_paise: 500 }]), /Duplicate/)

  const update = (version) => db.query(`SELECT update_expense($1::uuid, 'Updated dinner', 1000::bigint, '2026-09-26'::date,
    'MEMBER', NULL::uuid, 'EQUAL', '', $2::jsonb, NULL, true, NULL, $2::jsonb, $3::integer)`, [id, JSON.stringify(shares), version])
  await update(1)
  await assert.rejects(update(1), /changed by someone else/)
  await login(admin)
  await update(2)
  await login(outsider)
  assert.equal((await db.query('SELECT count(*)::int AS n FROM expense_payers')).rows[0].n, 0, 'outsiders cannot read payers')
  await assert.rejects(create(), /Access denied/)
  await assert.rejects(update(3), /Access denied/)
  await assert.rejects(db.query('INSERT INTO expense_payers(expense_id, member_id, amount_paise) VALUES ($1, $2, 1000)', [id, foreign]), /row-level security|Members must belong/)
  await login('', 'anon', { 'x-share-token': 'test-token', 'x-share-pin': 'wrong' })
  assert.equal((await db.query('SELECT count(*)::int AS n FROM expense_payers')).rows[0].n, 0)
  await login('', 'anon', { 'x-share-token': 'test-token', 'x-share-pin': '1234' })
  assert.equal((await db.query('SELECT count(*)::int AS n FROM expense_payers')).rows[0].n, 2)
  assert.equal((await db.query('DELETE FROM expenses WHERE id = $1 RETURNING id', [id])).rows.length, 0, 'shared links cannot delete')
  await assert.rejects(create(), /permission denied/)
  await login(owner)
  await assert.rejects(db.query("INSERT INTO storage.objects(bucket_id, name) VALUES ('receipts', $1)", [`${otherTrip}/receipt.png`]), /row-level security/)
  await db.query("INSERT INTO storage.objects(bucket_id, name) VALUES ('receipts', $1)", [`${trip}/receipt.png`])
  assert.equal((await db.query("SELECT count(*)::int AS n FROM storage.objects WHERE bucket_id = 'receipts'")).rows[0].n, 1, 'owner can access receipts')
  await login(admin)
  assert.equal((await db.query("SELECT count(*)::int AS n FROM storage.objects WHERE bucket_id = 'receipts'")).rows[0].n, 1, 'co-admin can access receipts')
  await login(outsider)
  assert.equal((await db.query("SELECT count(*)::int AS n FROM storage.objects WHERE bucket_id = 'receipts'")).rows[0].n, 0, 'unrelated accounts cannot access receipts')
  await login('', 'anon', { 'x-share-token': 'test-token', 'x-share-pin': '1234' })
  assert.equal((await db.query("SELECT count(*)::int AS n FROM storage.objects WHERE bucket_id = 'receipts'")).rows[0].n, 0, 'a shared link cannot access receipts')
  await db.exec('RESET ROLE')
  assert.equal((await db.query("SELECT public FROM storage.buckets WHERE id = 'receipts'")).rows[0].public, false, 'receipt bucket is private')
  // Activity history: every change records who, what, and full before/after values.
  await login(owner)
  const history = async (entity = null, rest = '') => (await db.query(`SELECT * FROM get_trip_audit_logs($1::uuid, $2::uuid${rest})`, [trip, entity])).rows
  const newId = crypto.randomUUID()
  const createKey = crypto.randomUUID()
  const createWithId = () => db.query(`SELECT create_expense(p_trip_id => $1::uuid, p_title => 'Taxi', p_amount_paise => 1000::bigint, p_expense_date => '2026-09-26'::date,
    p_payment_source => 'MEMBER', p_paid_by_member_id => $2::uuid, p_split_method => 'EQUAL', p_note => 'Airport', p_idempotency_key => $3::uuid, p_splits => $4::jsonb, p_id => $5::uuid) AS id`,
  [trip, first, createKey, JSON.stringify(shares), newId])
  assert.equal((await createWithId()).rows[0].id, newId, 'an expense keeps the ID made on the device')
  await createWithId()
  let entries = await history(newId)
  assert.equal(entries.length, 1, 'a repeated create is logged once')
  assert.equal(entries[0].actor_name, 'Olive Owner')
  assert.deepEqual(entries[0].after_data.splits.map(s => [s.name, s.amount_paise]), [['Alice', 500], ['Bob', 500]])
  assert.deepEqual(entries[0].after_data.payers.map(s => s.name), ['Alice'])
  const mutation = crypto.randomUUID()
  const edit = (title, version, mutationId = crypto.randomUUID()) => db.query(`SELECT update_expense(p_expense_id => $1::uuid, p_title => $2, p_amount_paise => 1000::bigint, p_expense_date => '2026-09-26'::date,
    p_payment_source => 'TRIP_WALLET', p_paid_by_member_id => NULL::uuid, p_split_method => 'EQUAL', p_note => 'Airport', p_splits => $3::jsonb, p_expected_version => $4::integer, p_mutation_id => $5::uuid)`,
  [newId, title, JSON.stringify(shares), version, mutationId])
  await edit('Cab', 1, mutation)
  await edit('Cab', 1, mutation)
  entries = await history(newId)
  assert.equal(entries.length, 2, 'a repeated edit is applied and logged once')
  assert.equal(entries[0].before_data.title, 'Taxi')
  assert.equal(entries[0].after_data.title, 'Cab')
  assert.deepEqual([entries[0].before_data.payment_source, entries[0].after_data.payment_source], ['MEMBER', 'TRIP_WALLET'])
  await assert.rejects(edit('Late', 1), /changed by someone else/)
  await edit('Cab', 2)
  assert.equal((await history(newId)).length, 2, 'an edit that changes nothing is not logged')
  await login(admin)
  await db.query('DELETE FROM expenses WHERE id = $1', [newId])
  entries = await history(newId)
  assert.equal(entries[0].action, 'DELETE')
  assert.equal(entries[0].actor_email, 'admin@example.test')
  assert.equal(entries[0].before_data.splits.length, 2, 'a deleted expense keeps its details')
  await login(owner)
  const memberId = (await db.query("INSERT INTO trip_members (trip_id, name) VALUES ($1, 'Cara') RETURNING id", [trip])).rows[0].id
  await db.query("UPDATE trip_members SET status = 'INACTIVE' WHERE id = $1", [memberId])
  await db.query("UPDATE trip_members SET name = 'Cara' WHERE id = $1", [memberId])
  await db.query("INSERT INTO trip_member_groups (trip_id, name, member_ids) VALUES ($1, 'Pair', $2)", [trip, [first, memberId]])
  await db.query('DELETE FROM trip_members WHERE id = $1', [memberId])
  assert.deepEqual((await history(memberId)).map(e => e.action), ['DELETE', 'UPDATE', 'CREATE'])
  assert.deepEqual((await history()).find(e => e.entity_type === 'GROUP').after_data.members, ['Alice', 'Cara'])
  // Expected amounts: empty at first, saved, in the history, and cleared again.
  for (const [table, column, key, type] of [['trip_member_groups', 'amount_paise', 'trip_id', 'GROUP'], ['trips', 'per_head_paise', 'id', 'TRIP']]) {
    const setAmount = async amount => (await db.query(`UPDATE ${table} SET ${column} = $2 WHERE ${key} = $1 RETURNING ${column} AS amount`, [trip, amount])).rows[0].amount
    assert.equal((await db.query(`SELECT ${column} AS amount FROM ${table} WHERE ${key} = $1`, [trip])).rows[0].amount, null, `${column} starts empty`)
    assert.equal(Number(await setAmount(120000)), 120000)
    assert.equal((await history()).find(e => e.entity_type === type).after_data[column], 120000, `${column} is in the history`)
    for (const wrong of [0, -100, '9007199254740992']) await assert.rejects(setAmount(wrong), new RegExp(`${column}_check`))
    assert.equal(await setAmount(null), null)
  }
  assert.equal((await db.query('SELECT kind FROM trips WHERE id = $1', [trip])).rows[0].kind, 'TRIP', 'everything saved before event types stays a trip')
  await assert.rejects(db.query("UPDATE trips SET kind = 'BANK' WHERE id = $1", [trip]), /trips_kind_check/)
  await db.query("UPDATE trips SET kind = 'WEDDING' WHERE id = $1", [trip])
  assert.deepEqual((await db.query("SELECT before_data->>'kind' AS before, after_data->>'kind' AS after FROM audit_logs WHERE entity_type = 'TRIP' AND action = 'UPDATE' AND after_data->>'kind' = 'WEDDING'")).rows, [{ before: 'TRIP', after: 'WEDDING' }], 'changing the type is in the history')
  await db.query("UPDATE trips SET share_pin = '9876', share_token = 'secret-token' WHERE id = $1", [trip])
  const shareEntry = (await history(trip))[0]
  assert.ok(shareEntry.after_data.share_pin_changed && shareEntry.after_data.share_link_changed)
  assert.doesNotMatch(JSON.stringify(shareEntry), /9876|1234|secret-token|test-token/, 'history never stores a PIN or sharing link')
  await db.query("UPDATE trips SET share_pin = '1234', share_token = 'test-token' WHERE id = $1", [trip])
  await db.query("SELECT add_trip_admin_by_email($1::uuid, 'other@example.test')", [trip])
  assert.equal((await history(outsider))[0].after_data.email, 'other@example.test')
  await db.query('DELETE FROM trip_admins WHERE trip_id = $1 AND user_id = $2', [trip, outsider])
  const everything = await history()
  const paged = []
  for (let last; ;) {
    const page = (await db.query('SELECT * FROM get_trip_audit_logs($1::uuid, NULL, $2::timestamptz, $3::uuid, 3)', [trip, last?.created_at ?? null, last?.id ?? null])).rows
    if (!page.length) break
    paged.push(...page); last = page.at(-1)
  }
  assert.deepEqual(paged.map(e => e.id), everything.map(e => e.id), 'paging returns every entry once')
  await login(outsider)
  await assert.rejects(history(), /Access denied/)
  await login('', 'anon', { 'x-share-token': 'test-token', 'x-share-pin': '1234' })
  assert.equal((await db.query('SELECT count(*)::int AS n FROM audit_logs')).rows[0].n, 0, 'a shared link cannot read history')

  // UPI collection: owner-only changes, visible to visitors only while enabled and shared.
  const saveUpi = (values = {}) => {
    const v = { enabled: true, upi: 'owner.name@okbank', amount: 200000, ...values }
    return db.query(`INSERT INTO trip_upi_settings (trip_id, enabled, upi_id, payee_name, amount_paise, note) VALUES ($1, $2, $3, 'Olive', $4, 'Goa advance')
      ON CONFLICT (trip_id) DO UPDATE SET enabled = excluded.enabled, upi_id = excluded.upi_id, amount_paise = excluded.amount_paise`, [trip, v.enabled, v.upi, v.amount])
  }
  const visibleUpi = async (headers = { 'x-share-token': 'test-token', 'x-share-pin': '1234' }) => {
    await login('', 'anon', headers)
    return (await db.query('SELECT * FROM trip_upi_settings')).rows
  }
  await login(admin)
  await assert.rejects(saveUpi(), /row-level security/, 'a co-admin cannot add a UPI ID')
  await login(owner)
  await saveUpi()
  await assert.rejects(saveUpi({ upi: 'not a upi id' }), /check constraint/)
  await assert.rejects(saveUpi({ amount: 0 }), /check constraint/)
  await assert.rejects(saveUpi({ amount: 10000001 }), /check constraint/)
  await login(admin)
  assert.equal((await db.query('SELECT * FROM trip_upi_settings')).rows.length, 1)
  assert.equal((await db.query("UPDATE trip_upi_settings SET upi_id = 'thief@bank' RETURNING trip_id")).rows.length, 0, 'a co-admin cannot redirect payments')
  assert.equal((await visibleUpi())[0].upi_id, 'owner.name@okbank')
  assert.equal((await visibleUpi({ 'x-share-token': 'test-token', 'x-share-pin': 'wrong' })).length, 0)
  assert.equal((await visibleUpi({})).length, 0)
  await assert.rejects(db.query("UPDATE trip_upi_settings SET upi_id = 'thief@bank'"), /permission denied/)
  await login(owner)
  await saveUpi({ enabled: false })
  assert.equal((await visibleUpi()).length, 0, 'a disabled collection is hidden')

  // The short payment address finds one shared event, and only with the whole code. The PIN still applies.
  const token = 'ab12cd34-ef56-4a78-9b01-23456789abcd'
  const setSharing = async (value, enabled) => { await login(owner); await db.query('UPDATE trips SET share_token = $2, share_enabled = $3 WHERE id = $1', [trip, value, enabled]) }
  const openPayLink = async code => { await login('', 'anon'); return (await db.query('SELECT open_pay_link($1) AS token', [code])).rows[0].token }
  await setSharing(token, true)
  assert.equal(await openPayLink('ab12cd34ef564a78'), token)
  for (const code of ['ab12cd34ef564a7', 'ab12cd34ef564a79', 'ab12cd34-ef56-4a', token, '', null]) assert.equal(await openPayLink(code), null, `${code} opens nothing`)
  await login('', 'anon', { 'x-share-token': token })
  assert.equal((await db.query('SELECT id FROM trips')).rows.length, 0, 'the short address does not get around the PIN')
  await setSharing(token, false)
  assert.equal(await openPayLink('ab12cd34ef564a78'), null, 'turning sharing off also turns off the short address')
  await setSharing('test-token', true)
  await login(owner)
  await saveUpi()
  // Standalone UPI payment link: works with sharing off and PIN set, exposes no share_token or expenses, and hides details when UPI is off.
  const payToken = (await db.query('SELECT pay_token FROM trip_upi_settings WHERE trip_id = $1', [trip])).rows[0].pay_token
  assert.match(payToken, /^[0-9a-f]{16}$/)
  assert.notEqual(payToken, 'test-token')
  await db.query('UPDATE trips SET share_enabled = false WHERE id = $1', [trip])
  assert.equal((await visibleUpi()).length, 0, 'turning sharing off hides the legacy shared-link query')
  const openStandalonePay = async code => { await login('', 'anon'); return (await db.query('SELECT open_shared_payment($1) AS result', [code])).rows[0].result }
  const opened = await openStandalonePay(payToken)
  assert.equal(opened.name, 'Test')
  assert.equal(opened.upi.upi_id, 'owner.name@okbank')
  assert.equal(opened.share_token, undefined)
  assert.equal(opened.upi.pay_token, undefined)
  assert.equal(await openStandalonePay('0000000000000000'), null)
  assert.equal(await openStandalonePay(payToken.slice(0, 15)), null)
  await login(owner)
  await saveUpi({ enabled: false, amount: 250000 })
  assert.equal((await db.query('SELECT pay_token FROM trip_upi_settings WHERE trip_id = $1', [trip])).rows[0].pay_token, payToken, 'updating UPI preserves pay_token')
  assert.deepEqual(await openStandalonePay(payToken), { name: 'Test', upi: null }, 'turning UPI off disables payment details independently of sharing')
  await login(owner)
  await db.query('UPDATE trips SET share_enabled = true WHERE id = $1', [trip])
  assert.doesNotMatch(JSON.stringify((await history()).filter(e => e.entity_type === 'UPI')), new RegExp(payToken), 'history never stores pay_token')
  assert.deepEqual((await history()).filter(e => e.entity_type === 'UPI').map(e => e.action), ['UPDATE', 'UPDATE', 'UPDATE', 'CREATE'])

  const fundKey = crypto.randomUUID()
  const fund = () => db.query('SELECT add_funds($1::uuid, $2::uuid, 700::bigint, $3::text, $4::uuid) AS id', [trip, first, 'Advance', fundKey])
  const fundId = (await fund()).rows[0].id
  assert.equal((await fund()).rows[0].id, fundId, 'adding funds twice with one key is idempotent')
  assert.equal((await history(fundId))[0].after_data.member_name, 'Alice')
  await db.query('SELECT remove_funds($1::uuid, $2::uuid, 700::bigint, $3::text, $4::uuid)', [trip, first, '', crypto.randomUUID()])
  await login(owner)
  await assert.rejects(db.query('DELETE FROM trip_members WHERE id = $1', [first]), /financial history/)
  await assert.rejects(db.query('UPDATE trips SET owner_id = $1 WHERE id = $2', [admin, trip]), /ownership cannot be changed/)
  await assert.rejects(db.query('SELECT add_funds($1::uuid, $2::uuid, 5000::bigint, $3::text, $4::uuid)', [trip, foreign, '', crypto.randomUUID()]), /Members must belong/)
  await db.query('SELECT add_funds($1::uuid, $2::uuid, 5000::bigint, $3::text, $4::uuid)', [trip, first, '', crypto.randomUUID()])
  const refundKey = crypto.randomUUID()
  const refund = (amount, key = refundKey) => db.query('SELECT remove_funds($1::uuid, $2::uuid, $3::bigint, $4::text, $5::uuid) AS id', [trip, first, amount, '', key])
  const refundId = (await refund(1000)).rows[0].id
  assert.equal((await refund(1000)).rows[0].id, refundId, 'refund retry is idempotent')
  await assert.rejects(refund(4001, crypto.randomUUID()), /Insufficient funds/)
  await assert.rejects(refund(-1, crypto.randomUUID()), /Invalid amount/)
  await db.query('DELETE FROM trips WHERE id = $1', [trip])
  assert.equal((await db.query('SELECT count(*)::int AS n FROM expense_payers')).rows[0].n, 0, 'whole-trip deletion can cascade')

  // Co-admin permissions: what each preset allows and refuses, through the app's functions and direct table writes.
  await db.exec('RESET ROLE')
  assert.deepEqual((await db.query('SELECT trip_permission_keys() AS keys')).rows[0].keys, [...PERMISSIONS], 'the app and the database use the same permission list')
  assert.deepEqual((await db.query('SELECT permissions FROM trip_admins WHERE trip_id = $1', [early.trip])).rows[0].permissions, [...PERMISSIONS], 'co-admins from before keep full access')
  const event = '20000000-0000-4000-8000-000000000021'
  const [asha, ravi, spare] = [1, 2, 3].map(index => `30000000-0000-4000-8000-00000000002${index}`)
  const [category, group] = ['40000000-0000-4000-8000-000000000021', '50000000-0000-4000-8000-000000000021']
  await db.exec(`
    INSERT INTO trips (id, owner_id, name, share_enabled, share_token) VALUES ('${event}', '${owner}', 'Presets', true, 'preset-token');
    INSERT INTO trip_members (id, trip_id, name) VALUES ('${asha}', '${event}', 'Asha'), ('${ravi}', '${event}', 'Ravi'), ('${spare}', '${event}', 'Spare');
    INSERT INTO expense_categories (id, trip_id, name) VALUES ('${category}', '${event}', 'Food');
    INSERT INTO trip_member_groups (id, trip_id, name, member_ids) VALUES ('${group}', '${event}', 'Pair', ARRAY['${asha}', '${ravi}']::uuid[]);
  `)
  const half = JSON.stringify([{ member_id: asha, amount_paise: 500 }, { member_id: ravi, amount_paise: 500 }])
  const addExpense = async () => (await db.query(`SELECT create_expense(p_trip_id => $1::uuid, p_title => 'Lunch', p_amount_paise => 1000::bigint, p_expense_date => '2026-12-27'::date,
    p_payment_source => 'MEMBER', p_paid_by_member_id => $2::uuid, p_split_method => 'EQUAL', p_note => '', p_idempotency_key => $3::uuid, p_splits => $4::jsonb) AS id`,
  [event, asha, crypto.randomUUID(), half])).rows[0].id
  const editExpense = expense => db.query(`SELECT update_expense(p_expense_id => $1::uuid, p_title => 'Late lunch', p_amount_paise => 1000::bigint, p_expense_date => '2026-12-27'::date,
    p_payment_source => 'MEMBER', p_paid_by_member_id => $2::uuid, p_split_method => 'EQUAL', p_note => '', p_splits => $3::jsonb)`, [expense, asha, half])
  const funds = action => db.query(`SELECT ${action}($1::uuid, $2::uuid, 100::bigint, '', $3::uuid)`, [event, asha, crypto.randomUUID()])
  await login(owner)
  const othersExpense = await addExpense()
  await db.query("SELECT add_funds($1::uuid, $2::uuid, 5000::bigint, '', $3::uuid)", [event, asha, crypto.randomUUID()])
  const moveCash = (type, amount, { member = asha, key = crypto.randomUUID(), note = '' } = {}) => db.query('SELECT move_cash($1::uuid, $2::uuid, $3, $4::bigint, $5, $6::uuid) AS id', [event, member, type, amount, note, key])
  /** A wallet expense. Leave out `cash` to call it like an app version that does not know about held money. */
  const buy = async (amount, cash, paid = true) => (await db.query(`SELECT create_expense(p_trip_id => $1::uuid, p_title => 'Snacks', p_amount_paise => $2::bigint, p_expense_date => '2026-12-29'::date,
    p_payment_source => 'TRIP_WALLET', p_paid_by_member_id => NULL::uuid, p_split_method => 'EQUAL', p_note => '', p_idempotency_key => $3::uuid, p_splits => $4::jsonb, p_is_paid => $5::boolean${cash === undefined ? '' : ', p_cash_member_id => $6::uuid'}) AS id`,
  [event, amount, crypto.randomUUID(), JSON.stringify([{ member_id: ravi, amount_paise: amount }]), paid, ...(cash === undefined ? [] : [cash])])).rows[0].id
  const editBuy = (expense, amount, cash, source = 'TRIP_WALLET') => db.query(`SELECT update_expense(p_expense_id => $1::uuid, p_title => 'Snacks', p_amount_paise => $2::bigint, p_expense_date => '2026-12-29'::date,
    p_payment_source => $3, p_paid_by_member_id => $4::uuid, p_split_method => 'EQUAL', p_note => '', p_splits => $5::jsonb${cash === undefined ? '' : ', p_cash_member_id => $6::uuid'})`,
  [expense, amount, source, source === 'MEMBER' ? ravi : null, JSON.stringify([{ member_id: ravi, amount_paise: amount }]), ...(cash === undefined ? [] : [cash])])
  await moveCash('GIVE', 1000)
  const othersPurchase = await buy(100, asha)
  await db.query("SELECT add_trip_admin_by_email($1::uuid, 'admin@example.test', $2::text[])", [event, ['expenses.add']])
  await login(admin)
  const ownExpense = await addExpense()

  // Each write is undone, so every preset starts from the same event. A refusal is an access error or no matching row.
  const allowed = async write => {
    await db.exec('BEGIN')
    try {
      const result = await write()
      await db.exec('SET CONSTRAINTS ALL IMMEDIATE')
      return result?.rows ? result.rows.length > 0 : true
    } catch (error) {
      // Outsiders cannot see the expense, so the member check answers before the access rules do.
      if (error.code !== '42501' && !/Members must belong/.test(error.message)) throw error
      return false
    } finally { await db.exec('ROLLBACK') }
  }
  const row = (text, values) => () => db.query(`${text} RETURNING *`, values)
  const writes = {
    'expenses.add': addExpense,
    'edit own': () => editExpense(ownExpense),
    'edit other': () => editExpense(othersExpense),
    'edit own directly': row("UPDATE expenses SET title = 'x' WHERE id = $1", [ownExpense]),
    'edit other directly': row("UPDATE expenses SET title = 'x' WHERE id = $1", [othersExpense]),
    'delete own': row('DELETE FROM expenses WHERE id = $1', [ownExpense]),
    'delete other': row('DELETE FROM expenses WHERE id = $1', [othersExpense]),
    'change own payers': row('UPDATE expense_payers SET member_id = $2 WHERE expense_id = $1', [ownExpense, ravi]),
    'add own payer': row('INSERT INTO expense_payers (expense_id, member_id, amount_paise) VALUES ($1, $2, 100)', [ownExpense, ravi]),
    'add other payer': row('INSERT INTO expense_payers (expense_id, member_id, amount_paise) VALUES ($1, $2, 100)', [othersExpense, ravi]),
    'members.add': row("INSERT INTO trip_members (trip_id, name) VALUES ($1, 'New')", [event]),
    'members.edit': row("UPDATE trip_members SET name = 'x' WHERE id = $1", [asha]),
    'members.delete': row('DELETE FROM trip_members WHERE id = $1', [spare]),
    'add group': row("INSERT INTO trip_member_groups (trip_id, name, amount_paise) VALUES ($1, 'New', 50000)", [event]),
    'edit group': row("UPDATE trip_member_groups SET name = 'x', amount_paise = 60000 WHERE id = $1", [group]),
    'delete group': row('DELETE FROM trip_member_groups WHERE id = $1', [group]),
    'categories.add': row("INSERT INTO expense_categories (trip_id, name) VALUES ($1, 'New')", [event]),
    'categories.edit': row("UPDATE expense_categories SET name = 'x' WHERE id = $1", [category]),
    'categories.delete': row('DELETE FROM expense_categories WHERE id = $1', [category]),
    'wallet.add': () => funds('add_funds'),
    'wallet.withdraw': () => funds('remove_funds'),
    'give wallet money': () => moveCash('GIVE', 100),
    'take wallet money back': () => moveCash('RETURN', 100),
    'buy with held money': () => buy(100, asha),
    'change whose money paid': () => editBuy(othersPurchase, 100, null),
    'give money directly': row("INSERT INTO cash_handovers (trip_id, member_id, type, amount_paise, idempotency_key, created_by) VALUES ($1, $2, 'GIVE', 1, gen_random_uuid(), auth.uid())", [event, asha]),
    'clear whose money paid directly': row('DELETE FROM expense_cash WHERE expense_id = $1', [othersPurchase]),
    'delete wallet entry': row('DELETE FROM fund_transactions WHERE trip_id = $1', [event]),
    'rename event': row("UPDATE trips SET name = 'x', kind = 'WEDDING' WHERE id = $1", [event]),
    'change rounding': row("UPDATE trips SET rounding_mode = 'CEIL', show_estimated_per_head = false, per_head_paise = 50000 WHERE id = $1", [event]),
    'turn sharing off': row('UPDATE trips SET share_enabled = false WHERE id = $1', [event]),
    'change link and PIN': row("UPDATE trips SET share_token = 'new', share_pin = '1' WHERE id = $1", [event]),
    'close the event': row('UPDATE trips SET closed_at = now() WHERE id = $1', [event]),
    'show the split on the shared link': row('UPDATE trips SET share_show_split = true WHERE id = $1', [event]),
    'hide people on the shared link': row('UPDATE trips SET share_show_people = false WHERE id = $1', [event]), 'hide the amount per head there': row('UPDATE trips SET share_show_per_head = false WHERE id = $1', [event]),
    'add receipt': row("INSERT INTO storage.objects (bucket_id, name) VALUES ('receipts', $1)", [`${event}/new.png`]),
    'delete receipt': row("DELETE FROM storage.objects WHERE name = $1", [`${event}/old.png`]),
    'invent expense history': row("INSERT INTO audit_logs (trip_id, actor_user_id, entity_type, entity_id, action) VALUES ($1, $2, 'EXPENSE', $1, 'UPDATE')", [event, admin]),
    'invent member history': row("INSERT INTO audit_logs (trip_id, actor_user_id, entity_type, entity_id, action) VALUES ($1, $2, 'MEMBER', $1, 'UPDATE')", [event, admin]),
    'raise own access': row('UPDATE trip_admins SET permissions = trip_permission_keys() WHERE trip_id = $1', [event]),
    'add a co-admin': row('INSERT INTO trip_admins (trip_id, user_id) VALUES ($1, $2)', [event, outsider]),
    'remove a co-admin': row('DELETE FROM trip_admins WHERE trip_id = $1', [event]),
    'delete event': row('DELETE FROM trips WHERE id = $1', [event]),
  }
  // Which permission each write needs; any one of the list is enough. An empty list means owner only.
  const needs = {
    'edit own': ['expenses.edit', 'expenses.edit_own'], 'edit other': ['expenses.edit'],
    'edit own directly': ['expenses.edit', 'expenses.edit_own'], 'edit other directly': ['expenses.edit'],
    'delete own': ['expenses.delete', 'expenses.delete_own'], 'delete other': ['expenses.delete'],
    'change own payers': ['expenses.edit', 'expenses.edit_own'], 'add own payer': ['expenses.edit', 'expenses.edit_own'], 'add other payer': ['expenses.edit'],
    'give wallet money': ['wallet.withdraw'], 'take wallet money back': ['wallet.add'], 'buy with held money': ['expenses.add'],
    'change whose money paid': ['expenses.edit'], 'give money directly': ['wallet.withdraw'], 'clear whose money paid directly': ['expenses.edit'],
    'add group': ['members.add'], 'edit group': ['members.edit'], 'delete group': ['members.delete'], 'delete wallet entry': [],
    'rename event': ['settings'], 'change rounding': ['settings'], 'turn sharing off': ['sharing'], 'change link and PIN': ['sharing'],
    'close the event': ['settings'], 'show the split on the shared link': ['sharing'], 'hide people on the shared link': ['sharing'], 'hide the amount per head there': ['sharing'],
    'add receipt': ['expenses.add', 'expenses.edit', 'expenses.edit_own'], 'delete receipt': ['expenses.edit'],
    'invent expense history': ['expenses.add', 'expenses.edit', 'expenses.edit_own'], 'invent member history': [],
    'raise own access': [], 'add a co-admin': [], 'remove a co-admin': [], 'delete event': [],
  }
  await db.exec('RESET ROLE')
  await db.query("INSERT INTO storage.objects (bucket_id, name) VALUES ('receipts', $1)", [`${event}/old.png`])
  const setAccess = async permissions => {
    await login(owner)
    assert.equal((await db.query('UPDATE trip_admins SET permissions = $2 WHERE trip_id = $1 RETURNING user_id', [event, permissions])).rows.length, 1)
    await login(admin)
  }
  // Every preset, then every permission alone, so no permission quietly brings another with it.
  const accessLists = [...PRESETS.map(preset => [preset.id, preset.permissions]), ...PERMISSIONS.map(key => [`only ${key}`, [key]])]
  for (const [name, permissions] of accessLists) {
    await setAccess(permissions)
    for (const [write, run] of Object.entries(writes)) {
      const expected = (needs[write] || [write]).some(key => permissions.includes(key))
      assert.equal(await allowed(run), expected, `${name}: ${write} should be ${expected ? 'allowed' : 'refused'}`)
    }
    assert.equal((await db.query('SELECT count(*)::int AS n FROM expenses WHERE trip_id = $1', [event])).rows[0].n, 3, `${name}: can still see the event`)
    assert.equal((await db.query('SELECT (SELECT count(*) FROM cash_handovers)::int + (SELECT count(*) FROM expense_cash)::int AS n')).rows[0].n, 2, `${name}: can see who holds wallet money`)
  }
  await login(owner)
  for (const [write, run] of Object.entries(writes)) {
    if (write.startsWith('invent')) continue // These rows name the co-admin as the author.
    assert.equal(await allowed(run), true, `the owner can always: ${write}`)
  }

  // Making someone else's expense your own would get around "delete only their own".
  await setAccess(['expenses.edit', 'expenses.delete_own'])
  await assert.rejects(db.query('UPDATE expenses SET created_by = $2 WHERE id = $1', [othersExpense, admin]), /cannot be changed/)
  await assert.rejects(db.query('UPDATE expenses SET trip_id = $2 WHERE id = $1', [othersExpense, trip]), /cannot be changed/)
  // The lock that keeps two withdrawals from using the same money must still find the event.
  await setAccess(['wallet.withdraw'])
  await db.exec('BEGIN')
  assert.equal((await db.query('SELECT 1 FROM trips WHERE id = $1 FOR UPDATE', [event])).rows.length, 1, 'a co-admin without settings access can still lock the event')
  await db.exec('ROLLBACK')

  await login(owner)
  await assert.rejects(db.query("UPDATE trip_admins SET permissions = '{everything}' WHERE trip_id = $1", [event]), /trip_admins_permissions_known/)
  const listed = (await db.query('SELECT * FROM get_trip_admins($1::uuid)', [event])).rows
  assert.deepEqual(listed.map(item => [item.email, item.permissions]), [['admin@example.test', ['wallet.withdraw']]])
  const accessEntry = (await db.query("SELECT * FROM get_trip_audit_logs($1::uuid, $2::uuid)", [event, admin])).rows[0]
  assert.deepEqual([accessEntry.action, accessEntry.before_data.permissions, accessEntry.after_data.permissions], ['UPDATE', ['expenses.edit', 'expenses.delete_own'], ['wallet.withdraw']], 'access changes are in the history')
  await db.query("SELECT add_trip_admin_by_email($1::uuid, 'admin@example.test', $2::text[])", [event, ['settings']])
  await db.query("SELECT add_trip_admin_by_email($1::uuid, 'admin@example.test')", [event])
  assert.deepEqual((await db.query('SELECT permissions FROM trip_admins WHERE trip_id = $1', [event])).rows, [{ permissions: ['settings'] }], 'adding someone again only changes access when it is given')
  await db.query("SELECT add_trip_admin_by_email($1::uuid, 'other@example.test')", [event])
  assert.deepEqual((await db.query('SELECT permissions FROM trip_admins WHERE trip_id = $1 AND user_id = $2', [event, outsider])).rows[0].permissions, [...PERMISSIONS], 'older app versions still add co-admins with full access')
  await login(outsider)
  assert.equal(await allowed(writes['edit other']), true)
  await db.exec('RESET ROLE')
  await db.query('DELETE FROM trip_admins WHERE trip_id = $1 AND user_id = $2', [event, outsider])
  await login(outsider)
  for (const [write, run] of Object.entries(writes)) assert.equal(await allowed(run), false, `someone who is not a co-admin cannot: ${write}`)
  const heldRows = 'SELECT (SELECT count(*) FROM cash_handovers)::int + (SELECT count(*) FROM expense_cash)::int AS n'
  assert.equal((await db.query(heldRows)).rows[0].n, 0, 'outsiders cannot see who holds wallet money')
  await login('', 'anon', { 'x-share-token': 'preset-token' })
  assert.equal((await db.query('SELECT count(*)::int AS n FROM expenses')).rows[0].n, 3, 'the shared link still shows the expenses')
  const visibleSplits = async () => { await login('', 'anon', { 'x-share-token': 'preset-token' }); return (await db.query('SELECT count(*)::int AS n FROM expense_splits')).rows[0].n }
  assert.equal(await visibleSplits(), 0, 'the shared link does not show how expenses are split')
  await login(owner)
  await db.query('UPDATE trips SET share_show_split = true WHERE id = $1', [event])
  assert.equal(await visibleSplits(), 5, 'unless an admin turned that on')
  for (const table of ['cash_handovers', 'expense_cash']) await assert.rejects(db.query(`SELECT * FROM ${table}`), /permission denied/, `the shared link cannot read ${table}`)
  for (const call of ['wallet_in_hand($1::uuid)', 'cash_left($1::uuid, $1::uuid)', 'person_sums($1::uuid)', 'sponsored_parts($1::uuid)']) await assert.rejects(db.query(`SELECT ${call}`, [event]), /permission denied/)
  await assert.rejects(moveCash('GIVE', 1), /permission denied/)

  // The shared link gets correct balances without being told who still has wallet money. Asha was given 1000 and spent 100 of it, and paid 2000 from their own pocket.
  const visitor = async (headers = { 'x-share-token': 'preset-token' }) => {
    await login('', 'anon', headers)
    return (await db.query('SELECT * FROM shared_person_money()')).rows.map(item => [item.member_id, Number(item.own_paid_paise), Number(item.kept_paise)]).sort()
  }
  assert.deepEqual(await visitor(), [[asha, 2000, 900]], 'given money pays only for what it was chosen for, and only people who were given money are listed')
  /** Gives money, or changes the event, only for this one look at the shared page. */
  const visitorAfter = async (change, headers) => {
    await db.exec('BEGIN')
    try {
      await db.exec('RESET ROLE')
      for (const [text, ...values] of change) await db.query(text, values)
      return await visitor(headers)
    } finally { await db.exec('ROLLBACK') }
  }
  const handOver = (member, type, amount) => ['INSERT INTO cash_handovers (trip_id, member_id, type, amount_paise, idempotency_key, created_by) VALUES ($1, $2, $3, $4, gen_random_uuid(), $5)', event, member, type, amount, owner]
  assert.deepEqual(await visitorAfter([handOver(ravi, 'GIVE', 4000)]), [[asha, 2000, 900], [ravi, 0, 0]], 'money that still has to be spent or returned is not shown')
  // Asha put 5000 in the wallet and paid 2000, with a share of 1000, so up to 6000 in hand is money Asha gets back anyway.
  assert.deepEqual(await visitorAfter([handOver(asha, 'GIVE', 3000)]), [[asha, 2000, 3900]])
  assert.deepEqual(await visitorAfter([handOver(asha, 'GIVE', 9000)]), [[asha, 2000, 6000]])
  assert.deepEqual(await visitorAfter([handOver(asha, 'GIVE', 3000), handOver(asha, 'RETURN', 3950)]), [[asha, 2050, 0]], 'someone who spent more than they were given paid the rest themselves')
  assert.deepEqual(await visitorAfter([['UPDATE expenses SET is_paid = false WHERE trip_id = $1', event]]), [[asha, 0, 1000]], 'estimates do not use money')
  assert.deepEqual(await visitorAfter([['UPDATE fund_transactions SET status = \'VOIDED\' WHERE trip_id = $1', event], ['UPDATE expenses SET is_paid = false WHERE trip_id = $1', event]]), [[asha, 0, 0]], 'without own money, nothing of it is theirs to keep')
  assert.deepEqual(await visitor({ 'x-share-token': 'wrong' }), [], 'a wrong link gets nothing')
  assert.deepEqual(await visitor({}), [], 'no link gets nothing')
  assert.deepEqual(await visitorAfter([['UPDATE trips SET share_enabled = false WHERE id = $1', event]]), [], 'sharing that is off gets nothing')
  const withPin = [["UPDATE trips SET share_pin = '1234' WHERE id = $1", event]]
  assert.deepEqual(await visitorAfter(withPin), [], 'a missing PIN gets nothing')
  assert.deepEqual(await visitorAfter(withPin, { 'x-share-token': 'preset-token', 'x-share-pin': '9999' }), [], 'a wrong PIN gets nothing')
  assert.deepEqual(await visitorAfter(withPin, { 'x-share-token': 'preset-token', 'x-share-pin': '1234' }), [[asha, 2000, 900]])

  // The overview for the shared page. What an admin hides is not sent at all.
  const overviewAfter = async (changes, headers = { 'x-share-token': 'preset-token' }) => {
    await db.exec('BEGIN')
    try {
      await db.exec('RESET ROLE')
      for (const [text, ...values] of changes) await db.query(text, values)
      await login('', 'anon', headers)
      const { overview } = (await db.query('SELECT shared_overview() AS overview')).rows[0]
      const rows = async table => (await db.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n
      return { overview, funds: await rows('fund_transactions'), splits: await rows('expense_splits'), money: (await db.query('SELECT * FROM shared_person_money()')).rows.length }
    } finally { await db.exec('ROLLBACK') }
  }
  const shows = (...values) => [['UPDATE trips SET share_show_people = $2, share_show_per_head = $3, share_show_split = $4 WHERE id = $1', event, ...values]]
  const usual = await overviewAfter(shows(true, true, false))
  // Asha and Ravi paid 2000 and 100 with their own money and the wallet got 5000. 900 of the given money is Asha's to keep.
  assert.deepEqual(Object.keys(usual.overview).sort(), ['collected', 'groups', 'left', 'people'])
  assert.deepEqual(usual.overview.people.find(item => item.member_id === asha), { member_id: asha, own_paid_paise: 2000, kept_paise: 900, costs_paise: 1000 })
  assert.deepEqual([usual.overview.groups.length > 0, usual.funds > 0, usual.splits, usual.money], [true, true, 0, 1], 'at first people and amounts per head show, and no split')
  const hidden = await overviewAfter(shows(false, false, false))
  assert.deepEqual(hidden, { overview: { collected: usual.overview.collected, left: usual.overview.left, people: null, groups: null }, funds: 0, splits: 0, money: 0 }, 'with everything hidden only the totals are left')
  assert.deepEqual([(await overviewAfter(shows(true, false, false))).overview.groups, (await overviewAfter(shows(false, true, false))).overview.people], [null, null], 'each part is hidden on its own')
  const onlySplit = await overviewAfter(shows(false, true, true))
  assert.deepEqual([onlySplit.splits > 0, onlySplit.overview.people, onlySplit.funds], [true, null, 0], 'the split does not show people')
  for (const headers of [{}, { 'x-share-token': 'wrong' }]) assert.equal((await overviewAfter([], headers)).overview, null, 'without the right link there is no overview')
  assert.equal((await overviewAfter([['UPDATE trips SET share_enabled = false WHERE id = $1', event]])).overview, null, 'sharing that is off has no overview')
  const withPinNow = [["UPDATE trips SET share_pin = '1234' WHERE id = $1", event]]
  assert.deepEqual([(await overviewAfter(withPinNow)).overview, (await overviewAfter(withPinNow, { 'x-share-token': 'preset-token', 'x-share-pin': '1234' })).overview?.left], [null, usual.overview.left], 'and a PIN is checked')

  // Sponsors: a person with a label.
  await login(owner)
  for (const label of ['', '   ', 'x'.repeat(31)]) await assert.rejects(db.query("INSERT INTO trip_members (trip_id, name, sponsor_label) VALUES ($1, 'ABC Traders', $2)", [event, label]), /sponsor_label/)
  const sponsor = (await db.query("INSERT INTO trip_members (trip_id, name, sponsor_label) VALUES ($1, 'ABC Traders', 'Sponsor') RETURNING id", [event])).rows[0].id
  await db.query("UPDATE trip_members SET sponsor_label = 'Gold sponsor' WHERE id = $1", [sponsor])
  const labels = (await db.query('SELECT * FROM get_trip_audit_logs($1::uuid, $2::uuid)', [event, sponsor])).rows.map(entry => [entry.action, entry.before_data?.sponsor_label, entry.after_data.sponsor_label])
  assert.deepEqual(labels, [['UPDATE', 'Sponsor', 'Gold sponsor'], ['CREATE', undefined, 'Sponsor']], 'the label is in the history')
  await login('', 'anon', { 'x-share-token': 'preset-token' })
  assert.deepEqual((await db.query('SELECT name, sponsor_label FROM trip_members WHERE sponsor_label IS NOT NULL')).rows, [{ name: 'ABC Traders', sponsor_label: 'Gold sponsor' }], 'the shared link shows sponsors')
  await login(owner)

  // Their money lowers the share of everyone who has one. Ravi: 2 x 500 and 100, Asha: 2 x 500. So with 600, each pays 300 less.
  await db.exec('RESET ROLE')
  const parts = async () => Object.fromEntries((await db.query('SELECT * FROM sponsored_parts($1::uuid)', [event])).rows.map(item => [item.member_id, Number(item.amount_paise)]))
  assert.deepEqual(await parts(), { [asha]: 0, [ravi]: 0 })
  const sponsorGives = amount => ["INSERT INTO fund_transactions (trip_id, member_id, transaction_type, amount_paise, idempotency_key, created_by) VALUES ($1, $2, 'ADD', $3, gen_random_uuid(), $4)", event, sponsor, amount, owner]
  assert.deepEqual((await visitorAfter([sponsorGives(600), handOver(asha, 'GIVE', 9000)])), [[asha, 2000, 6300]], 'with sponsor money, more of what someone has in hand is theirs to keep')
  await login(owner)
  await db.query('DELETE FROM trip_members WHERE id = $1', [sponsor])

  // Wallet money given to a buyer. Starts with 5000 in the wallet, 1000 given to Asha and 100 of that spent.
  await login(owner)
  const held = async (member = asha) => {
    const { hand, left } = (await db.query('SELECT wallet_in_hand($1::uuid) AS hand, cash_left($1::uuid, $2::uuid) AS left', [event, member])).rows[0]
    return [Number(hand), Number(left)]
  }
  assert.deepEqual(await held(), [4000, 900], 'a purchase uses the money of the person who holds it, not the wallet')
  await assert.rejects(moveCash('GIVE', 4001), /not enough money in the wallet/)
  await assert.rejects(moveCash('RETURN', 901), /does not have that much/)
  await assert.rejects(moveCash('RETURN', 1, { member: ravi }), /does not have that much/)
  for (const amount of [0, -5]) for (const type of ['GIVE', 'RETURN']) await assert.rejects(moveCash(type, amount), /Invalid amount/)
  await assert.rejects(moveCash('LEND', 5), /Invalid type/)
  await assert.rejects(moveCash('GIVE', 5, { member: foreign }), /Members must belong/)
  await assert.rejects(buy(100, foreign), /Members must belong/)
  await assert.rejects(db.query("SELECT remove_funds($1::uuid, $2::uuid, 4001::bigint, '', $3::uuid)", [event, asha, crypto.randomUUID()]), /Insufficient funds/, 'money people hold cannot be withdrawn')
  const giveKey = crypto.randomUUID()
  const giveId = (await moveCash('GIVE', 4000, { member: ravi, key: giveKey, note: 'Groceries' })).rows[0].id
  assert.equal((await moveCash('GIVE', 4000, { member: ravi, key: giveKey })).rows[0].id, giveId, 'giving twice with one key is idempotent')
  assert.deepEqual([await held(), await held(ravi)], [[0, 900], [0, 4000]])
  const eventHistory = async entity => (await db.query('SELECT * FROM get_trip_audit_logs($1::uuid, $2::uuid)', [event, entity])).rows
  assert.deepEqual((await eventHistory(giveId)).map(entry => [entry.entity_type, entry.action, entry.after_data.member_name, entry.after_data.amount_paise, entry.after_data.note]), [['CASH', 'GIVE_CASH', 'Ravi', 4000, 'Groceries']])
  await moveCash('RETURN', 4000, { member: ravi })
  assert.deepEqual(await held(ravi), [4000, 0])

  // Spending more than was given is recorded, and giving the difference settles it.
  const large = await buy(1000, asha)
  assert.deepEqual(await held(), [4000, -100])
  await assert.rejects(moveCash('RETURN', 1), /does not have that much/)
  await moveCash('GIVE', 100)
  assert.deepEqual(await held(), [3900, 0])
  await buy(500, asha, false)
  assert.deepEqual(await held(), [3900, 0], 'an estimate does not use held money')

  const holder = async expense => (await db.query('SELECT member_id FROM expense_cash WHERE expense_id = $1', [expense])).rows[0]?.member_id
  await editBuy(large, 600)
  assert.equal(await holder(large), asha, 'an edit from an older app version keeps the person')
  assert.deepEqual(await held(), [3900, 400])
  await editBuy(large, 600, ravi)
  assert.deepEqual([await holder(large), await held(), await held(ravi)], [ravi, [3900, 1000], [3900, -600]])
  const [changed] = await eventHistory(large)
  assert.deepEqual([changed.before_data.cash_member_name, changed.after_data.cash_member_name], ['Asha', 'Ravi'], 'history shows whose money paid')
  await editBuy(large, 600, null)
  assert.deepEqual([await holder(large), await held()], [undefined, [3300, 1000]], 'NULL means straight from the wallet')
  assert.ok(!('cash_member_id' in (await eventHistory(large))[0].after_data))
  await editBuy(large, 600, asha)
  await editBuy(large, 600, asha, 'MEMBER')
  assert.deepEqual([await holder(large), await held()], [undefined, [3900, 1000]], 'an expense a member paid never uses held money')
  await assert.rejects(db.query('INSERT INTO expense_cash (expense_id, member_id) VALUES ($1, $2)', [large, asha]), /Given money can only pay/)

  // One expense paid with given money and own money together. Asha has 1000 of given money left, Ravi has none.
  const together = (payers, { expense, source = 'MEMBER', cash } = {}) => {
    const amount = payers.reduce((sum, payer) => sum + payer.amount_paise, 0)
    const values = [expense ?? event, amount, source, payers[0].member_id, JSON.stringify([{ member_id: ravi, amount_paise: amount }]), JSON.stringify(payers)]
    const shared = "p_title => 'Fireworks', p_amount_paise => $2::bigint, p_expense_date => '2026-12-30'::date, p_payment_source => $3, p_paid_by_member_id => $4::uuid, p_split_method => 'EQUAL', p_note => '', p_splits => $5::jsonb, p_payers => $6::jsonb"
    return expense ? db.query(`SELECT update_expense(p_expense_id => $1::uuid, ${shared}${cash === undefined ? '' : `, p_cash_member_id => ${cash === null ? 'NULL' : `'${cash}'`}`})`, values)
      : db.query(`SELECT create_expense(p_trip_id => $1::uuid, ${shared}, p_idempotency_key => gen_random_uuid()) AS id`, values)
  }
  const givenParts = async expense => (await db.query('SELECT member_id, amount_paise::int AS given FROM expense_cash WHERE expense_id = $1 ORDER BY amount_paise DESC', [expense])).rows.map(row => [row.member_id, row.given])
  const split = (await together([{ member_id: asha, amount_paise: 900, given_paise: 700 }])).rows[0].id
  assert.deepEqual([await givenParts(split), await held()], [[[asha, 700]], [3900, 300]], 'only the given part uses given money')
  assert.deepEqual((await eventHistory(split))[0].after_data.payers, [{ name: 'Asha', member_id: asha, amount_paise: 900, given_paise: 700 }], 'the history shows the given part')
  // Asha: 2000 + 200 of this one from their own pocket.
  assert.deepEqual((await visitorAfter([])).find(([id]) => id === asha), [asha, 2200, 300])
  await login(owner)
  await together([{ member_id: asha, amount_paise: 800 }], { expense: split })
  assert.deepEqual([await givenParts(split), await held()], [[[asha, 700]], [3900, 300]], 'an edit from an older app version keeps the given part')
  await together([{ member_id: asha, amount_paise: 500 }], { expense: split })
  assert.deepEqual(await givenParts(split), [[asha, 500]], 'as far as it still fits')
  await together([{ member_id: ravi, amount_paise: 500 }], { expense: split })
  assert.deepEqual([await givenParts(split), await held()], [[], [3900, 1000]], 'and not for someone else')
  await together([{ member_id: asha, amount_paise: 600, given_paise: 400 }, { member_id: ravi, amount_paise: 300, given_paise: 100 }], { expense: split })
  assert.deepEqual([await givenParts(split), await held(), await held(ravi)], [[[asha, 400], [ravi, 100]], [3900, 600], [3900, -100]], 'several people can each use given money')
  await together([{ member_id: asha, amount_paise: 600, given_paise: 0 }, { member_id: ravi, amount_paise: 300, given_paise: 0 }], { expense: split })
  assert.deepEqual([await givenParts(split), await held()], [[], [3900, 1000]], 'zero means all own money')
  for (const given_paise of [901, -1]) await assert.rejects(together([{ member_id: asha, amount_paise: 900, given_paise }]), /Given money can only pay|amount_paise_check/)
  await assert.rejects(db.query('INSERT INTO expense_cash (expense_id, member_id, amount_paise) VALUES ($1, $2, 901)', [split, asha]), /Given money can only pay/)
  // The way it was saved before, changed by the version before this one, which names the person as the payer.
  const whole = await buy(400, asha)
  assert.deepEqual(await held(), [3900, 600])
  await assert.rejects(db.query('INSERT INTO expense_cash (expense_id, member_id) VALUES ($1, $2)', [whole, ravi]), /given money of one person/)
  await together([{ member_id: asha, amount_paise: 450 }], { expense: whole, cash: null })
  assert.deepEqual([await givenParts(whole), await held()], [[[asha, 400]], [3900, 600]], 'what given money paid for stays paid with it')
  await together([{ member_id: asha, amount_paise: 450 }], { expense: whole, source: 'TRIP_WALLET' })
  assert.deepEqual([await givenParts(whole), await held()], [[], [3450, 1000]], 'straight from the wallet leaves nobody behind')
  for (const expense of [split, whole]) await db.query('DELETE FROM expenses WHERE id = $1', [expense])

  for (const change of ['UPDATE cash_handovers SET amount_paise = 1', 'DELETE FROM cash_handovers', 'UPDATE expense_cash SET member_id = NULL']) await assert.rejects(db.query(change), /permission denied/, 'even the owner cannot rewrite who held money')
  await moveCash('GIVE', 1, { member: spare })
  await assert.rejects(db.query('DELETE FROM trip_members WHERE id = $1', [spare]), /financial history/, 'a member who held money can only be disabled')

  // A closed event: nothing that changes a share can be saved, whoever does it and however. Payments can.
  const patron = (await db.query("INSERT INTO trip_members (trip_id, name, sponsor_label) VALUES ($1, 'ABC Traders', 'Sponsor') RETURNING id", [event])).rows[0].id
  const fundsFor = (action, member) => db.query(`SELECT ${action}($1::uuid, $2::uuid, 100::bigint, '', $3::uuid)`, [event, member, crypto.randomUUID()])
  await fundsFor('add_funds', patron)
  const close = async value => { await login(owner); await db.query('UPDATE trips SET closed_at = $2 WHERE id = $1', [event, value]) }
  await close('2027-01-01T18:00:00Z')
  // Co-admins can only change splits through the app's functions, so this is tried with all rights. The rollback gives them back.
  const withAllRights = (text, values) => async () => { await db.exec('RESET ROLE'); assert.ok((await db.query(`${text} RETURNING 1`, values)).rows.length) }
  const locked = {
    'add an expense': addExpense, 'edit an expense': () => editExpense(othersExpense), 'buy with given money': () => buy(100, asha), 'change whose money paid': () => editBuy(othersPurchase, 100, null),
    'edit it directly': () => db.query("UPDATE expenses SET title = 'x' WHERE id = $1", [othersExpense]), 'delete it': () => db.query('DELETE FROM expenses WHERE id = $1', [othersExpense]),
    'change a split': withAllRights('UPDATE expense_splits SET member_id = $2 WHERE expense_id = $1 AND member_id = $3', [othersExpense, spare, ravi]), 'delete a split': withAllRights('DELETE FROM expense_splits WHERE expense_id = $1', [othersExpense]),
    'change a payer': withAllRights('UPDATE expense_payers SET member_id = $2 WHERE expense_id = $1', [othersExpense, ravi]), 'use no given money': withAllRights('DELETE FROM expense_cash WHERE expense_id = $1', [othersPurchase]),
    'add sponsor money': () => fundsFor('add_funds', patron), 'give sponsor money back': () => fundsFor('remove_funds', patron), 'hand sponsor money over': () => moveCash('GIVE', 1, { member: patron }),
    'move sponsor money to a person': withAllRights('UPDATE fund_transactions SET member_id = $2 WHERE member_id = $1', [patron, asha]),
    'make someone a sponsor': () => db.query("UPDATE trip_members SET sponsor_label = 'Sponsor' WHERE id = $1", [spare]), 'make a sponsor a person': () => db.query('UPDATE trip_members SET sponsor_label = NULL WHERE id = $1', [patron]),
  }
  const refused = async run => {
    await db.exec('BEGIN')
    try { await run(); return 'saved' } catch (error) { return error.message } finally { await db.exec('ROLLBACK') }
  }
  for (const [name, run] of Object.entries(locked)) assert.match(await refused(run), /^This event is closed\. Open it again/, `in a closed event nobody can: ${name}`)
  const possible = {
    'collect money': () => fundsFor('add_funds', asha), 'give money back': () => fundsFor('remove_funds', asha), 'give event money': () => moveCash('GIVE', 1, { member: spare }), 'take event money back': () => moveCash('RETURN', 1),
    'rename a person': () => db.query("UPDATE trip_members SET name = 'x', status = 'INACTIVE' WHERE id = $1", [asha]), 'rename a sponsor': () => db.query("UPDATE trip_members SET sponsor_label = 'Partner' WHERE id = $1", [patron]),
    'rename the event': () => db.query("UPDATE trips SET name = 'x' WHERE id = $1", [event]),
  }
  for (const [name, run] of Object.entries(possible)) assert.equal(await refused(run), 'saved', `in a closed event it is still possible to: ${name}`)
  assert.equal((await eventHistory(event))[0].after_data.closed_at.slice(0, 10), '2027-01-01', 'closing is in the history')
  await close(null)
  for (const [name, run] of Object.entries(locked)) assert.equal(await refused(run), 'saved', `after opening it again: ${name}`)
  await close('2027-01-01T18:00:00Z')
  await db.query('DELETE FROM trips WHERE id = $1', [event])
  await db.exec('RESET ROLE')
  assert.equal((await db.query(heldRows)).rows[0].n, 0, 'deleting a closed event works, and removes its held money too')

  // The database and the app must give the same amounts, for any event. Each of these is made by chance, and the same every time.
  const { module: { personWallets } } = await runnerImport('/src/lib/cash.ts', { configFile: false, logLevel: 'error', resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } } })
  const { module: { sharedOverview } } = await runnerImport('/src/tests/shared-overview.ts', { configFile: false, logLevel: 'error', resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } } })
  let seed = 7
  const random = limit => { seed = (seed * 48271) % 2147483647; return seed % limit }
  const events = 25
  for (let round = 0; round < events; round++) {
    const id = crypto.randomUUID()
    const people = Array.from({ length: 2 + random(6) }, (_, index) => ({ id: crypto.randomUUID(), name: `P${index}`, sponsor_label: index > 1 && random(3) === 0 ? 'Sponsor' : null, status: random(5) ? 'ACTIVE' : 'INACTIVE' }))
    // Some groups have no amount, and some people are in two groups.
    const trip_member_groups = Array.from({ length: random(4) }, (_, index) => ({ id: crypto.randomUUID(), name: `G${index}`, amount_paise: random(3) ? 1000 * (1 + random(5)) : null, member_ids: people.filter(() => random(2)).map(person => person.id), created_at: `2026-12-${20 + random(3)}T10:00:00.000Z` }))
    const [per_head_paise, closed_at] = [random(2) ? 7000 : null, random(4) ? null : '2027-01-01T18:00:00Z']
    const sharing = people.filter(person => !person.sponsor_label)
    const pick = list => list[random(list.length)].id
    const fund_transactions = Array.from({ length: random(8) }, () => ({ member_id: pick(people), transaction_type: random(5) ? 'ADD' : 'REMOVE', amount_paise: 1 + random(9000), status: random(6) ? 'ACTIVE' : 'VOIDED' }))
    const cash_handovers = Array.from({ length: random(5) }, () => ({ member_id: pick(people), type: random(4) ? 'GIVE' : 'RETURN', amount_paise: 1 + random(4000) }))
    const expenses = Array.from({ length: random(7) }, () => {
      const shares = sharing.filter(() => random(3)).map(person => ({ member_id: person.id, amount_paise: 1 + random(5000) }))
      if (!shares.length) shares.push({ member_id: sharing[0].id, amount_paise: 1 + random(5000) })
      const amount_paise = shares.reduce((sum, share) => sum + share.amount_paise, 0)
      const [member, own] = [pick(sharing), random(2) === 0]
      const given_paise = own ? random(3) * Math.floor(amount_paise / 3) : 0
      return { id: crypto.randomUUID(), amount_paise, is_paid: random(6) > 0, status: 'ACTIVE', payment_source: own ? 'MEMBER' : 'TRIP_WALLET', paid_by_member_id: own ? member : null, cash_member_id: !own && random(2) ? member : null,
        expense_payers: own ? [{ member_id: member, amount_paise, given_paise }] : [], expense_splits: shares }
    })
    await db.exec('BEGIN')
    await db.query("INSERT INTO trips (id, owner_id, name, per_head_paise, share_enabled, share_token) VALUES ($1, $2, 'By chance', $3, true, 'by-chance')", [id, owner, per_head_paise])
    for (const person of people) await db.query('INSERT INTO trip_members (id, trip_id, name, sponsor_label, status) VALUES ($1, $2, $3, $4, $5)', [person.id, id, person.name, person.sponsor_label, person.status])
    for (const group of trip_member_groups) await db.query('INSERT INTO trip_member_groups (id, trip_id, name, amount_paise, member_ids, created_at) VALUES ($1, $2, $3, $4, $5, $6)', [group.id, id, group.name, group.amount_paise, group.member_ids, group.created_at])
    for (const fund of fund_transactions) await db.query('INSERT INTO fund_transactions (trip_id, member_id, transaction_type, amount_paise, status, idempotency_key, created_by) VALUES ($1, $2, $3, $4, $5, gen_random_uuid(), $6)', [id, fund.member_id, fund.transaction_type, fund.amount_paise, fund.status, owner])
    for (const item of cash_handovers) await db.query('INSERT INTO cash_handovers (trip_id, member_id, type, amount_paise, idempotency_key, created_by) VALUES ($1, $2, $3, $4, gen_random_uuid(), $5)', [id, item.member_id, item.type, item.amount_paise, owner])
    for (const expense of expenses) {
      await db.query(`INSERT INTO expenses (id, trip_id, title, amount_paise, expense_date, payment_source, paid_by_member_id, split_method, is_paid, created_by, idempotency_key) VALUES ($1, $2, 'x', $3, '2026-12-30', $4, $5, 'CUSTOM', $6, $7, gen_random_uuid())`,
        [expense.id, id, expense.amount_paise, expense.payment_source, expense.paid_by_member_id, expense.is_paid, owner])
      for (const share of expense.expense_splits) await db.query('INSERT INTO expense_splits (expense_id, member_id, amount_paise) VALUES ($1, $2, $3)', [expense.id, share.member_id, share.amount_paise])
      for (const payer of expense.expense_payers) await db.query('INSERT INTO expense_payers (expense_id, member_id, amount_paise) VALUES ($1, $2, $3)', [expense.id, payer.member_id, payer.amount_paise])
      for (const payer of expense.expense_payers) if (payer.given_paise) await db.query('INSERT INTO expense_cash (expense_id, member_id, amount_paise) VALUES ($1, $2, $3)', [expense.id, payer.member_id, payer.given_paise])
      if (expense.cash_member_id) await db.query('INSERT INTO expense_cash (expense_id, member_id) VALUES ($1, $2)', [expense.id, expense.cash_member_id])
    }
    const saved = (await db.query('SELECT s.*, COALESCE(p.amount_paise, 0) AS sponsored FROM person_sums($1::uuid) s LEFT JOIN sponsored_parts($1::uuid) p USING (member_id)', [id])).rows
    await db.query('UPDATE trips SET closed_at = $2 WHERE id = $1', [id, closed_at])
    await login('', 'anon', { 'x-share-token': 'by-chance' })
    const shown = (await db.query('SELECT shared_overview() AS overview')).rows[0].overview
    await db.exec('ROLLBACK')
    const wallets = personWallets({ trip_members: people, fund_transactions, cash_handovers, expenses })
    const inApp = people.map(person => { const { own, putIn, costs, sponsored, inHand, over } = wallets[person.id]; return [person.id, inHand - over, own, putIn, costs, sponsored] }).sort()
    assert.deepEqual(saved.map(item => [item.member_id, ...[item.given_left, item.own, item.put_in, item.costs, item.sponsored].map(Number)]).sort(), inApp, `the app and the database agree, event ${round}`)
    const wanted = sharedOverview({ trip_members: people, trip_member_groups, fund_transactions, cash_handovers, expenses, per_head_paise, closed_at })
    const byPerson = ({ people, ...rest }) => ({ ...rest, people: [...people].sort((a, b) => a.member_id < b.member_id ? -1 : 1) })
    assert.deepEqual(byPerson(shown), byPerson(wanted), `the shared page shows what the app works out, event ${round}`)
  }
  console.log(`Database checks passed: ${migrations.length} migrations; owner/admin writes, idempotency, input validation, stale edits, RLS, PIN sharing, receipt ownership, history protection, wallet refunds, money with people, activity details, paging, UPI access, closed events, the shared overview, sponsor money in ${events} events and ${accessLists.length} co-admin access lists.`)
} finally {
  await db.close()
}
