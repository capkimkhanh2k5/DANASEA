ALTER TABLE safety_rule_evaluations
    ADD COLUMN IF NOT EXISTS applied_category_slug VARCHAR(120),
    ADD COLUMN IF NOT EXISTS applied_rule_updated_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS applied_thunderstorm_codes VARCHAR(255);
