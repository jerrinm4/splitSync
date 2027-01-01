-- The shared link shows an overview again: what is collected, spent and left, the amount per head of each group, and every person with their totals.
-- How each expense is split stays hidden unless an admin turns it on. No saved amount changes.

-- On, also for links that are in use already.
ALTER TABLE public.trips ADD COLUMN share_show_people boolean NOT NULL DEFAULT true;
ALTER TABLE public.trips ADD COLUMN share_show_per_head boolean NOT NULL DEFAULT true;

-- What each person put in the wallet is part of what "People" shows.
DROP POLICY IF EXISTS fund_tx_shared_select ON public.fund_transactions;
CREATE POLICY fund_tx_shared_select ON public.fund_transactions FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM public.trips t
    WHERE t.id = fund_transactions.trip_id AND t.share_enabled AND t.share_show_people AND t.share_token = public.get_share_token()
      AND (t.share_pin IS NULL OR t.share_pin = public.get_share_pin())
  )
);

-- Everything the shared page shows that a visitor cannot work out from the tables. Nothing for a wrong link or PIN.
--   collected - spent = left, always. Money that people have in hand and that is theirs to keep is not part of it any more.
--   groups: the real share of the people in each group after sponsor money, and what they were asked for while the event is open. Null when it is hidden.
--   people: as in shared_person_money(), and what their expenses come to. Null when it is hidden.
-- Keep the same as personWallets() in src/lib/cash.ts and costLines() in src/lib/closing.ts.
CREATE FUNCTION public.shared_overview()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_trip public.trips; v_result jsonb;
BEGIN
  -- The same check as the policies for the shared link.
  SELECT * INTO v_trip FROM public.trips t
    WHERE t.share_enabled AND t.share_token = public.get_share_token() AND (t.share_pin IS NULL OR t.share_pin = public.get_share_pin());
  IF NOT FOUND THEN RETURN NULL; END IF;

  WITH person AS MATERIALIZED (
    SELECT s.member_id, s.is_sponsor, s.own, s.put_in, s.costs, s.costs - COALESCE(part.amount_paise, 0) AS share, m.status = 'ACTIVE' AS active,
      least(greatest(s.given_left, 0), greatest(s.put_in - CASE WHEN s.is_sponsor THEN 0 ELSE s.costs - COALESCE(part.amount_paise, 0) END, 0)) AS kept
    FROM public.person_sums(v_trip.id) s JOIN public.trip_members m ON m.id = s.member_id
      LEFT JOIN public.sponsored_parts(v_trip.id) part ON part.member_id = s.member_id
  ), total AS (
    SELECT COALESCE((SELECT sum(put_in - kept) FROM person), 0) AS collected,
      COALESCE((SELECT sum(e.amount_paise) FROM public.expenses e WHERE e.trip_id = v_trip.id AND e.status = 'ACTIVE' AND e.is_paid), 0) AS spent
  ), line AS (
    SELECT g.name, g.created_at, g.id, CASE WHEN v_trip.closed_at IS NULL THEN COALESCE(g.amount_paise, v_trip.per_head_paise) END AS asked,
      -- Before the first expense, everyone who is asked to pay counts.
      COALESCE(NULLIF(count(*) FILTER (WHERE p.costs > 0), 0), count(*) FILTER (WHERE p.active)) AS people,
      round(avg(p.share) FILTER (WHERE p.costs > 0)) AS share, min(p.share) FILTER (WHERE p.costs > 0) AS lowest, max(p.share) FILTER (WHERE p.costs > 0) AS highest
    FROM person p LEFT JOIN LATERAL (
      -- Someone in two groups with an amount belongs to the older one.
      SELECT o.id, o.name, o.amount_paise, o.created_at FROM public.trip_member_groups o
      WHERE o.trip_id = v_trip.id AND o.amount_paise > 0 AND p.member_id = ANY (o.member_ids) ORDER BY o.created_at, o.id LIMIT 1
    ) g ON true
    WHERE NOT p.is_sponsor GROUP BY g.id, g.name, g.amount_paise, g.created_at
  )
  SELECT jsonb_build_object(
    'collected', total.collected, 'left', total.collected - total.spent,
    'groups', CASE WHEN v_trip.share_show_per_head THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object('name', line.name, 'people', line.people, 'asked', line.asked, 'share', line.share, 'lowest', line.lowest, 'highest', line.highest) ORDER BY line.created_at, line.id)
      FROM line WHERE line.people > 0 AND (line.share IS NOT NULL OR line.asked IS NOT NULL)), '[]') END,
    'people', CASE WHEN v_trip.share_show_people THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object('member_id', p.member_id, 'own_paid_paise', p.own, 'kept_paise', p.kept, 'costs_paise', p.costs)) FROM person p), '[]') END
  ) INTO v_result FROM total;
  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.shared_overview() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.shared_overview() TO anon, authenticated;

-- Still asked by an app that was opened before this update. It follows the same switch.
CREATE OR REPLACE FUNCTION public.shared_person_money()
RETURNS TABLE (member_id uuid, own_paid_paise bigint, kept_paise bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH event AS (
    SELECT t.id FROM public.trips t
    WHERE t.share_enabled AND t.share_show_people AND t.share_token = public.get_share_token() AND (t.share_pin IS NULL OR t.share_pin = public.get_share_pin())
  )
  SELECT s.member_id, s.own,
    -- A sponsor gets nothing back for costs, so all they have in hand, up to what they gave, is their own.
    least(greatest(s.given_left, 0), greatest(s.put_in - CASE WHEN s.is_sponsor THEN 0 ELSE s.costs - COALESCE(part.amount_paise, 0) END, 0))::bigint
  FROM event CROSS JOIN LATERAL public.person_sums(event.id) s LEFT JOIN LATERAL public.sponsored_parts(event.id) part ON part.member_id = s.member_id
  WHERE EXISTS (SELECT 1 FROM public.cash_handovers h WHERE h.member_id = s.member_id)
    OR EXISTS (SELECT 1 FROM public.expense_cash c WHERE c.member_id = s.member_id);
$$;

-- As before, and the new switches belong to the right to change sharing.
CREATE OR REPLACE FUNCTION public.protect_trip_owner()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE v_sharing CONSTANT text[] := ARRAY['share_enabled', 'share_token', 'share_pin', 'share_show_split', 'share_show_people', 'share_show_per_head'];
BEGIN
  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
    RAISE EXCEPTION 'Trip ownership cannot be changed';
  END IF;
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF (NEW.share_enabled, NEW.share_token, NEW.share_pin, NEW.share_show_split, NEW.share_show_people, NEW.share_show_per_head)
    IS DISTINCT FROM (OLD.share_enabled, OLD.share_token, OLD.share_pin, OLD.share_show_split, OLD.share_show_people, OLD.share_show_per_head)
    AND NOT public.can_on_trip(OLD.id, 'sharing') THEN
    RAISE EXCEPTION 'You do not have permission to change sharing' USING ERRCODE = '42501';
  END IF;
  IF (to_jsonb(NEW) - v_sharing - 'updated_at') IS DISTINCT FROM (to_jsonb(OLD) - v_sharing - 'updated_at') AND NOT public.can_on_trip(OLD.id, 'settings') THEN
    RAISE EXCEPTION 'You do not have permission to change the settings' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
