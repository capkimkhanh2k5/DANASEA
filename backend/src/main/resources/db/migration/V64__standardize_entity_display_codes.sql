-- Standardize persistent display codes across 11 core business tables (joining master_orders & sub_orders from V63)
-- Canonical prefixes:
--   master_orders    -> ORD-XXXXXXXX  (existing order_code)
--   sub_orders       -> SUB-XXXXXXXX  (existing sub_order_code)
--   disputes         -> DISP-XXXXXXXX (dispute_code)
--   refunds          -> REF-XXXXXXXX  (refund_code)
--   payout_requests  -> PAYV-XXXXXXXX (payout_code, vendor payout)
--   payments         -> PAYU-XXXXXXXX (payment_code, customer payment)
--   settlements      -> STL-XXXXXXXX  (settlement_code)
--   services         -> SRV-XXXXXXXX  (service_code)
--   service_slots    -> SLOT-XXXXXXXX (slot_code)
--   ai_itineraries   -> ITIN-XXXXXXXX (itinerary_code)
--   vendor_equipment -> EQP-XXXXXXXX  (equipment_code)
--   reviews          -> REV-XXXXXXXX  (review_code)
--   vendors          -> VND-XXXXXXXX  (vendor_code)
-- Also installs collision-safe BEFORE INSERT triggers (-2, -3 suffix) on all 13 tables.

CREATE OR REPLACE FUNCTION danasea_base_display_code(p_id UUID, p_prefix TEXT)
RETURNS VARCHAR(24)
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_clean TEXT;
    v_head8 TEXT;
    v_distinct_chars INTEGER;
    v_hex TEXT;
BEGIN
    IF p_id IS NULL THEN
        RETURN NULL;
    END IF;
    v_clean := replace(lower(p_id::text), '-', '');
    v_head8 := substr(v_clean, 1, 8);
    SELECT count(DISTINCT ch) INTO v_distinct_chars
    FROM regexp_split_to_table(v_head8, '') AS ch;

    IF v_clean ~ '^(00010000|00020000|00040000|00050000|00060000|00080000|00090000|b0010000|b0020000|00000000)'
       OR v_distinct_chars <= 2 THEN
        v_hex := substr(v_clean, 1, 4) || right(v_clean, 4);
    ELSE
        v_hex := v_head8;
    END IF;

    RETURN upper(btrim(p_prefix)) || '-' || upper(v_hex);
END;
$$;

CREATE OR REPLACE FUNCTION danasea_next_unique_code(
    p_schema TEXT,
    p_table TEXT,
    p_col TEXT,
    p_id UUID,
    p_prefix TEXT,
    p_current TEXT
)
RETURNS VARCHAR(24)
LANGUAGE plpgsql
AS $$
DECLARE
    v_base VARCHAR(24);
    v_candidate VARCHAR(24);
    v_exists BOOLEAN;
    v_suffix INTEGER := 2;
BEGIN
    IF p_id IS NULL THEN
        RETURN p_current;
    END IF;

    IF p_current IS NULL OR btrim(p_current) = '' THEN
        v_base := danasea_base_display_code(p_id, p_prefix);
    ELSE
        v_base := upper(btrim(p_current));
    END IF;

    v_candidate := v_base;
    LOOP
        EXECUTE format(
            'SELECT EXISTS (SELECT 1 FROM %I.%I WHERE %I = $1 AND id <> $2)',
            p_schema, p_table, p_col
        ) INTO v_exists USING v_candidate, p_id;

        EXIT WHEN NOT v_exists;
        v_candidate := v_base || '-' || v_suffix;
        v_suffix := v_suffix + 1;
    END LOOP;

    RETURN v_candidate;
END;
$$;

