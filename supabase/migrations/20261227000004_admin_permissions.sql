-- The owner chooses what each co-admin may change. Every co-admin can still see the whole event.

-- Keep this list the same as PERMISSIONS in src/lib/permissions.ts; pnpm test:db compares them.
CREATE FUNCTION public.trip_permission_keys()
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT ARRAY[
    'expenses.add', 'expenses.edit', 'expenses.edit_own', 'expenses.delete', 'expenses.delete_own',
    'members.add', 'members.edit', 'members.delete',
    'categories.add', 'categories.edit', 'categories.delete',
    'wallet.add', 'wallet.withdraw', 'settings', 'sharing'
  ]::text[];
$$;

-- The default is everything, so co-admins added before this keep the access they had.
ALTER TABLE public.trip_admins ADD COLUMN permissions text[] NOT NULL DEFAULT public.trip_permission_keys();
ALTER TABLE public.trip_admins ADD CONSTRAINT trip_admins_permissions_known
  CHECK (permissions <@ public.trip_permission_keys());

CREATE FUNCTION public.can_on_trip(p_trip_id uuid, p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.trips t WHERE t.id = p_trip_id AND t.owner_id = auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.trip_admins a
      WHERE a.trip_id = p_trip_id AND a.user_id = auth.uid() AND p_permission = ANY (a.permissions)
    )
  );
$$;

