-- Shared wallet money that a member is holding, to buy things for the event.
-- Handing money over only moves it: the wallet total and everyone's balance stay the same.

CREATE TABLE public.cash_handovers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.trip_members(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('GIVE', 'RETURN')),
  amount_paise bigint NOT NULL CHECK (amount_paise > 0 AND amount_paise <= 9007199254740991),
  note text,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  idempotency_key uuid NOT NULL UNIQUE,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_cash_handovers_trip ON public.cash_handovers(trip_id);
CREATE INDEX idx_cash_handovers_member ON public.cash_handovers(member_id);

-- Whose held money paid a wallet expense. Not a column on expenses, because the shared link can read every column there.
CREATE TABLE public.expense_cash (
  expense_id uuid PRIMARY KEY REFERENCES public.expenses(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.trip_members(id) ON DELETE CASCADE
);
CREATE INDEX idx_expense_cash_member ON public.expense_cash(member_id);

ALTER TABLE public.cash_handovers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_cash ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cash_handovers, public.expense_cash FROM anon, authenticated;
GRANT SELECT, INSERT ON public.cash_handovers TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.expense_cash TO authenticated;

-- Entries are history: nobody edits or deletes them, and a wrong one is corrected with the opposite entry.
CREATE POLICY cash_handovers_select ON public.cash_handovers
  FOR SELECT TO authenticated USING (public.is_trip_admin(trip_id));
CREATE POLICY cash_handovers_insert ON public.cash_handovers
  FOR INSERT TO authenticated WITH CHECK (
    created_by = auth.uid()
    AND public.can_on_trip(trip_id, CASE type WHEN 'GIVE' THEN 'wallet.withdraw' ELSE 'wallet.add' END)
  );
CREATE POLICY expense_cash_select ON public.expense_cash
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.expenses e WHERE e.id = expense_cash.expense_id AND public.is_trip_admin(e.trip_id))
  );
CREATE POLICY expense_cash_insert ON public.expense_cash
  FOR INSERT TO authenticated WITH CHECK (public.can_add_shares(expense_id));
CREATE POLICY expense_cash_delete ON public.expense_cash
  FOR DELETE TO authenticated USING (
    EXISTS (SELECT 1 FROM public.expenses e WHERE e.id = expense_cash.expense_id AND public.can_change_expense(e.trip_id, e.created_by, 'edit'))
  );

CREATE TRIGGER validate_handover_trip BEFORE INSERT OR UPDATE ON public.cash_handovers
  FOR EACH ROW EXECUTE FUNCTION public.check_trip_references();

CREATE FUNCTION public.check_expense_cash()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE v_trip uuid; v_source text;
BEGIN
  SELECT trip_id, payment_source INTO v_trip, v_source FROM public.expenses WHERE id = NEW.expense_id;
  IF NOT EXISTS (SELECT 1 FROM public.trip_members WHERE id = NEW.member_id AND trip_id = v_trip) THEN
    RAISE EXCEPTION 'Members must belong to this trip';
  END IF;
  IF v_source <> 'TRIP_WALLET' THEN
    RAISE EXCEPTION 'Only a wallet expense can use money a member is holding';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER validate_expense_cash BEFORE INSERT OR UPDATE ON public.expense_cash
  FOR EACH ROW EXECUTE FUNCTION public.check_expense_cash();

-- Money really in the wallet, without what people are holding. Keep the same as walletSplit() in src/lib/cash.ts.
CREATE FUNCTION public.wallet_in_hand(p_trip_id uuid)
RETURNS bigint LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT (
    COALESCE((SELECT sum(CASE WHEN f.transaction_type = 'ADD' THEN f.amount_paise ELSE -f.amount_paise END)
      FROM public.fund_transactions f WHERE f.trip_id = p_trip_id AND f.status = 'ACTIVE'), 0)
    - COALESCE((SELECT sum(e.amount_paise) FROM public.expenses e
      WHERE e.trip_id = p_trip_id AND e.status = 'ACTIVE' AND e.payment_source = 'TRIP_WALLET' AND e.is_paid
        AND NOT EXISTS (SELECT 1 FROM public.expense_cash c WHERE c.expense_id = e.id)), 0)
    - COALESCE((SELECT sum(CASE WHEN h.type = 'GIVE' THEN h.amount_paise ELSE -h.amount_paise END)
      FROM public.cash_handovers h WHERE h.trip_id = p_trip_id), 0)
  )::bigint;
$$;

