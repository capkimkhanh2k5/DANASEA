-- Older enabled offers follow the policy effective at the upgrade. Existing hold
-- and order allocations retain the amounts and commission they already recorded.
ALTER TABLE flash_sales
    ALTER COLUMN snapshot_estimated_unit_cost TYPE numeric(19,2),
    ALTER COLUMN snapshot_minimum_unit_margin TYPE numeric(19,2);

ALTER TABLE flash_sales DISABLE TRIGGER flash_sale_terms_immutable;

WITH parsed_config AS (
    SELECT key, CASE
        WHEN pg_input_is_valid(trim(value), 'numeric') THEN trim(value)::numeric
    END AS amount
    FROM system_configs
    WHERE key IN ('PLATFORM_COMMISSION_RATE', 'FLASH_SALE_MAX_SUBSIDY_RATIO',
                  'FLASH_SALE_ESTIMATED_UNIT_COST', 'FLASH_SALE_MINIMUM_UNIT_MARGIN')
), config AS (
    SELECT
        max(round(CASE WHEN amount > 1 THEN amount / 100 ELSE amount END, 6))
            FILTER (WHERE key = 'PLATFORM_COMMISSION_RATE' AND amount BETWEEN 0 AND 100) AS rate,
        max(round(CASE WHEN amount > 1 THEN amount / 100 ELSE amount END, 6))
            FILTER (WHERE key = 'FLASH_SALE_MAX_SUBSIDY_RATIO' AND amount BETWEEN 0 AND 100) AS ratio,
        max(round(amount, 2)) FILTER (WHERE key = 'FLASH_SALE_ESTIMATED_UNIT_COST'
                                     AND round(amount, 2) BETWEEN 0 AND 99999999999999999.99) AS unit_cost,
        max(round(amount, 2)) FILTER (WHERE key = 'FLASH_SALE_MINIMUM_UNIT_MARGIN'
                                     AND round(amount, 2) BETWEEN 0 AND 99999999999999999.99) AS minimum_margin
    FROM parsed_config
), onboarding AS (
    SELECT commission_rate, coalesce(duration_days, 90) AS duration_days
    FROM commission_rules
    WHERE target_type = 'ONBOARDING' AND is_active
    ORDER BY priority DESC, id
    LIMIT 1
), snapshots AS (
    SELECT sale.id, vendor_policy.id AS policy_id, coalesce(vendor_policy.version, 1) AS version,
           coalesce(
                CASE WHEN vendor.verification_status = 'APPROVED'
                       AND CURRENT_TIMESTAMP < coalesce(vendor.verified_at, vendor.created_at)
                           + onboarding.duration_days * interval '24 hours'
                     THEN onboarding.commission_rate END,
                category_rule.commission_rate,
                config.rate
           ) AS rate,
           coalesce(vendor_policy.maximum_subsidy_ratio, config.ratio) AS ratio,
           coalesce(vendor_policy.estimated_unit_cost, config.unit_cost, 0) AS unit_cost,
           coalesce(vendor_policy.minimum_unit_margin, config.minimum_margin, 0) AS minimum_margin,
           coalesce(vendor_policy.provenance, 'PLATFORM_CONFIG') AS provenance
    FROM flash_sales sale
    JOIN services service ON service.id = sale.service_id
    JOIN vendors vendor ON vendor.id = service.vendor_id
    CROSS JOIN config
    LEFT JOIN onboarding ON true
    LEFT JOIN LATERAL (
        SELECT rule.commission_rate FROM commission_rules rule
        WHERE rule.target_type = 'CATEGORY' AND rule.category_id = service.category_id AND rule.is_active
        ORDER BY rule.priority DESC, rule.id
        LIMIT 1
    ) category_rule ON true
    LEFT JOIN LATERAL (
        SELECT policy.* FROM vendor_commission_policies policy
        WHERE policy.vendor_id = vendor.id ORDER BY policy.version DESC LIMIT 1
    ) vendor_policy ON true
    WHERE sale.status = 'ENABLED' AND sale.ends_at > CURRENT_TIMESTAMP
      AND sale.snapshot_commission_rate IS NULL
)
-- Permit only this migration to populate the new fields on already enabled rows.
UPDATE flash_sales sale
SET policy_id = snapshot.policy_id,
    snapshot_policy_version = snapshot.version,
    snapshot_commission_rate = snapshot.rate,
    snapshot_maximum_subsidy_ratio = snapshot.ratio,
    snapshot_estimated_unit_cost = snapshot.unit_cost,
    snapshot_minimum_unit_margin = snapshot.minimum_margin,
    snapshot_policy_provenance = snapshot.provenance
FROM snapshots snapshot
WHERE sale.id = snapshot.id AND snapshot.rate IS NOT NULL AND snapshot.ratio IS NOT NULL;

ALTER TABLE flash_sales ENABLE TRIGGER flash_sale_terms_immutable;
