ALTER TABLE discount_codes
    ADD COLUMN IF NOT EXISTS category_id UUID NULL REFERENCES categories(id);

CREATE INDEX IF NOT EXISTS idx_discount_codes_category_id
    ON discount_codes (category_id)
    WHERE category_id IS NOT NULL;
