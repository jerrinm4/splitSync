-- Give each event's UPI collection its own payment link, independent of the shared expenses link and PIN.
ALTER TABLE public.trip_upi_settings
  ADD COLUMN pay_token text NOT NULL UNIQUE DEFAULT encode(extensions.gen_random_bytes(8), 'hex')
    CHECK (pay_token ~ '^[0-9a-f]{16}$');

-- Keep pay_token out of activity history just like share_token and share_pin.
CREATE OR REPLACE FUNCTION public.activity_row(p_row jsonb)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN p_row IS NULL THEN NULL ELSE
    (p_row - ARRAY['id', 'trip_id', 'owner_id', 'user_id', 'created_at', 'updated_at', 'created_by', 'idempotency_key', 'share_token', 'share_pin', 'pay_token', 'member_ids'])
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
    IF v_old->>'pay_token' IS DISTINCT FROM v_new->>'pay_token' THEN v_after := v_after || '{"pay_link_changed": true}'::jsonb; END IF;
    IF v_before = v_after THEN RETURN NULL; END IF;
  END IF;
  INSERT INTO public.audit_logs (trip_id, actor_user_id, entity_type, entity_id, action, before_data, after_data)
    VALUES (v_trip, auth.uid(), TG_ARGV[0], COALESCE(v_row->>'id', v_row->>'user_id', v_row->>'trip_id')::uuid,
      CASE TG_OP WHEN 'INSERT' THEN 'CREATE' ELSE TG_OP END, v_before, v_after);
  RETURN NULL;
END;
$$;

-- Opens a payment link using only trip_upi_settings.pay_token. Never exposes share_token, expenses, or pay_token itself.
CREATE FUNCTION public.open_shared_payment(p_code text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'name', t.name,
    'upi', CASE WHEN u.enabled THEN jsonb_build_object(
      'trip_id', u.trip_id,
      'upi_id', u.upi_id,
      'payee_name', u.payee_name,
      'amount_paise', u.amount_paise,
      'note', u.note,
      'allow_amount_edit', u.allow_amount_edit,
      'show_qr', u.show_qr,
      'show_link', u.show_link
    ) ELSE NULL END
  )
  FROM public.trip_upi_settings u
  JOIN public.trips t ON t.id = u.trip_id
  WHERE length(p_code) = 16 AND u.pay_token = p_code;
$$;
REVOKE ALL ON FUNCTION public.open_shared_payment(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.open_shared_payment(text) TO anon, authenticated;
