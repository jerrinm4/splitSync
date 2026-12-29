-- What each person is expected to pay. Empty means no amount was set. These are targets only and never change a balance.
ALTER TABLE public.trip_member_groups ADD COLUMN amount_paise bigint
  CHECK (amount_paise > 0 AND amount_paise <= 9007199254740991);

-- For everyone who is in no group with its own amount.
ALTER TABLE public.trips ADD COLUMN per_head_paise bigint
  CHECK (per_head_paise > 0 AND per_head_paise <= 9007199254740991);
