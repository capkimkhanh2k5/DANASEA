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
}