CREATE OR REPLACE FUNCTION danasea_ensure_display_code_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_TABLE_NAME = 'master_orders' THEN
        NEW.order_code := danasea_next_unique_code(TG_TABLE_SCHEMA, TG_TABLE_NAME, 'order_code', NEW.id, 'ORD', NEW.order_code);
    ELSIF TG_TABLE_NAME = 'sub_orders' THEN
        NEW.sub_order_code := danasea_next_unique_code(TG_TABLE_SCHEMA, TG_TABLE_NAME, 'sub_order_code', NEW.id, 'SUB', NEW.sub_order_code);
    ELSIF TG_TABLE_NAME = 'disputes' THEN
        NEW.dispute_code := danasea_next_unique_code(TG_TABLE_SCHEMA, TG_TABLE_NAME, 'dispute_code', NEW.id, 'DISP', NEW.dispute_code);
    ELSIF TG_TABLE_NAME = 'refunds' THEN
        NEW.refund_code := danasea_next_unique_code(TG_TABLE_SCHEMA, TG_TABLE_NAME, 'refund_code', NEW.id, 'REF', NEW.refund_code);
    ELSIF TG_TABLE_NAME = 'payout_requests' THEN
        NEW.payout_code := danasea_next_unique_code(TG_TABLE_SCHEMA, TG_TABLE_NAME, 'payout_code', NEW.id, 'PAYV', NEW.payout_code);
    ELSIF TG_TABLE_NAME = 'payments' THEN
        NEW.payment_code := danasea_next_unique_code(TG_TABLE_SCHEMA, TG_TABLE_NAME, 'payment_code', NEW.id, 'PAYU', NEW.payment_code);
    ELSIF TG_TABLE_NAME = 'settlements' THEN
        NEW.settlement_code := danasea_next_unique_code(TG_TABLE_SCHEMA, TG_TABLE_NAME, 'settlement_code', NEW.id, 'STL', NEW.settlement_code);
    ELSIF TG_TABLE_NAME = 'services' THEN
        NEW.service_code := danasea_next_unique_code(TG_TABLE_SCHEMA, TG_TABLE_NAME, 'service_code', NEW.id, 'SRV', NEW.service_code);
    ELSIF TG_TABLE_NAME = 'service_slots' THEN
        NEW.slot_code := danasea_next_unique_code(TG_TABLE_SCHEMA, TG_TABLE_NAME, 'slot_code', NEW.id, 'SLOT', NEW.slot_code);
    ELSIF TG_TABLE_NAME = 'ai_itineraries' THEN
        NEW.itinerary_code := danasea_next_unique_code(TG_TABLE_SCHEMA, TG_TABLE_NAME, 'itinerary_code', NEW.id, 'ITIN', NEW.itinerary_code);
    ELSIF TG_TABLE_NAME = 'vendor_equipment' THEN
        NEW.equipment_code := danasea_next_unique_code(TG_TABLE_SCHEMA, TG_TABLE_NAME, 'equipment_code', NEW.id, 'EQP', NEW.equipment_code);
    ELSIF TG_TABLE_NAME = 'reviews' THEN
        NEW.review_code := danasea_next_unique_code(TG_TABLE_SCHEMA, TG_TABLE_NAME, 'review_code', NEW.id, 'REV', NEW.review_code);
    ELSIF TG_TABLE_NAME = 'vendors' THEN
        NEW.vendor_code := danasea_next_unique_code(TG_TABLE_SCHEMA, TG_TABLE_NAME, 'vendor_code', NEW.id, 'VND', NEW.vendor_code);
    END IF;
    RETURN NEW;
END;
$$;

