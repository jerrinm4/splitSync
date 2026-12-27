-- Complete activity history, plus retry-safe writes for changes queued offline.

-- A retried request must not look like a conflicting edit.
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS last_mutation_id uuid;

-- Names are stored with each entry so history stays readable after a member or category is removed.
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
  ) FROM public.expenses e WHERE e.id = p_expense_id;
$$;

DO $$
DECLARE fn regprocedure;
BEGIN
  FOR fn IN SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname IN ('create_expense', 'update_expense', 'get_trip_audit_logs')
  LOOP EXECUTE format('DROP FUNCTION %s', fn); END LOOP;
END $$;

CREATE FUNCTION public.create_expense(
  p_trip_id uuid, p_title text, p_amount_paise bigint, p_expense_date date,
  p_payment_source text, p_paid_by_member_id uuid, p_split_method text, p_note text,
  p_idempotency_key uuid, p_splits jsonb, p_receipt_url text DEFAULT NULL,
  p_is_paid boolean DEFAULT true, p_category_id uuid DEFAULT NULL, p_payers jsonb DEFAULT NULL,
  p_id uuid DEFAULT NULL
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
  INSERT INTO public.audit_logs (trip_id, actor_user_id, entity_type, entity_id, action, after_data)
    VALUES (p_trip_id, auth.uid(), 'EXPENSE', v_id, 'CREATE', public.expense_snapshot(v_id));
  RETURN v_id;
END;
$$;

CREATE FUNCTION public.update_expense(
  p_expense_id uuid, p_title text, p_amount_paise bigint, p_expense_date date,
  p_payment_source text, p_paid_by_member_id uuid, p_split_method text, p_note text, p_splits jsonb,
  p_receipt_url text DEFAULT NULL, p_is_paid boolean DEFAULT true, p_category_id uuid DEFAULT NULL,
  p_payers jsonb DEFAULT NULL, p_expected_version integer DEFAULT NULL, p_mutation_id uuid DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE v_expense public.expenses; v_payers jsonb; v_payer uuid; v_before jsonb; v_after jsonb;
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
  v_after := public.expense_snapshot(p_expense_id);
  IF v_after IS DISTINCT FROM v_before THEN
    INSERT INTO public.audit_logs (trip_id, actor_user_id, entity_type, entity_id, action, before_data, after_data)
      VALUES (v_expense.trip_id, auth.uid(), 'EXPENSE', p_expense_id, 'UPDATE', v_before, v_after);
  END IF;
END;
$$;

-- Runs before the row and its shares disappear. Deleting a whole trip removes its history too.
CREATE OR REPLACE FUNCTION public.log_expense_delete()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM public.trips WHERE id = OLD.trip_id) THEN
    INSERT INTO public.audit_logs (trip_id, actor_user_id, entity_type, entity_id, action, before_data)
      VALUES (OLD.trip_id, auth.uid(), 'EXPENSE', OLD.id, 'DELETE', public.expense_snapshot(OLD.id));
  END IF;
  RETURN OLD;
END;
$$;
DROP TRIGGER IF EXISTS log_expense_delete ON public.expenses;
CREATE TRIGGER log_expense_delete BEFORE DELETE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.log_expense_delete();

-- Prepares a row for history: no internal columns, and never a sharing link or PIN value.
CREATE OR REPLACE FUNCTION public.activity_row(p_row jsonb)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN p_row IS NULL THEN NULL ELSE
    (p_row - ARRAY['id', 'trip_id', 'owner_id', 'user_id', 'created_at', 'updated_at', 'created_by', 'idempotency_key', 'share_token', 'share_pin', 'member_ids'])
    || CASE WHEN p_row ? 'share_pin' THEN jsonb_build_object('has_pin', p_row->>'share_pin' IS NOT NULL) ELSE '{}'::jsonb END
    || CASE WHEN p_row ? 'member_ids' THEN jsonb_build_object('members', COALESCE((
         SELECT jsonb_agg(m.name ORDER BY m.name) FROM public.trip_members m
         WHERE m.id::text IN (SELECT jsonb_array_elements_text(p_row->'member_ids'))
       ), '[]'::jsonb)) ELSE '{}'::jsonb END
    || CASE WHEN p_row ? 'user_id' THEN jsonb_build_object('email', (SELECT u.email FROM auth.users u WHERE u.id::text = p_row->>'user_id')) ELSE '{}'::jsonb END
  END;
$$;

CREATE OR REPLACE FUNCTION public.log_row_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_old jsonb; v_new jsonb; v_row jsonb; v_trip uuid; v_before jsonb; v_after jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NULL; END IF;
  IF TG_OP <> 'INSERT' THEN v_old := to_jsonb(OLD); END IF;
  IF TG_OP <> 'DELETE' THEN v_new := to_jsonb(NEW); END IF;
  v_row := COALESCE(v_new, v_old);
  v_trip := COALESCE(v_row->>'trip_id', v_row->>'id')::uuid;
  IF NOT EXISTS (SELECT 1 FROM public.trips WHERE id = v_trip) THEN RETURN NULL; END IF;
  v_before := public.activity_row(v_old);
  v_after := public.activity_row(v_new);
  IF TG_OP = 'UPDATE' THEN
    IF v_old->>'share_token' IS DISTINCT FROM v_new->>'share_token' THEN v_after := v_after || '{"share_link_changed": true}'::jsonb; END IF;
    IF v_old->>'share_pin' IS DISTINCT FROM v_new->>'share_pin' THEN v_after := v_after || '{"share_pin_changed": true}'::jsonb; END IF;
    IF v_before = v_after THEN RETURN NULL; END IF;
  END IF;
  INSERT INTO public.audit_logs (trip_id, actor_user_id, entity_type, entity_id, action, before_data, after_data)
    VALUES (v_trip, auth.uid(), TG_ARGV[0], COALESCE(v_row->>'id', v_row->>'user_id', v_row->>'trip_id')::uuid,
      CASE TG_OP WHEN 'INSERT' THEN 'CREATE' ELSE TG_OP END, v_before, v_after);
  RETURN NULL;
END;
$$;
CREATE TRIGGER log_trip_change AFTER INSERT OR UPDATE ON public.trips
  FOR EACH ROW EXECUTE FUNCTION public.log_row_change('TRIP');
CREATE TRIGGER log_member_change AFTER INSERT OR UPDATE OR DELETE ON public.trip_members
  FOR EACH ROW EXECUTE FUNCTION public.log_row_change('MEMBER');
CREATE TRIGGER log_category_change AFTER INSERT OR UPDATE OR DELETE ON public.expense_categories
  FOR EACH ROW EXECUTE FUNCTION public.log_row_change('CATEGORY');
CREATE TRIGGER log_group_change AFTER INSERT OR UPDATE OR DELETE ON public.trip_member_groups
  FOR EACH ROW EXECUTE FUNCTION public.log_row_change('GROUP');
CREATE TRIGGER log_admin_change AFTER INSERT OR DELETE ON public.trip_admins
  FOR EACH ROW EXECUTE FUNCTION public.log_row_change('ADMIN');
CREATE TRIGGER log_fund_delete AFTER DELETE ON public.fund_transactions
  FOR EACH ROW EXECUTE FUNCTION public.log_row_change('FUND_TRANSACTION');

-- Both wallet functions return the first result when the same request is sent again.
CREATE OR REPLACE FUNCTION public.add_funds(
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
  INSERT INTO public.fund_transactions(trip_id, member_id, transaction_type, amount_paise, note, idempotency_key, created_by)
    VALUES (p_trip_id, p_member_id, 'ADD', p_amount_paise, p_note, p_idempotency_key, auth.uid()) RETURNING id INTO v_id;
  INSERT INTO public.audit_logs(trip_id, actor_user_id, entity_type, entity_id, action, after_data)
    VALUES (p_trip_id, auth.uid(), 'FUND_TRANSACTION', v_id, 'ADD_FUNDS', jsonb_build_object('amount_paise', p_amount_paise, 'note', p_note,
      'member_id', p_member_id, 'member_name', (SELECT name FROM public.trip_members WHERE id = p_member_id)));
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_funds(
  p_trip_id uuid, p_member_id uuid, p_amount_paise bigint, p_note text, p_idempotency_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE v_id uuid; v_balance bigint;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_trip_admin(p_trip_id) THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.trips WHERE id = p_trip_id FOR UPDATE;
  SELECT id INTO v_id FROM public.fund_transactions WHERE trip_id = p_trip_id AND idempotency_key = p_idempotency_key;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  SELECT COALESCE(sum(CASE WHEN transaction_type = 'ADD' THEN amount_paise ELSE -amount_paise END), 0)
    INTO v_balance FROM public.fund_transactions WHERE trip_id = p_trip_id AND status = 'ACTIVE';
  SELECT v_balance - COALESCE(sum(amount_paise), 0) INTO v_balance FROM public.expenses
    WHERE trip_id = p_trip_id AND status = 'ACTIVE' AND payment_source = 'TRIP_WALLET' AND is_paid;
  IF p_amount_paise > v_balance THEN RAISE EXCEPTION 'Insufficient funds in trip wallet'; END IF;
  INSERT INTO public.fund_transactions(trip_id, member_id, transaction_type, amount_paise, note, idempotency_key, created_by)
    VALUES (p_trip_id, p_member_id, 'REMOVE', p_amount_paise, p_note, p_idempotency_key, auth.uid()) RETURNING id INTO v_id;
  INSERT INTO public.audit_logs(trip_id, actor_user_id, entity_type, entity_id, action, after_data)
    VALUES (p_trip_id, auth.uid(), 'FUND_TRANSACTION', v_id, 'REMOVE_FUNDS', jsonb_build_object('amount_paise', p_amount_paise, 'note', p_note,
      'member_id', p_member_id, 'member_name', (SELECT name FROM public.trip_members WHERE id = p_member_id)));
  RETURN v_id;
END;
$$;

-- Newest first, one page at a time. Pass the last row's created_at and id to read older entries.
CREATE FUNCTION public.get_trip_audit_logs(
  p_trip_id uuid, p_entity_id uuid DEFAULT NULL, p_before timestamptz DEFAULT NULL, p_before_id uuid DEFAULT NULL, p_limit integer DEFAULT 200
) RETURNS TABLE (
  id uuid, trip_id uuid, actor_user_id uuid, actor_email text, actor_name text, entity_type text, entity_id uuid,
  action text, after_data jsonb, before_data jsonb, created_at timestamptz
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_trip_admin(p_trip_id) THEN RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT al.id, al.trip_id, al.actor_user_id, COALESCE(au.email::text, 'Unknown'),
    COALESCE(au.raw_user_meta_data->>'full_name', au.raw_user_meta_data->>'name'),
    al.entity_type, al.entity_id, al.action, al.after_data, al.before_data, al.created_at
  FROM public.audit_logs al LEFT JOIN auth.users au ON au.id = al.actor_user_id
  WHERE al.trip_id = p_trip_id
    AND (p_entity_id IS NULL OR al.entity_id = p_entity_id)
    AND (p_before IS NULL OR (al.created_at, al.id) < (p_before, COALESCE(p_before_id, '00000000-0000-0000-0000-000000000000'::uuid)))
  ORDER BY al.created_at DESC, al.id DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 200), 1), 500);
END;
$$;

-- Share-link visitors never needed raw history, which now holds more detail.
DROP POLICY IF EXISTS audit_shared_select ON public.audit_logs;

DO $$
DECLARE fn regprocedure;
BEGIN
  FOR fn IN SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname IN ('create_expense', 'update_expense', 'get_trip_audit_logs', 'add_funds', 'remove_funds', 'expense_snapshot')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', fn);
  END LOOP;
  FOR fn IN SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname IN ('activity_row', 'log_row_change', 'log_expense_delete')
  LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn); END LOOP;
END $$;