-- What this member still has. Below zero when they spent more than they were given.
CREATE FUNCTION public.cash_left(p_trip_id uuid, p_member_id uuid)
RETURNS bigint LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT (
    COALESCE((SELECT sum(CASE WHEN h.type = 'GIVE' THEN h.amount_paise ELSE -h.amount_paise END)
      FROM public.cash_handovers h WHERE h.trip_id = p_trip_id AND h.member_id = p_member_id), 0)
    - COALESCE((SELECT sum(e.amount_paise) FROM public.expenses e JOIN public.expense_cash c ON c.expense_id = e.id
      WHERE e.trip_id = p_trip_id AND e.status = 'ACTIVE' AND e.payment_source = 'TRIP_WALLET' AND e.is_paid
        AND c.member_id = p_member_id), 0)
  )::bigint;
$$;

-- Gives wallet money to a member, or takes it back. Returns the first result when the same request is sent again.
CREATE FUNCTION public.move_cash(
  p_trip_id uuid, p_member_id uuid, p_type text, p_amount_paise bigint, p_note text, p_idempotency_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE v_id uuid;
BEGIN
  IF p_type IS NULL OR p_type NOT IN ('GIVE', 'RETURN') THEN RAISE EXCEPTION 'Invalid type'; END IF;
  IF auth.uid() IS NULL OR NOT public.can_on_trip(p_trip_id, CASE p_type WHEN 'GIVE' THEN 'wallet.withdraw' ELSE 'wallet.add' END) THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501';
  END IF;
  -- One at a time, so two phones cannot both give out the last of the money.
  PERFORM 1 FROM public.trips WHERE id = p_trip_id FOR UPDATE;
  SELECT id INTO v_id FROM public.cash_handovers WHERE trip_id = p_trip_id AND idempotency_key = p_idempotency_key;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  IF p_type = 'GIVE' AND p_amount_paise > public.wallet_in_hand(p_trip_id) THEN
    RAISE EXCEPTION 'There is not enough money in the wallet';
  END IF;
  IF p_type = 'RETURN' AND p_amount_paise > public.cash_left(p_trip_id, p_member_id) THEN
    RAISE EXCEPTION 'This member does not have that much wallet money';
  END IF;
  INSERT INTO public.cash_handovers (trip_id, member_id, type, amount_paise, note, idempotency_key, created_by)
    VALUES (p_trip_id, p_member_id, p_type, p_amount_paise, p_note, p_idempotency_key, auth.uid()) RETURNING id INTO v_id;
  INSERT INTO public.audit_logs (trip_id, actor_user_id, entity_type, entity_id, action, after_data)
    VALUES (p_trip_id, auth.uid(), 'CASH', v_id, p_type || '_CASH', jsonb_build_object('amount_paise', p_amount_paise, 'note', p_note,
      'member_id', p_member_id, 'member_name', (SELECT name FROM public.trip_members WHERE id = p_member_id)));
  RETURN v_id;
END;
$$;

DROP POLICY IF EXISTS audit_owner_insert ON public.audit_logs;
CREATE POLICY audit_owner_insert ON public.audit_logs FOR INSERT WITH CHECK (
  actor_user_id = auth.uid() AND CASE entity_type
    WHEN 'EXPENSE' THEN public.can_on_trip(trip_id, 'expenses.add') OR public.can_on_trip(trip_id, 'expenses.edit') OR public.can_on_trip(trip_id, 'expenses.edit_own')
    WHEN 'FUND_TRANSACTION' THEN public.can_on_trip(trip_id, 'wallet.add') OR public.can_on_trip(trip_id, 'wallet.withdraw')
    WHEN 'CASH' THEN public.can_on_trip(trip_id, 'wallet.add') OR public.can_on_trip(trip_id, 'wallet.withdraw')
    ELSE false
  END
);

-- A withdrawal can only take money that is in the wallet, not money people are holding.
CREATE OR REPLACE FUNCTION public.remove_funds(
  p_trip_id uuid, p_member_id uuid, p_amount_paise bigint, p_note text, p_idempotency_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE v_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_trip_admin(p_trip_id) THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.trips WHERE id = p_trip_id FOR UPDATE;
  SELECT id INTO v_id FROM public.fund_transactions WHERE trip_id = p_trip_id AND idempotency_key = p_idempotency_key;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  IF p_amount_paise > public.wallet_in_hand(p_trip_id) THEN RAISE EXCEPTION 'Insufficient funds in trip wallet'; END IF;
  INSERT INTO public.fund_transactions(trip_id, member_id, transaction_type, amount_paise, note, idempotency_key, created_by)
    VALUES (p_trip_id, p_member_id, 'REMOVE', p_amount_paise, p_note, p_idempotency_key, auth.uid()) RETURNING id INTO v_id;
  INSERT INTO public.audit_logs(trip_id, actor_user_id, entity_type, entity_id, action, after_data)
    VALUES (p_trip_id, auth.uid(), 'FUND_TRANSACTION', v_id, 'REMOVE_FUNDS', jsonb_build_object('amount_paise', p_amount_paise, 'note', p_note,
      'member_id', p_member_id, 'member_name', (SELECT name FROM public.trip_members WHERE id = p_member_id)));
  RETURN v_id;
END;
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
      SELECT jsonb_agg(jsonb_build_object('member_id', p.member_id, 'name', m.name, 'amount_paise', p.amount_paise) ORDER BY m.name, m.id)
      FROM public.expense_payers p JOIN public.trip_members m ON m.id = p.member_id WHERE p.expense_id = e.id
    ), '[]'::jsonb)
  ) || COALESCE((
    -- Only on expenses that used someone's held money, so other entries look as they always did.
    SELECT jsonb_build_object('cash_member_id', h.member_id, 'cash_member_name', m.name)
    FROM public.expense_cash h JOIN public.trip_members m ON m.id = h.member_id WHERE h.expense_id = e.id
  ), '{}'::jsonb) FROM public.expenses e WHERE e.id = p_expense_id;
