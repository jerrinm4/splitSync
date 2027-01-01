-- The closing sheet: sponsor money lowers everyone's share, and an event can be closed. The shared link shows only the expenses,
-- unless an admin also wants to show how they are split. No saved amount changes.

-- ============ CLOSED EVENTS ============
-- Empty while the event is open. Only the owner and co-admins who may change the settings can set it: protect_trip_owner() checks that.
ALTER TABLE public.trips ADD COLUMN closed_at timestamptz;

-- Nothing that changes a share can be saved while an event is closed. Money from and to people still can.
-- It checks the tables and not the functions, so an older app version, or an expense that waited on a phone, cannot get past it.
CREATE FUNCTION public.refuse_when_closed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_rows jsonb[] := '{}'; v_row jsonb; v_closed timestamptz;
BEGIN
  -- Before and after the change, so sponsor money cannot be moved to someone else either.
  IF TG_OP <> 'INSERT' THEN v_rows := array_append(v_rows, to_jsonb(OLD)); END IF;
  IF TG_OP <> 'DELETE' THEN v_rows := array_append(v_rows, to_jsonb(NEW)); END IF;
  FOREACH v_row IN ARRAY v_rows LOOP
    CONTINUE WHEN TG_TABLE_NAME IN ('fund_transactions', 'cash_handovers')
      AND NOT EXISTS (SELECT 1 FROM public.trip_members WHERE id = (v_row->>'member_id')::uuid AND sponsor_label IS NOT NULL);
    -- The lock waits for someone who is closing the event at this moment, and then reads the new value. So closed_at must not be in the WHERE.
    -- When the whole event is deleted, it is gone by now and nothing is found.
    SELECT closed_at INTO v_closed FROM public.trips
      WHERE id = COALESCE((v_row->>'trip_id')::uuid, (SELECT trip_id FROM public.expenses WHERE id = (v_row->>'expense_id')::uuid)) FOR SHARE;
    IF v_closed IS NOT NULL THEN RAISE EXCEPTION 'This event is closed. Open it again on the closing sheet to change expenses or sponsor money.'; END IF;
  END LOOP;
  RETURN COALESCE(NEW, OLD);
END;
$$;
REVOKE ALL ON FUNCTION public.refuse_when_closed() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER a_refuse_when_closed BEFORE INSERT OR UPDATE OR DELETE ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.refuse_when_closed();
CREATE TRIGGER a_refuse_when_closed BEFORE INSERT OR UPDATE OR DELETE ON public.expense_splits FOR EACH ROW EXECUTE FUNCTION public.refuse_when_closed();
CREATE TRIGGER a_refuse_when_closed BEFORE INSERT OR UPDATE OR DELETE ON public.expense_payers FOR EACH ROW EXECUTE FUNCTION public.refuse_when_closed();
CREATE TRIGGER a_refuse_when_closed BEFORE INSERT OR UPDATE OR DELETE ON public.expense_cash FOR EACH ROW EXECUTE FUNCTION public.refuse_when_closed();
CREATE TRIGGER a_refuse_when_closed BEFORE INSERT OR UPDATE OR DELETE ON public.fund_transactions FOR EACH ROW EXECUTE FUNCTION public.refuse_when_closed();
CREATE TRIGGER a_refuse_when_closed BEFORE INSERT OR UPDATE OR DELETE ON public.cash_handovers FOR EACH ROW EXECUTE FUNCTION public.refuse_when_closed();
-- Becoming a sponsor, or no longer being one, changes everyone's share. Another name for a sponsor does not.
CREATE TRIGGER a_refuse_when_closed BEFORE UPDATE ON public.trip_members FOR EACH ROW
  WHEN ((OLD.sponsor_label IS NULL) <> (NEW.sponsor_label IS NULL)) EXECUTE FUNCTION public.refuse_when_closed();

