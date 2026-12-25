ALTER TABLE flash_sales
    ADD COLUMN IF NOT EXISTS max_per_user integer NULL
    CHECK (max_per_user IS NULL OR max_per_user > 0);

ALTER TABLE flash_sale_allocations
    ADD COLUMN IF NOT EXISTS customer_id uuid REFERENCES users(id) ON DELETE RESTRICT;

UPDATE flash_sale_allocations a
SET customer_id = b.customer_id
FROM bookings b
WHERE a.booking_id = b.id AND a.customer_id IS NULL;

ALTER TABLE flash_sale_allocations
    ALTER COLUMN customer_id SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_flash_sale_allocations_sale_customer_state
    ON flash_sale_allocations (flash_sale_id, customer_id, state);

CREATE OR REPLACE FUNCTION guard_flash_sale_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    campaign flash_sales%ROWTYPE;
    used_quantity bigint;
    used_budget numeric;
    used_by_customer bigint;
BEGIN
    IF TG_OP='UPDATE' THEN
        IF (to_jsonb(NEW)-'state'-'updated_at') IS DISTINCT FROM (to_jsonb(OLD)-'state'-'updated_at')
            OR OLD.state <> 'RESERVED' OR NEW.state NOT IN ('CONSUMED','RELEASED') THEN
            RAISE EXCEPTION 'Allocation snapshots are immutable; terminal transitions occur once';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.customer_id IS NULL THEN
        SELECT b.customer_id INTO NEW.customer_id FROM bookings b WHERE b.id = NEW.booking_id;
    END IF;
    SELECT * INTO STRICT campaign FROM flash_sales WHERE id=NEW.flash_sale_id FOR UPDATE;
    IF NEW.original_unit_price IS DISTINCT FROM campaign.original_unit_price
        OR NEW.unit_subsidy <> campaign.unit_subsidy THEN
        RAISE EXCEPTION 'Allocation does not match the enabled financial terms';
    END IF;
    IF NEW.state <> 'RESERVED' OR campaign.status <> 'ENABLED'
        OR clock_timestamp() < campaign.starts_at OR clock_timestamp() >= campaign.ends_at THEN
        RAISE EXCEPTION 'Flash Sale unavailable';
    END IF;
    SELECT coalesce(sum(quantity),0),coalesce(sum(subsidy_amount),0) INTO used_quantity,used_budget
        FROM flash_sale_allocations WHERE flash_sale_id=NEW.flash_sale_id AND state IN ('RESERVED','CONSUMED');
    IF used_quantity+NEW.quantity>campaign.quota OR used_budget+NEW.subsidy_amount>campaign.budget THEN
        RAISE EXCEPTION 'Flash Sale quota or budget exhausted';
    END IF;
    IF campaign.max_per_user IS NOT NULL THEN
        SELECT coalesce(sum(quantity),0) INTO used_by_customer
            FROM flash_sale_allocations
            WHERE flash_sale_id=NEW.flash_sale_id
              AND customer_id=NEW.customer_id
              AND state IN ('RESERVED','CONSUMED');
        IF used_by_customer+NEW.quantity>campaign.max_per_user THEN
            RAISE EXCEPTION 'Flash Sale per-user limit exceeded';
        END IF;
    END IF;
    RETURN NEW;
END $$;
