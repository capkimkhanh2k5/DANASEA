package com.danasea.backend.modules.weather.infrastructure.persistence;

import java.util.UUID;
import java.util.function.Supplier;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Component
@RequiredArgsConstructor
public class WeatherSlotLock {

    private final JdbcTemplate jdbc;

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public <T> T evaluate(UUID slotId, Supplier<T> evaluation) {
        acquire(slotId);
        return evaluation.get();
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void acquire(UUID slotId) {
        // Serialize weather writers without locking the inventory row used by payment and refunds.
        jdbc.queryForList("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", "weather-slot:" + slotId);
    }
}
