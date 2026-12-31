-- Given money and own money stay apart, also on one expense: part of it can be paid with wallet money someone was given,
-- and the rest from their own pocket. Nothing that is saved changes: every expense already says which money paid for it.

-- Empty: a wallet expense that was paid completely with this person's given money, as before.
-- An amount: that part of what this person paid for a member expense. The rest was their own money.
ALTER TABLE public.expense_cash ADD COLUMN amount_paise bigint CHECK (amount_paise > 0);
-- Several people can pay for one expense, each with a part from given money.
ALTER TABLE public.expense_cash DROP CONSTRAINT expense_cash_pkey;
ALTER TABLE public.expense_cash ADD PRIMARY KEY (expense_id, member_id);

CREATE OR REPLACE FUNCTION public.check_expense_cash()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE v_trip uuid; v_source text;
BEGIN
  SELECT trip_id, payment_source INTO v_trip, v_source FROM public.expenses WHERE id = NEW.expense_id;
  IF NOT EXISTS (SELECT 1 FROM public.trip_members WHERE id = NEW.member_id AND trip_id = v_trip) THEN
    RAISE EXCEPTION 'Members must belong to this trip';
  END IF;
  IF v_source = 'TRIP_WALLET' THEN
    IF NEW.amount_paise IS NOT NULL OR EXISTS (SELECT 1 FROM public.expense_cash WHERE expense_id = NEW.expense_id AND member_id <> NEW.member_id) THEN
      RAISE EXCEPTION 'A wallet expense uses the given money of one person, for all of it';
    END IF;
  ELSIF NEW.amount_paise IS NULL OR NEW.amount_paise > COALESCE((
    SELECT sum(amount_paise) FROM public.expense_payers WHERE expense_id = NEW.expense_id AND member_id = NEW.member_id), 0) THEN
    RAISE EXCEPTION 'Given money can only pay for what this person paid';
  END IF;
  RETURN NEW;
END;
$$;

-- What this member still has of the money they were given. Below zero when they spent more than that.
CREATE OR REPLACE FUNCTION public.cash_left(p_trip_id uuid, p_member_id uuid)
RETURNS bigint LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT (
    COALESCE((SELECT sum(CASE WHEN h.type = 'GIVE' THEN h.amount_paise ELSE -h.amount_paise END)
      FROM public.cash_handovers h WHERE h.trip_id = p_trip_id AND h.member_id = p_member_id), 0)
    - COALESCE((SELECT sum(COALESCE(c.amount_paise, e.amount_paise)) FROM public.expenses e JOIN public.expense_cash c ON c.expense_id = e.id
      WHERE e.trip_id = p_trip_id AND e.status = 'ACTIVE' AND e.is_paid AND c.member_id = p_member_id), 0)
  )::bigint;
$$;

