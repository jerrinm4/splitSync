import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { readFile, readdir } from 'node:fs/promises'
import assert from 'node:assert/strict'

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
  for (const file of migrations) {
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
  await login(owner)
  await saveUpi()
  await db.query('UPDATE trips SET share_enabled = false WHERE id = $1', [trip])
  assert.equal((await visibleUpi()).length, 0, 'turning sharing off hides the collection')
  await login(owner)
  await db.query('UPDATE trips SET share_enabled = true WHERE id = $1', [trip])
  assert.deepEqual((await history()).filter(e => e.entity_type === 'UPI').map(e => e.action), ['UPDATE', 'UPDATE', 'CREATE'])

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
  console.log(`Database checks passed: ${migrations.length} migrations; owner/admin writes, idempotency, input validation, stale edits, RLS, PIN sharing, receipt ownership, history protection, wallet refunds, activity details, paging and UPI access.`)
} finally {
  await db.close()
}
