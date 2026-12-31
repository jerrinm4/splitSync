-- One wallet per person, and sponsors.

-- A sponsor is a person in the event who gives money but has no share of their own to pay. The text is what they are
-- called in the app and in messages, such as "Sponsor". Empty for everyone else.
ALTER TABLE public.trip_members ADD COLUMN sponsor_label text
  CHECK (char_length(trim(sponsor_label)) BETWEEN 1 AND 30);

-- What people pay for uses the wallet money they were given first; only what is above that is their own money.
-- The shared link cannot read who was given money, so it asks for the results it needs to show correct balances:
--   own_paid_paise: what they paid with their own money
--   kept_paise: what they already have in hand of the money they get back
-- It says nothing about wallet money somebody still has to spend or return. Only people who were given money are listed.
-- Keep the same as personWallets() in src/lib/cash.ts.
CREATE FUNCTION public.shared_person_money()
RETURNS TABLE (member_id uuid, own_paid_paise bigint, kept_paise bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH event AS (
    -- The same check as the policies for the shared link.
    SELECT t.id FROM public.trips t
    WHERE t.share_enabled AND t.share_token = public.get_share_token() AND (t.share_pin IS NULL OR t.share_pin = public.get_share_pin())
  ), paid AS (
    SELECT e.* FROM public.expenses e JOIN event ON event.id = e.trip_id WHERE e.status = 'ACTIVE' AND e.is_paid
  ), bought AS (
    SELECT c.member_id, paid.amount_paise FROM paid JOIN public.expense_cash c ON c.expense_id = paid.id WHERE paid.payment_source = 'TRIP_WALLET'
    UNION ALL
    SELECT p.member_id, p.amount_paise FROM paid JOIN public.expense_payers p ON p.expense_id = paid.id WHERE paid.payment_source = 'MEMBER'
    UNION ALL
    -- Older expenses name one payer on the expense itself.
    SELECT paid.paid_by_member_id, paid.amount_paise FROM paid WHERE paid.payment_source = 'MEMBER' AND paid.paid_by_member_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.expense_payers p WHERE p.expense_id = paid.id)
  ), person AS (
    SELECT m.id,
      COALESCE((SELECT sum(CASE h.type WHEN 'GIVE' THEN h.amount_paise ELSE -h.amount_paise END) FROM public.cash_handovers h WHERE h.member_id = m.id), 0) AS given,
      COALESCE((SELECT sum(b.amount_paise) FROM bought b WHERE b.member_id = m.id), 0) AS bought,
      COALESCE((SELECT sum(CASE f.transaction_type WHEN 'ADD' THEN f.amount_paise ELSE -f.amount_paise END) FROM public.fund_transactions f WHERE f.member_id = m.id AND f.status = 'ACTIVE'), 0) AS added,
      COALESCE((SELECT sum(s.amount_paise) FROM paid JOIN public.expense_splits s ON s.expense_id = paid.id WHERE s.member_id = m.id), 0) AS share
    FROM public.trip_members m JOIN event ON event.id = m.trip_id
    WHERE EXISTS (SELECT 1 FROM public.cash_handovers h WHERE h.member_id = m.id)
      OR EXISTS (SELECT 1 FROM public.expense_cash c WHERE c.member_id = m.id)
  )
  SELECT id, greatest(bought - given, 0)::bigint,
    least(greatest(given - bought, 0), greatest(greatest(bought - given, 0) + added - share, 0))::bigint
  FROM person;
$$;
REVOKE ALL ON FUNCTION public.shared_person_money() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.shared_person_money() TO anon, authenticated;
