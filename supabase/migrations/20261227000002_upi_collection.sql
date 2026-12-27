-- One UPI collection per trip, shown on the shared link while it is enabled.
CREATE TABLE public.trip_upi_settings (
  trip_id uuid PRIMARY KEY REFERENCES public.trips(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  upi_id text NOT NULL CHECK (upi_id ~ '^[A-Za-z0-9._-]{2,255}@[A-Za-z][A-Za-z0-9.-]{1,63}$'),
  payee_name text NOT NULL CHECK (char_length(trim(payee_name)) BETWEEN 1 AND 99),
  amount_paise bigint NOT NULL CHECK (amount_paise BETWEEN 100 AND 10000000),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 80),
  allow_amount_edit boolean NOT NULL DEFAULT false,
  show_qr boolean NOT NULL DEFAULT true,
  show_link boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.trip_upi_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY upi_admin_select ON public.trip_upi_settings FOR SELECT TO authenticated
  USING (public.is_trip_admin(trip_id));

-- Only the owner decides where money goes.
CREATE POLICY upi_owner_insert ON public.trip_upi_settings FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.trips t WHERE t.id = trip_upi_settings.trip_id AND t.owner_id = auth.uid()));
CREATE POLICY upi_owner_update ON public.trip_upi_settings FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.trips t WHERE t.id = trip_upi_settings.trip_id AND t.owner_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.trips t WHERE t.id = trip_upi_settings.trip_id AND t.owner_id = auth.uid()));
CREATE POLICY upi_owner_delete ON public.trip_upi_settings FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.trips t WHERE t.id = trip_upi_settings.trip_id AND t.owner_id = auth.uid()));

CREATE POLICY upi_shared_select ON public.trip_upi_settings FOR SELECT TO anon, authenticated USING (
  enabled AND EXISTS (
    SELECT 1 FROM public.trips t WHERE t.id = trip_upi_settings.trip_id
      AND t.share_enabled AND t.share_token = public.get_share_token()
      AND (t.share_pin IS NULL OR t.share_pin = public.get_share_pin())
  )
);
REVOKE ALL ON public.trip_upi_settings FROM anon;
GRANT SELECT ON public.trip_upi_settings TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.trip_upi_settings TO authenticated;

CREATE TRIGGER trg_trip_upi_settings_updated_at BEFORE UPDATE ON public.trip_upi_settings
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
CREATE TRIGGER log_upi_change AFTER INSERT OR UPDATE OR DELETE ON public.trip_upi_settings
  FOR EACH ROW EXECUTE FUNCTION public.log_row_change('UPI');