-- The shared link cannot read who was given money, so it asks for the results it needs to show correct balances:
--   own_paid_paise: what they paid with their own money
--   kept_paise: what they already have in hand of the money they get back
-- Only people who were given money are listed. Keep the same as personWallets() in src/lib/cash.ts.
CREATE OR REPLACE FUNCTION public.shared_person_money()
RETURNS TABLE (member_id uuid, own_paid_paise bigint, kept_paise bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH event AS (
    -- The same check as the policies for the shared link.
    SELECT t.id FROM public.trips t
    WHERE t.share_enabled AND t.share_token = public.get_share_token() AND (t.share_pin IS NULL OR t.share_pin = public.get_share_pin())
  ), paid AS (
    SELECT e.* FROM public.expenses e JOIN event ON event.id = e.trip_id WHERE e.status = 'ACTIVE' AND e.is_paid
  ), with_given AS (
    SELECT c.member_id, COALESCE(c.amount_paise, paid.amount_paise) AS amount_paise FROM paid JOIN public.expense_cash c ON c.expense_id = paid.id
  ), with_own AS (
    SELECT p.member_id, p.amount_paise - COALESCE(c.amount_paise, 0) AS amount_paise
    FROM paid JOIN public.expense_payers p ON p.expense_id = paid.id LEFT JOIN public.expense_cash c ON c.expense_id = paid.id AND c.member_id = p.member_id
    WHERE paid.payment_source = 'MEMBER'
    UNION ALL
    -- Older expenses name one payer on the expense itself.
    SELECT paid.paid_by_member_id, paid.amount_paise FROM paid WHERE paid.payment_source = 'MEMBER' AND paid.paid_by_member_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.expense_payers p WHERE p.expense_id = paid.id)
  ), person AS (
    SELECT m.id,
      COALESCE((SELECT sum(CASE h.type WHEN 'GIVE' THEN h.amount_paise ELSE -h.amount_paise END) FROM public.cash_handovers h WHERE h.member_id = m.id), 0)
        - COALESCE((SELECT sum(g.amount_paise) FROM with_given g WHERE g.member_id = m.id), 0) AS given_left,
      COALESCE((SELECT sum(o.amount_paise) FROM with_own o WHERE o.member_id = m.id), 0) AS own,
      COALESCE((SELECT sum(CASE f.transaction_type WHEN 'ADD' THEN f.amount_paise ELSE -f.amount_paise END) FROM public.fund_transactions f WHERE f.member_id = m.id AND f.status = 'ACTIVE'), 0) AS added,
      COALESCE((SELECT sum(s.amount_paise) FROM paid JOIN public.expense_splits s ON s.expense_id = paid.id WHERE s.member_id = m.id), 0) AS share
    FROM public.trip_members m JOIN event ON event.id = m.trip_id
    WHERE EXISTS (SELECT 1 FROM public.cash_handovers h WHERE h.member_id = m.id)
      OR EXISTS (SELECT 1 FROM public.expense_cash c WHERE c.member_id = m.id)
  )
  -- Someone who spent more than they were given paid the rest themselves.
  SELECT id, (own + greatest(-given_left, 0))::bigint,
    least(greatest(given_left, 0), greatest(own + greatest(-given_left, 0) + added - share, 0))::bigint
  FROM person;
$$;

CREATE OR REPLACE FUNCTION public.expense_snapshot(p_expense_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'title', e.title, 'amount_paise', e.amount_paise, 'expense_date', e.expense_date,
    'payment_source', e.payment_source, 'paid_by_member_id', e.paid_by_member_id,
    'split_method', e.split_method, 'note', COALESCE(e.note, ''), 'is_paid', e.is_paid,
    'receipt_url', e.receipt_url, 'category_id', e.category_id,
    'category_name', (SELECT c.name FROM public.expense_categories c WHERE c.id = e.category_id),
    'splits', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('member_id', s.member_id, 'name', m.name, 'amount_paise', s.amount_paise) ORDER BY m.name, m.id)
      FROM public.expense_splits s JOIN public.trip_members m ON m.id = s.member_id WHERE s.expense_id = e.id
    ), '[]'::jsonb),
    'payers', COALESCE((
      -- The part from given money is only there when there is one, so other entries look as they always did.
      SELECT jsonb_agg(jsonb_build_object('member_id', p.member_id, 'name', m.name, 'amount_paise', p.amount_paise)
        || CASE WHEN g.amount_paise IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('given_paise', g.amount_paise) END ORDER BY m.name, m.id)
      FROM public.expense_payers p JOIN public.trip_members m ON m.id = p.member_id
        LEFT JOIN public.expense_cash g ON g.expense_id = p.expense_id AND g.member_id = p.member_id
      WHERE p.expense_id = e.id
    ), '[]'::jsonb)
  ) || COALESCE((
    SELECT jsonb_build_object('cash_member_id', h.member_id, 'cash_member_name', m.name)
    FROM public.expense_cash h JOIN public.trip_members m ON m.id = h.member_id WHERE h.expense_id = e.id AND e.payment_source = 'TRIP_WALLET'
  ), '{}'::jsonb) FROM public.expenses e WHERE e.id = p_expense_id;
$$;

