-- Drop the old create_expense function that had TEXT for p_idempotency_key
DROP FUNCTION IF EXISTS public.create_expense(
    UUID,   -- p_trip_id
    TEXT,   -- p_title
    BIGINT, -- p_amount_paise
    DATE,   -- p_expense_date
    TEXT,   -- p_payment_source
    UUID,   -- p_paid_by_member_id
    TEXT,   -- p_split_method
    TEXT,   -- p_note
    TEXT,   -- p_idempotency_key (the wrong one)
    JSONB,  -- p_splits
    TEXT,   -- p_receipt_url
    BOOLEAN,-- p_is_paid
    UUID,   -- p_category_id
    JSONB   -- p_payers
);
