LOCK TABLE system_configs IN SHARE ROW EXCLUSIVE MODE;

INSERT INTO system_configs (id, "key", "value", description, created_at, updated_at)
SELECT gen_random_uuid(), 'FLASH_SALE_MAX_SUBSIDY_RATIO', '0.80',
       'Default maximum Flash Sale subsidy ratio relative to commission (0 to 1)', now(), now()
WHERE NOT EXISTS (SELECT 1 FROM system_configs WHERE "key" = 'FLASH_SALE_MAX_SUBSIDY_RATIO');

INSERT INTO system_configs (id, "key", "value", description, created_at, updated_at)
SELECT gen_random_uuid(), 'FLASH_SALE_ESTIMATED_UNIT_COST', '0',
       'Default estimated platform unit cost for Flash Sale (VND)', now(), now()
WHERE NOT EXISTS (SELECT 1 FROM system_configs WHERE "key" = 'FLASH_SALE_ESTIMATED_UNIT_COST');

INSERT INTO system_configs (id, "key", "value", description, created_at, updated_at)
SELECT gen_random_uuid(), 'FLASH_SALE_MINIMUM_UNIT_MARGIN', '0',
       'Default minimum retained platform unit margin for Flash Sale (VND)', now(), now()
WHERE NOT EXISTS (SELECT 1 FROM system_configs WHERE "key" = 'FLASH_SALE_MINIMUM_UNIT_MARGIN');