-- Saves which part of a member expense was given money. Each payer says it in `given_paise`.
-- App versions from before this change do not send it, and then the part in `p_kept` stays, as far as it still fits.
CREATE FUNCTION public.save_given_parts(p_expense_id uuid, p_payers jsonb, p_kept jsonb DEFAULT '{}')
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  INSERT INTO public.expense_cash (expense_id, member_id, amount_paise)
  SELECT p_expense_id, part.member_id::uuid, part.amount FROM (
    SELECT value->>'member_id' AS member_id, CASE
      WHEN value ? 'given_paise' THEN COALESCE((value->>'given_paise')::bigint, 0)
      WHEN p_kept ? (value->>'member_id') THEN least((p_kept->>(value->>'member_id'))::bigint, (value->>'amount_paise')::bigint)
      ELSE 0 END AS amount
    FROM jsonb_array_elements(p_payers)
  ) part WHERE part.amount <> 0;
$$;
REVOKE ALL ON FUNCTION public.save_given_parts(uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_given_parts(uuid, jsonb, jsonb) TO authenticated;

-- The same parameters as before, so older app versions keep working.
CREATE OR REPLACE FUNCTION public.create_expense(
  p_trip_id uuid, p_title text, p_amount_paise bigint, p_expense_date date,
  p_payment_source text, p_paid_by_member_id uuid, p_split_method text, p_note text,
  p_idempotency_key uuid, p_splits jsonb, p_receipt_url text DEFAULT NULL,
  p_is_paid boolean DEFAULT true, p_category_id uuid DEFAULT NULL, p_payers jsonb DEFAULT NULL,
  p_id uuid DEFAULT NULL, p_cash_member_id uuid DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE v_id uuid; v_payers jsonb; v_payer uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_trip_admin(p_trip_id) THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.trips WHERE id = p_trip_id FOR UPDATE;
  SELECT id INTO v_id FROM public.expenses WHERE trip_id = p_trip_id AND idempotency_key = p_idempotency_key;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  IF p_payment_source = 'MEMBER' THEN
    v_payers := COALESCE(NULLIF(p_payers, '[]'::jsonb), jsonb_build_array(jsonb_build_object('member_id', p_paid_by_member_id, 'amount_paise', p_amount_paise)));
    v_payer := (v_payers->0->>'member_id')::uuid;
  END IF;
  PERFORM public.validate_expense_input(p_trip_id, p_amount_paise, p_splits, v_payers, p_category_id);
  INSERT INTO public.expenses (id, trip_id, title, amount_paise, expense_date, payment_source, paid_by_member_id,
    split_method, note, idempotency_key, created_by, receipt_url, is_paid, category_id)
  VALUES (COALESCE(p_id, gen_random_uuid()), p_trip_id, trim(p_title), p_amount_paise, p_expense_date, p_payment_source, v_payer,
    p_split_method, p_note, p_idempotency_key, auth.uid(), p_receipt_url, p_is_paid, p_category_id)
  RETURNING id INTO v_id;
  INSERT INTO public.expense_splits (expense_id, member_id, amount_paise)
    SELECT v_id, (value->>'member_id')::uuid, (value->>'amount_paise')::bigint FROM jsonb_array_elements(p_splits);
  INSERT INTO public.expense_payers (expense_id, member_id, amount_paise)
    SELECT v_id, (value->>'member_id')::uuid, (value->>'amount_paise')::bigint FROM jsonb_array_elements(v_payers);
  IF p_payment_source = 'MEMBER' THEN
    PERFORM public.save_given_parts(v_id, v_payers);
  ELSIF p_cash_member_id IS NOT NULL THEN
    INSERT INTO public.expense_cash (expense_id, member_id) VALUES (v_id, p_cash_member_id);
  END IF;
  INSERT INTO public.audit_logs (trip_id, actor_user_id, entity_type, entity_id, action, after_data)
    VALUES (p_trip_id, auth.uid(), 'EXPENSE', v_id, 'CREATE', public.expense_snapshot(v_id));
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_expense(
  p_expense_id uuid, p_title text, p_amount_paise bigint, p_expense_date date,
  p_payment_source text, p_paid_by_member_id uuid, p_split_method text, p_note text, p_splits jsonb,
  p_receipt_url text DEFAULT NULL, p_is_paid boolean DEFAULT true, p_category_id uuid DEFAULT NULL,
  p_payers jsonb DEFAULT NULL, p_expected_version integer DEFAULT NULL, p_mutation_id uuid DEFAULT NULL,
  p_cash_member_id uuid DEFAULT '00000000-0000-0000-0000-000000000000'
) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE v_expense public.expenses; v_payers jsonb; v_payer uuid; v_before jsonb; v_after jsonb; v_cash uuid := p_cash_member_id; v_kept jsonb;
BEGIN
  SELECT * INTO v_expense FROM public.expenses WHERE id = p_expense_id FOR UPDATE;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.is_trip_admin(v_expense.trip_id) THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501';
  END IF;
  IF p_mutation_id IS NOT NULL AND v_expense.last_mutation_id = p_mutation_id THEN RETURN; END IF;
  IF p_expected_version IS NOT NULL AND v_expense.version <> p_expected_version THEN
    RAISE EXCEPTION 'This expense was changed by someone else. Reload before editing.' USING ERRCODE = '40001';
  END IF;
  IF p_payment_source = 'MEMBER' THEN
    v_payers := COALESCE(NULLIF(p_payers, '[]'::jsonb), jsonb_build_array(jsonb_build_object('member_id', p_paid_by_member_id, 'amount_paise', p_amount_paise)));
    v_payer := (v_payers->0->>'member_id')::uuid;
    v_kept := COALESCE((SELECT jsonb_object_agg(c.member_id, COALESCE(c.amount_paise, v_expense.amount_paise)) FROM public.expense_cash c WHERE c.expense_id = p_expense_id), '{}'::jsonb);
  ELSIF v_cash = '00000000-0000-0000-0000-000000000000' THEN
    -- An app version that does not know about given money keeps the person who was chosen. A split has nobody to keep.
    v_cash := (SELECT member_id FROM public.expense_cash WHERE expense_id = p_expense_id AND amount_paise IS NULL);
  END IF;
  PERFORM public.validate_expense_input(v_expense.trip_id, p_amount_paise, p_splits, v_payers, p_category_id);
  v_before := public.expense_snapshot(p_expense_id);
  UPDATE public.expenses SET title = trim(p_title), amount_paise = p_amount_paise, expense_date = p_expense_date,
    payment_source = p_payment_source, paid_by_member_id = v_payer, split_method = p_split_method,
    note = p_note, receipt_url = p_receipt_url, is_paid = p_is_paid, category_id = p_category_id,
    last_mutation_id = p_mutation_id, version = version + 1 WHERE id = p_expense_id;
  DELETE FROM public.expense_splits WHERE expense_id = p_expense_id;
  INSERT INTO public.expense_splits (expense_id, member_id, amount_paise)
    SELECT p_expense_id, (value->>'member_id')::uuid, (value->>'amount_paise')::bigint FROM jsonb_array_elements(p_splits);
  DELETE FROM public.expense_payers WHERE expense_id = p_expense_id;
  INSERT INTO public.expense_payers (expense_id, member_id, amount_paise)
    SELECT p_expense_id, (value->>'member_id')::uuid, (value->>'amount_paise')::bigint FROM jsonb_array_elements(v_payers);
  DELETE FROM public.expense_cash WHERE expense_id = p_expense_id;
  IF p_payment_source = 'MEMBER' THEN
    PERFORM public.save_given_parts(p_expense_id, v_payers, v_kept);
  ELSIF v_cash IS NOT NULL THEN
    INSERT INTO public.expense_cash (expense_id, member_id) VALUES (p_expense_id, v_cash);
  END IF;
  v_after := public.expense_snapshot(p_expense_id);
  IF v_after IS DISTINCT FROM v_before THEN
    INSERT INTO public.audit_logs (trip_id, actor_user_id, entity_type, entity_id, action, before_data, after_data)
      VALUES (v_expense.trip_id, auth.uid(), 'EXPENSE', p_expense_id, 'UPDATE', v_before, v_after);
  END IF;
END;
$$;
