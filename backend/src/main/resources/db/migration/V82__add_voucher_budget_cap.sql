ALTER TABLE discount_codes
    ADD COLUMN IF NOT EXISTS total_budget NUMERIC(19, 2),
    ADD COLUMN IF NOT EXISTS spent_budget NUMERIC(19, 2) NOT NULL DEFAULT 0;

UPDATE discount_codes d
SET spent_budget = COALESCE(r.total_deducted, 0)
FROM (
    SELECT discount_code_id, SUM(amount_deducted) AS total_deducted
    FROM discount_redemptions
    GROUP BY discount_code_id
) r
WHERE d.id = r.discount_code_id;

ALTER TABLE discount_codes DROP CONSTRAINT IF EXISTS chk_discount_codes_budget_bounds;
ALTER TABLE discount_codes
    ADD CONSTRAINT chk_discount_codes_budget_bounds
    CHECK (
        spent_budget >= 0
        AND (total_budget IS NULL OR total_budget > 0)
        AND (total_budget IS NULL OR spent_budget <= total_budget)
    );