-- 1. Add columns to the 11 tables
ALTER TABLE disputes         ADD COLUMN IF NOT EXISTS dispute_code   VARCHAR(24);
ALTER TABLE refunds          ADD COLUMN IF NOT EXISTS refund_code    VARCHAR(24);
ALTER TABLE payout_requests  ADD COLUMN IF NOT EXISTS payout_code    VARCHAR(24);
ALTER TABLE payments         ADD COLUMN IF NOT EXISTS payment_code   VARCHAR(24);
ALTER TABLE settlements      ADD COLUMN IF NOT EXISTS settlement_code VARCHAR(24);
ALTER TABLE services         ADD COLUMN IF NOT EXISTS service_code   VARCHAR(24);
ALTER TABLE service_slots    ADD COLUMN IF NOT EXISTS slot_code      VARCHAR(24);
ALTER TABLE ai_itineraries   ADD COLUMN IF NOT EXISTS itinerary_code VARCHAR(24);
ALTER TABLE vendor_equipment ADD COLUMN IF NOT EXISTS equipment_code VARCHAR(24);
ALTER TABLE reviews          ADD COLUMN IF NOT EXISTS review_code    VARCHAR(24);
ALTER TABLE vendors          ADD COLUMN IF NOT EXISTS vendor_code    VARCHAR(24);

-- 2. Collision-safe deterministic backfill for all 11 tables
DO $$
DECLARE
    spec RECORD;
BEGIN
    FOR spec IN
        SELECT * FROM (VALUES
            ('disputes',         'dispute_code',    'DISP', 'uq_disputes_dispute_code'),
            ('refunds',          'refund_code',     'REF',  'uq_refunds_refund_code'),
            ('payout_requests',  'payout_code',     'PAYV', 'uq_payout_requests_payout_code'),
            ('payments',         'payment_code',    'PAYU', 'uq_payments_payment_code'),
            ('settlements',      'settlement_code', 'STL',  'uq_settlements_settlement_code'),
            ('services',         'service_code',    'SRV',  'uq_services_service_code'),
            ('service_slots',    'slot_code',       'SLOT', 'uq_service_slots_slot_code'),
            ('ai_itineraries',   'itinerary_code',  'ITIN', 'uq_ai_itineraries_itinerary_code'),
            ('vendor_equipment', 'equipment_code',  'EQP',  'uq_vendor_equipment_equipment_code'),
            ('reviews',          'review_code',     'REV',  'uq_reviews_review_code'),
            ('vendors',          'vendor_code',     'VND',  'uq_vendors_vendor_code')
        ) AS t(tbl, col, prefix, idx_name)
    LOOP
        EXECUTE format($sql$
            WITH computed AS (
                SELECT id,
                       danasea_base_display_code(id, %L) AS base_code,
                       created_at
                FROM %I
            ),
            ranked AS (
                SELECT id,
                       CASE
                           WHEN row_number() OVER (PARTITION BY base_code ORDER BY created_at NULLS LAST, id) = 1
                           THEN base_code
                           ELSE base_code || '-' || row_number() OVER (PARTITION BY base_code ORDER BY created_at NULLS LAST, id)
                       END AS final_code
                FROM computed
            )
            UPDATE %I target
            SET %I = r.final_code
            FROM ranked r
            WHERE target.id = r.id
              AND (target.%I IS NULL OR btrim(target.%I) = '')
        $sql$, spec.prefix, spec.tbl, spec.tbl, spec.col, spec.col, spec.col);

        EXECUTE format(
            'CREATE UNIQUE INDEX IF NOT EXISTS %I ON %I (%I) WHERE %I IS NOT NULL',
            spec.idx_name, spec.tbl, spec.col, spec.col
        );
    END LOOP;
END;
$$;

-- 3. Attach runtime collision-safe BEFORE INSERT triggers on all 13 tables
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'master_orders', 'sub_orders', 'disputes', 'refunds', 'payout_requests',
        'payments', 'settlements', 'services', 'service_slots', 'ai_itineraries',
        'vendor_equipment', 'reviews', 'vendors'
    ]
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', 'trg_' || tbl || '_display_code', tbl);
        EXECUTE format(
            'CREATE TRIGGER %I BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION danasea_ensure_display_code_trigger()',
            'trg_' || tbl || '_display_code', tbl
        );
    END LOOP;
END;
$$;
