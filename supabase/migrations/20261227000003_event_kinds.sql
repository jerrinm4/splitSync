-- Trips become events of any kind. Everything saved so far stays a trip.
ALTER TABLE public.trips ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'TRIP'
  CHECK (kind IN ('TRIP', 'PARTY', 'WEDDING', 'GIFT', 'HOME', 'OTHER'));
