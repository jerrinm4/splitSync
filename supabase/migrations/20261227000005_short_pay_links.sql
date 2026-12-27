-- A payment link carries only the first 16 letters and digits of the share token, so it stays short in a chat.
-- They hold about 60 random bits, too many to guess, and they stop working together with the token they come from.
CREATE INDEX idx_trips_pay_code ON public.trips (left(replace(share_token, '-', ''), 16)) WHERE share_enabled;

-- Gives back the full token. The PIN and every access rule still apply after this.
CREATE FUNCTION public.open_pay_link(p_code text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN count(*) = 1 THEN min(t.share_token) END
  FROM public.trips t
  WHERE t.share_enabled AND length(p_code) = 16 AND left(replace(t.share_token, '-', ''), 16) = p_code;
$$;
REVOKE ALL ON FUNCTION public.open_pay_link(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.open_pay_link(text) TO anon, authenticated;