$$;

-- A new parameter needs a new function: two versions side by side would make the call ambiguous.
DO $$
DECLARE fn regprocedure;
BEGIN
  FOR fn IN SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname IN ('create_expense', 'update_expense')
  LOOP EXECUTE format('DROP FUNCTION %s', fn); END LOOP;
END $$;

CREATE FUNCTION public.create_expense(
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
  IF p_cash_member_id IS NOT NULL AND p_payment_source = 'TRIP_WALLET' THEN
    INSERT INTO public.expense_cash (expense_id, member_id) VALUES (v_id, p_cash_member_id);
  END IF;
  INSERT INTO public.audit_logs (trip_id, actor_user_id, entity_type, entity_id, action, after_data)
    VALUES (p_trip_id, auth.uid(), 'EXPENSE', v_id, 'CREATE', public.expense_snapshot(v_id));
  RETURN v_id;
END;
$$;

-- App versions from before this change do not send p_cash_member_id. The all-zero default tells them apart
-- from NULL, which means "straight from the wallet", so their edits keep the person who was chosen.
CREATE FUNCTION public.update_expense(
  p_expense_id uuid, p_title text, p_amount_paise bigint, p_expense_date date,
  p_payment_source text, p_paid_by_member_id uuid, p_split_method text, p_note text, p_splits jsonb,
  p_receipt_url text DEFAULT NULL, p_is_paid boolean DEFAULT true, p_category_id uuid DEFAULT NULL,
  p_payers jsonb DEFAULT NULL, p_expected_version integer DEFAULT NULL, p_mutation_id uuid DEFAULT NULL,
  p_cash_member_id uuid DEFAULT '00000000-0000-0000-0000-000000000000'
) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE v_expense public.expenses; v_payers jsonb; v_payer uuid; v_before jsonb; v_after jsonb; v_cash uuid := p_cash_member_id;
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
    v_cash := NULL;
  ELSIF v_cash = '00000000-0000-0000-0000-000000000000' THEN
    v_cash := (SELECT member_id FROM public.expense_cash WHERE expense_id = p_expense_id);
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
  IF v_cash IS NOT NULL THEN
    INSERT INTO public.expense_cash (expense_id, member_id) VALUES (p_expense_id, v_cash);
  END IF;
  v_after := public.expense_snapshot(p_expense_id);
  IF v_after IS DISTINCT FROM v_before THEN
    INSERT INTO public.audit_logs (trip_id, actor_user_id, entity_type, entity_id, action, before_data, after_data)
      VALUES (v_expense.trip_id, auth.uid(), 'EXPENSE', p_expense_id, 'UPDATE', v_before, v_after);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.protect_member_history()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  -- A whole-trip deletion can still cascade; individual deletion must keep its ledger intact.
  IF EXISTS (SELECT 1 FROM public.trips WHERE id = OLD.trip_id) AND (
    EXISTS (SELECT 1 FROM public.expense_splits WHERE member_id = OLD.id) OR
    EXISTS (SELECT 1 FROM public.expense_payers WHERE member_id = OLD.id) OR
    EXISTS (SELECT 1 FROM public.expenses WHERE paid_by_member_id = OLD.id) OR
    EXISTS (SELECT 1 FROM public.fund_transactions WHERE member_id = OLD.id) OR
    EXISTS (SELECT 1 FROM public.cash_handovers WHERE member_id = OLD.id) OR
    EXISTS (SELECT 1 FROM public.expense_cash WHERE member_id = OLD.id)
  ) THEN RAISE EXCEPTION 'This member has financial history. Disable the member instead.'; END IF;
  RETURN OLD;
END;
$$;

DO $$
DECLARE fn regprocedure;
BEGIN
  FOR fn IN SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname IN ('create_expense', 'update_expense', 'move_cash', 'wallet_in_hand', 'cash_left')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', fn);
  END LOOP;
END $$;
