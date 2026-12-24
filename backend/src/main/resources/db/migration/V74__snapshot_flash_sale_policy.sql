-- V74__snapshot_flash_sale_policy.sql
-- Snapshot commission and subsidy policy parameters on flash_sales when enabled
-- so active and historical Flash Sales are unaffected by subsequent system_configs
-- or commission rule changes.

ALTER TABLE flash_sales
    ADD COLUMN IF NOT EXISTS snapshot_policy_version integer,
    ADD COLUMN IF NOT EXISTS snapshot_commission_rate numeric(8,6),
    ADD COLUMN IF NOT EXISTS snapshot_maximum_subsidy_ratio numeric(8,6),
    ADD COLUMN IF NOT EXISTS snapshot_estimated_unit_cost numeric(14,2),
    ADD COLUMN IF NOT EXISTS snapshot_minimum_unit_margin numeric(14,2),
    ADD COLUMN IF NOT EXISTS snapshot_policy_provenance varchar(200);

ALTER TABLE flash_sales
    ADD CONSTRAINT flash_sales_snapshot_ratio_chk CHECK (
        (snapshot_commission_rate IS NULL OR (snapshot_commission_rate >= 0 AND snapshot_commission_rate <= 1))
        AND (snapshot_maximum_subsidy_ratio IS NULL OR (snapshot_maximum_subsidy_ratio >= 0 AND snapshot_maximum_subsidy_ratio <= 1))
        AND (snapshot_estimated_unit_cost IS NULL OR snapshot_estimated_unit_cost >= 0)
        AND (snapshot_minimum_unit_margin IS NULL OR snapshot_minimum_unit_margin >= 0)
    );
