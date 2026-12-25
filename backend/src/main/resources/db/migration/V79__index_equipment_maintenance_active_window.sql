CREATE INDEX IF NOT EXISTS idx_equipment_maintenance_active_window
    ON equipment_maintenance(equipment_id, ends_at DESC, starts_at);