-- ============ SPONSOR MONEY ============
-- The sums of every person in one event. Only for the functions below, because it also says who was given money.
CREATE FUNCTION public.person_sums(p_trip_id uuid)
RETURNS TABLE (member_id uuid, is_sponsor boolean, given_left bigint, own bigint, put_in bigint, costs bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH paid AS (
    SELECT e.* FROM public.expenses e WHERE e.trip_id = p_trip_id AND e.status = 'ACTIVE' AND e.is_paid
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
    SELECT m.id, m.sponsor_label IS NOT NULL AS is_sponsor,
      COALESCE((SELECT sum(CASE h.type WHEN 'GIVE' THEN h.amount_paise ELSE -h.amount_paise END) FROM public.cash_handovers h WHERE h.member_id = m.id), 0)
        - COALESCE((SELECT sum(g.amount_paise) FROM with_given g WHERE g.member_id = m.id), 0) AS given_left,
      COALESCE((SELECT sum(o.amount_paise) FROM with_own o WHERE o.member_id = m.id), 0) AS own,
      COALESCE((SELECT sum(CASE f.transaction_type WHEN 'ADD' THEN f.amount_paise ELSE -f.amount_paise END) FROM public.fund_transactions f WHERE f.member_id = m.id AND f.status = 'ACTIVE'), 0) AS added,
      COALESCE((SELECT sum(s.amount_paise) FROM paid JOIN public.expense_splits s ON s.expense_id = paid.id WHERE s.member_id = m.id), 0) AS costs
    FROM public.trip_members m WHERE m.trip_id = p_trip_id
  )
  -- Someone who spent more than they were given paid the rest themselves.
  SELECT id, is_sponsor, given_left::bigint, (own + greatest(-given_left, 0))::bigint, (own + greatest(-given_left, 0) + added)::bigint, costs::bigint FROM person;
$$;

-- How much sponsor money pays of each person's costs: the same for everyone, and never more than their costs.
-- It goes from the smallest costs up, so what one person cannot use goes to the others. Keep the same as personWallets() in src/lib/cash.ts.
CREATE FUNCTION public.sponsored_parts(p_trip_id uuid)
RETURNS TABLE (member_id uuid, amount_paise bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_money bigint; v_people bigint; v_person record;
BEGIN
  -- Wallet money that a sponsor has in hand is their own money back.
  SELECT COALESCE(sum(greatest(s.put_in - greatest(s.given_left, 0), 0)) FILTER (WHERE s.is_sponsor), 0), count(*) FILTER (WHERE NOT s.is_sponsor AND s.costs > 0)
    INTO v_money, v_people FROM public.person_sums(p_trip_id) s;
  FOR v_person IN SELECT s.member_id AS id, s.costs FROM public.person_sums(p_trip_id) s WHERE NOT s.is_sponsor AND s.costs > 0 ORDER BY s.costs, s.member_id LOOP
    member_id := v_person.id;
    amount_paise := least(v_person.costs, v_money / v_people);
    v_money := v_money - amount_paise;
    v_people := v_people - 1;
    RETURN NEXT;
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION public.person_sums(uuid), public.sponsored_parts(uuid) FROM PUBLIC, anon, authenticated;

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
  )
  SELECT s.member_id, s.own,
    -- A sponsor gets nothing back for costs, so all they have in hand, up to what they gave, is their own.
    least(greatest(s.given_left, 0), greatest(s.put_in - CASE WHEN s.is_sponsor THEN 0 ELSE s.costs - COALESCE(part.amount_paise, 0) END, 0))::bigint
  FROM event CROSS JOIN LATERAL public.person_sums(event.id) s LEFT JOIN LATERAL public.sponsored_parts(event.id) part ON part.member_id = s.member_id
  WHERE EXISTS (SELECT 1 FROM public.cash_handovers h WHERE h.member_id = s.member_id)
    OR EXISTS (SELECT 1 FROM public.expense_cash c WHERE c.member_id = s.member_id);
$$;

-- ============ WHAT THE SHARED LINK SHOWS ============
-- Off, also for links that are in use already: only the expenses. On: also each person's share, and what they have to pay or get back.
ALTER TABLE public.trips ADD COLUMN share_show_split boolean NOT NULL DEFAULT false;

DROP POLICY IF EXISTS splits_shared_select ON public.expense_splits;
CREATE POLICY splits_shared_select ON public.expense_splits FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM public.expenses e JOIN public.trips t ON t.id = e.trip_id
    WHERE e.id = expense_splits.expense_id AND t.share_enabled AND t.share_show_split AND t.share_token = public.get_share_token()
      AND (t.share_pin IS NULL OR t.share_pin = public.get_share_pin())
  )
);

-- As before, and the new switch belongs to the right to change sharing.
CREATE OR REPLACE FUNCTION public.protect_trip_owner()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE v_apart CONSTANT text[] := ARRAY['share_enabled', 'share_token', 'share_pin', 'share_show_split', 'updated_at'];
BEGIN
  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
    RAISE EXCEPTION 'Trip ownership cannot be changed';
  END IF;
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF (NEW.share_enabled, NEW.share_token, NEW.share_pin, NEW.share_show_split) IS DISTINCT FROM (OLD.share_enabled, OLD.share_token, OLD.share_pin, OLD.share_show_split)
    AND NOT public.can_on_trip(OLD.id, 'sharing') THEN
    RAISE EXCEPTION 'You do not have permission to change sharing' USING ERRCODE = '42501';
  END IF;
  IF (to_jsonb(NEW) - v_apart) IS DISTINCT FROM (to_jsonb(OLD) - v_apart) AND NOT public.can_on_trip(OLD.id, 'settings') THEN
    RAISE EXCEPTION 'You do not have permission to change the settings' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