-- p_action is 'edit' or 'delete'. Each can cover every expense or only the ones this person added.
CREATE FUNCTION public.can_change_expense(p_trip_id uuid, p_created_by uuid, p_action text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.can_on_trip(p_trip_id, 'expenses.' || p_action)
    OR (p_created_by = auth.uid() AND public.can_on_trip(p_trip_id, 'expenses.' || p_action || '_own'));
$$;

-- Shares belong to an expense. Someone who may only add expenses can write them while creating one,
-- when created_at still equals this transaction's now(), and never again.
CREATE FUNCTION public.can_add_shares(p_expense_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.expenses e WHERE e.id = p_expense_id AND (
      public.can_change_expense(e.trip_id, e.created_by, 'edit')
      OR (e.created_by = auth.uid() AND e.created_at = now() AND public.can_on_trip(e.trip_id, 'expenses.add'))
    )
  );
$$;

-- ============ EXPENSES ============
DROP POLICY IF EXISTS expenses_owner_insert ON public.expenses;
CREATE POLICY expenses_owner_insert ON public.expenses
  FOR INSERT WITH CHECK (public.can_on_trip(trip_id, 'expenses.add') AND created_by = auth.uid());
DROP POLICY IF EXISTS expenses_owner_update ON public.expenses;
CREATE POLICY expenses_owner_update ON public.expenses
  FOR UPDATE USING (public.can_change_expense(trip_id, created_by, 'edit'));
DROP POLICY IF EXISTS expenses_owner_delete ON public.expenses;
CREATE POLICY expenses_owner_delete ON public.expenses
  FOR DELETE USING (public.can_change_expense(trip_id, created_by, 'delete'));

-- Without this, someone who may edit everything but delete only their own could first make an expense theirs.
CREATE FUNCTION public.protect_expense_origin()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF (NEW.trip_id, NEW.created_by) IS DISTINCT FROM (OLD.trip_id, OLD.created_by) THEN
    RAISE EXCEPTION 'The event and the person who added an expense cannot be changed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER protect_expense_origin BEFORE UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.protect_expense_origin();

DROP POLICY IF EXISTS splits_owner_insert ON public.expense_splits;
CREATE POLICY splits_owner_insert ON public.expense_splits
  FOR INSERT WITH CHECK (public.can_add_shares(expense_id));
DROP POLICY IF EXISTS splits_owner_delete ON public.expense_splits;
CREATE POLICY splits_owner_delete ON public.expense_splits
  FOR DELETE USING (
    EXISTS (SELECT 1 FROM public.expenses e WHERE e.id = expense_splits.expense_id AND public.can_change_expense(e.trip_id, e.created_by, 'edit'))
  );

DROP POLICY IF EXISTS payers_insert ON public.expense_payers;
CREATE POLICY payers_insert ON public.expense_payers
  FOR INSERT TO authenticated WITH CHECK (public.can_add_shares(expense_id));
DROP POLICY IF EXISTS payers_update ON public.expense_payers;
CREATE POLICY payers_update ON public.expense_payers FOR UPDATE TO authenticated USING (
  EXISTS (SELECT 1 FROM public.expenses e WHERE e.id = expense_payers.expense_id AND public.can_change_expense(e.trip_id, e.created_by, 'edit'))
) WITH CHECK (
  EXISTS (SELECT 1 FROM public.expenses e WHERE e.id = expense_payers.expense_id AND public.can_change_expense(e.trip_id, e.created_by, 'edit'))
);
DROP POLICY IF EXISTS payers_delete ON public.expense_payers;
CREATE POLICY payers_delete ON public.expense_payers FOR DELETE TO authenticated USING (
  EXISTS (SELECT 1 FROM public.expenses e WHERE e.id = expense_payers.expense_id AND public.can_change_expense(e.trip_id, e.created_by, 'edit'))
);

-- ============ MEMBERS AND GROUPS ============
DROP POLICY IF EXISTS trip_members_owner_insert ON public.trip_members;
CREATE POLICY trip_members_owner_insert ON public.trip_members
  FOR INSERT WITH CHECK (public.can_on_trip(trip_id, 'members.add'));
DROP POLICY IF EXISTS trip_members_owner_update ON public.trip_members;
CREATE POLICY trip_members_owner_update ON public.trip_members
  FOR UPDATE USING (public.can_on_trip(trip_id, 'members.edit'));
DROP POLICY IF EXISTS trip_members_owner_delete ON public.trip_members;
CREATE POLICY trip_members_owner_delete ON public.trip_members
  FOR DELETE USING (public.can_on_trip(trip_id, 'members.delete'));

DROP POLICY IF EXISTS member_groups_insert ON public.trip_member_groups;
CREATE POLICY member_groups_insert ON public.trip_member_groups
  FOR INSERT WITH CHECK (public.can_on_trip(trip_id, 'members.add'));
DROP POLICY IF EXISTS member_groups_update ON public.trip_member_groups;
CREATE POLICY member_groups_update ON public.trip_member_groups
  FOR UPDATE USING (public.can_on_trip(trip_id, 'members.edit'));
DROP POLICY IF EXISTS member_groups_delete ON public.trip_member_groups;
CREATE POLICY member_groups_delete ON public.trip_member_groups
  FOR DELETE USING (public.can_on_trip(trip_id, 'members.delete'));

-- ============ CATEGORIES ============
DROP POLICY IF EXISTS categories_owner_insert ON public.expense_categories;
CREATE POLICY categories_owner_insert ON public.expense_categories
  FOR INSERT WITH CHECK (public.can_on_trip(trip_id, 'categories.add'));
DROP POLICY IF EXISTS categories_owner_update ON public.expense_categories;
CREATE POLICY categories_owner_update ON public.expense_categories
  FOR UPDATE USING (public.can_on_trip(trip_id, 'categories.edit'));
DROP POLICY IF EXISTS categories_owner_delete ON public.expense_categories;
CREATE POLICY categories_owner_delete ON public.expense_categories
  FOR DELETE USING (public.can_on_trip(trip_id, 'categories.delete'));

-- ============ WALLET ============
DROP POLICY IF EXISTS fund_tx_owner_insert ON public.fund_transactions;
CREATE POLICY fund_tx_owner_insert ON public.fund_transactions
  FOR INSERT WITH CHECK (
    created_by = auth.uid()
    AND public.can_on_trip(trip_id, CASE transaction_type WHEN 'ADD' THEN 'wallet.add' ELSE 'wallet.withdraw' END)
  );
-- No screen deletes wallet entries, so this stays with the owner.
DROP POLICY IF EXISTS fund_tx_owner_delete ON public.fund_transactions;
CREATE POLICY fund_tx_owner_delete ON public.fund_transactions
  FOR DELETE USING (EXISTS (SELECT 1 FROM public.trips t WHERE t.id = fund_transactions.trip_id AND t.owner_id = auth.uid()));

-- ============ SETTINGS AND SHARING ============
-- The expense and wallet functions lock the trip row with SELECT ... FOR UPDATE, which finds nothing, without an error,
-- when the UPDATE policy refuses it. So that policy still lets in every co-admin, and this trigger checks what changed.
CREATE OR REPLACE FUNCTION public.protect_trip_owner()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE v_apart CONSTANT text[] := ARRAY['share_enabled', 'share_token', 'share_pin', 'updated_at'];
BEGIN
  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
    RAISE EXCEPTION 'Trip ownership cannot be changed';
  END IF;
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF (NEW.share_enabled, NEW.share_token, NEW.share_pin) IS DISTINCT FROM (OLD.share_enabled, OLD.share_token, OLD.share_pin)
    AND NOT public.can_on_trip(OLD.id, 'sharing') THEN
    RAISE EXCEPTION 'You do not have permission to change sharing' USING ERRCODE = '42501';
  END IF;
  IF (to_jsonb(NEW) - v_apart) IS DISTINCT FROM (to_jsonb(OLD) - v_apart) AND NOT public.can_on_trip(OLD.id, 'settings') THEN
    RAISE EXCEPTION 'You do not have permission to change the settings' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

-- ============ HISTORY ============
-- The expense and wallet functions write these rows as the caller. Every other entry comes from a trigger.
DROP POLICY IF EXISTS audit_owner_insert ON public.audit_logs;
CREATE POLICY audit_owner_insert ON public.audit_logs FOR INSERT WITH CHECK (
  actor_user_id = auth.uid() AND CASE entity_type
    WHEN 'EXPENSE' THEN public.can_on_trip(trip_id, 'expenses.add') OR public.can_on_trip(trip_id, 'expenses.edit') OR public.can_on_trip(trip_id, 'expenses.edit_own')
    WHEN 'FUND_TRANSACTION' THEN public.can_on_trip(trip_id, 'wallet.add') OR public.can_on_trip(trip_id, 'wallet.withdraw')
    ELSE false
  END
);

-- ============ RECEIPT PHOTOS ============
DROP POLICY IF EXISTS receipt_upload ON storage.objects;
CREATE POLICY receipt_upload ON storage.objects FOR INSERT TO authenticated WITH CHECK (
  bucket_id = 'receipts' AND EXISTS (
    SELECT 1 FROM public.trips t WHERE t.id::text = (storage.foldername(storage.objects.name))[1]
      AND (public.can_on_trip(t.id, 'expenses.add') OR public.can_on_trip(t.id, 'expenses.edit') OR public.can_on_trip(t.id, 'expenses.edit_own'))
  )
);
-- A stored photo does not say who added it, so replacing or deleting one needs access to every expense.
DROP POLICY IF EXISTS receipt_update ON storage.objects;
CREATE POLICY receipt_update ON storage.objects FOR UPDATE TO authenticated USING (
  bucket_id = 'receipts' AND EXISTS (SELECT 1 FROM public.trips t WHERE t.id::text = (storage.foldername(storage.objects.name))[1] AND public.can_on_trip(t.id, 'expenses.edit'))
) WITH CHECK (
  bucket_id = 'receipts' AND EXISTS (SELECT 1 FROM public.trips t WHERE t.id::text = (storage.foldername(storage.objects.name))[1] AND public.can_on_trip(t.id, 'expenses.edit'))
);
DROP POLICY IF EXISTS receipt_delete ON storage.objects;
CREATE POLICY receipt_delete ON storage.objects FOR DELETE TO authenticated USING (
  bucket_id = 'receipts' AND EXISTS (SELECT 1 FROM public.trips t WHERE t.id::text = (storage.foldername(storage.objects.name))[1] AND public.can_on_trip(t.id, 'expenses.edit'))
);

-- ============ MANAGING CO-ADMINS ============
CREATE POLICY trip_admins_update ON public.trip_admins FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.trips t WHERE t.id = trip_admins.trip_id AND t.owner_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.trips t WHERE t.id = trip_admins.trip_id AND t.owner_id = auth.uid()));
GRANT UPDATE ON public.trip_admins TO authenticated;

