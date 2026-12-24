CREATE TABLE IF NOT EXISTS flash_sale_campaigns (
    id uuid PRIMARY KEY,
    name varchar(160) NOT NULL,
    scope_type varchar(20) NOT NULL CHECK (scope_type IN ('SPECIFIC', 'CATEGORY', 'VENDOR')),
    scope_target_id uuid NULL,
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL,
    created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (starts_at < ends_at)
);

CREATE INDEX IF NOT EXISTS idx_flash_sale_campaigns_created_at
    ON flash_sale_campaigns (created_at DESC);

ALTER TABLE flash_sales
    ADD COLUMN IF NOT EXISTS campaign_id uuid NULL REFERENCES flash_sale_campaigns(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_flash_sales_campaign_id
    ON flash_sales (campaign_id)
    WHERE campaign_id IS NOT NULL;
