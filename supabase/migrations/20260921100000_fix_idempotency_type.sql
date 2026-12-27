-- Fix: idempotency_key parameter should be UUID instead of TEXT
CREATE OR REPLACE FUNCTION public.create_expense(
    p_trip_id UUID,
    p_title TEXT,
    p_amount_paise BIGINT,
    p_expense_date DATE,
    p_payment_source TEXT,
    p_paid_by_member_id UUID,
    p_split_method TEXT,
    p_note TEXT,
    p_idempotency_key UUID,
    p_splits JSONB,
    p_receipt_url TEXT DEFAULT NULL,
    p_is_paid BOOLEAN DEFAULT TRUE,
    p_category_id UUID DEFAULT NULL,
    p_payers JSONB DEFAULT NULL -- New argument for multiple payers
) RETURNS UUID AS $$
DECLARE
    v_expense_id UUID;
    v_split JSONB;
    v_payer JSONB;
BEGIN
    -- Idempotency check
    SELECT id INTO v_expense_id FROM public.expenses WHERE idempotency_key = p_idempotency_key;
    IF v_expense_id IS NOT NULL THEN
        RETURN v_expense_id;
    END IF;

    -- Insert expense
    INSERT INTO public.expenses (
        trip_id, title, amount_paise, expense_date, payment_source, paid_by_member_id,
        split_method, note, idempotency_key, created_by, receipt_url, is_paid, category_id
    ) VALUES (
        p_trip_id, p_title, p_amount_paise, p_expense_date, p_payment_source, p_paid_by_member_id,
        p_split_method, p_note, p_idempotency_key, auth.uid(), p_receipt_url, p_is_paid, p_category_id
    ) RETURNING id INTO v_expense_id;

    -- Insert splits
    FOR v_split IN SELECT * FROM jsonb_array_elements(p_splits)
    LOOP
        INSERT INTO public.expense_splits (expense_id, member_id, amount_paise)
        VALUES (v_expense_id, (v_split->>'member_id')::UUID, (v_split->>'amount_paise')::BIGINT);
    END LOOP;

    -- Insert payers (if provided, else fallback to single payer)
    IF p_payers IS NOT NULL AND jsonb_array_length(p_payers) > 0 THEN
        FOR v_payer IN SELECT * FROM jsonb_array_elements(p_payers)
        LOOP
            INSERT INTO public.expense_payers (expense_id, member_id, amount_paise)
            VALUES (v_expense_id, (v_payer->>'member_id')::UUID, (v_payer->>'amount_paise')::BIGINT);
        END LOOP;
    ELSIF p_payment_source = 'MEMBER' AND p_paid_by_member_id IS NOT NULL THEN
        INSERT INTO public.expense_payers (expense_id, member_id, amount_paise)
        VALUES (v_expense_id, p_paid_by_member_id, p_amount_paise);
    END IF;

    -- Insert audit log
    INSERT INTO audit_logs (trip_id, actor_user_id, entity_type, entity_id, action, after_data)
    VALUES (
        p_trip_id, auth.uid(), 'EXPENSE', v_expense_id, 'CREATE',
        jsonb_build_object('title', p_title, 'amount_paise', p_amount_paise, 'splits', p_splits, 'is_paid', p_is_paid, 'payers', p_payers)
    );

    RETURN v_expense_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