DROP TRIGGER IF EXISTS log_admin_change ON public.trip_admins;
CREATE TRIGGER log_admin_change AFTER INSERT OR UPDATE OR DELETE ON public.trip_admins
  FOR EACH ROW EXECUTE FUNCTION public.log_row_change('ADMIN');

DROP FUNCTION public.add_trip_admin_by_email(uuid, text);
DROP FUNCTION public.get_trip_admins(uuid);

-- Without p_permissions, as sent by app versions from before this change, a new co-admin gets full access.
CREATE FUNCTION public.add_trip_admin_by_email(p_trip_id uuid, p_email text, p_permissions text[] DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user_id uuid; v_owner_id uuid;
BEGIN
  SELECT owner_id INTO v_owner_id FROM public.trips WHERE id = p_trip_id;
  IF v_owner_id IS NULL OR v_owner_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Only the trip owner can add admins.';
  END IF;
  SELECT id INTO v_user_id FROM auth.users WHERE email = p_email LIMIT 1;
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'User with this email not found.'; END IF;
  IF v_user_id = v_owner_id THEN RAISE EXCEPTION 'Cannot add the trip owner as an admin.'; END IF;

  INSERT INTO public.trip_admins AS a (trip_id, user_id, permissions)
  VALUES (p_trip_id, v_user_id, COALESCE(p_permissions, public.trip_permission_keys()))
  ON CONFLICT (trip_id, user_id) DO UPDATE SET permissions = COALESCE(p_permissions, a.permissions);
  RETURN v_user_id;
END;
$$;

CREATE FUNCTION public.get_trip_admins(p_trip_id uuid)
RETURNS TABLE (user_id uuid, email text, created_at timestamptz, permissions text[])
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_trip_admin(p_trip_id) THEN RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT ta.user_id, au.email::text, ta.created_at, ta.permissions
  FROM public.trip_admins ta JOIN auth.users au ON au.id = ta.user_id
  WHERE ta.trip_id = p_trip_id
  ORDER BY ta.created_at ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.add_trip_admin_by_email(uuid, text, text[]), public.get_trip_admins(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_trip_admin_by_email(uuid, text, text[]), public.get_trip_admins(uuid) TO authenticated;
