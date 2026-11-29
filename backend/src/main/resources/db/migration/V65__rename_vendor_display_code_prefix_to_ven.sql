-- Rename canonical Vendor display code prefix from VND to VEN
-- to avoid ambiguity with Vietnam Dong (VND) currency codes.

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
        NEW.vendor_code := danasea_next_unique_code(TG_TABLE_SCHEMA, TG_TABLE_NAME, 'vendor_code', NEW.id, 'VEN', NEW.vendor_code);
    END IF;
    RETURN NEW;
END;
$$;

WITH computed AS (
    SELECT id,
           danasea_base_display_code(id, 'VEN') AS base_code,
           created_at
    FROM vendors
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
UPDATE vendors v
SET vendor_code = r.final_code
FROM ranked r
WHERE v.id = r.id
  AND (v.vendor_code IS NULL OR btrim(v.vendor_code) = '' OR v.vendor_code LIKE 'VND-%');
