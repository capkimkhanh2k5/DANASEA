package com.danasea.backend.modules.flashsale.infrastructure;

import com.danasea.backend.modules.service.domain.ports.ActiveFlashSaleOptionPort;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
public class ActiveFlashSaleOptionAdapter implements ActiveFlashSaleOptionPort {

    private final JdbcTemplate db;

    public ActiveFlashSaleOptionAdapter(JdbcTemplate db) {
        this.db = db;
    }

    @Override
    public boolean hasActiveEnabledFlashSale(UUID optionId) {
        if (optionId == null) {
            return false;
        }
        return Boolean.TRUE.equals(db.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM flash_sales WHERE option_id = ? AND status = 'ENABLED' AND ends_at > CURRENT_TIMESTAMP)",
                Boolean.class,
                optionId));
    }

    @Override
    public boolean hasActiveEnabledFlashSaleForService(UUID serviceId) {
        if (serviceId == null) {
            return false;
        }
        return Boolean.TRUE.equals(db.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM flash_sales WHERE service_id = ? AND status = 'ENABLED' AND ends_at > CURRENT_TIMESTAMP)",
                Boolean.class,
                serviceId));
    }

    @Override
    public boolean hasActiveEnabledCategoryFlashSaleForService(UUID serviceId) {
        if (serviceId == null) {
            return false;
        }
        return Boolean.TRUE.equals(db.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM flash_sales fs JOIN flash_sale_campaigns c ON c.id = fs.campaign_id WHERE fs.service_id = ? AND fs.status = 'ENABLED' AND fs.ends_at > CURRENT_TIMESTAMP AND c.scope_type = 'CATEGORY')",
                Boolean.class,
                serviceId));
    }
}
