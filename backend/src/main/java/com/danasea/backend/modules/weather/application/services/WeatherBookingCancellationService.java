package com.danasea.backend.modules.weather.application.services;

import com.danasea.backend.modules.order.application.services.DisruptionDecisionService;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceSlotJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceSlotRepository;

import lombok.RequiredArgsConstructor;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

@Service
@RequiredArgsConstructor
public class WeatherBookingCancellationService {
    private final DisruptionDecisionService decisions;
    private final JpaServiceSlotRepository slots;

    /** Commit the checkout gate before scanning bookings so a concurrent capture cannot slip through. */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public boolean closeDeparture(UUID slotId) {
        return slots.cancelForWeather(slotId) > 0
                || slots.findById(slotId).map(ServiceSlotJpaEntity::isWeatherCancelled).orElse(false);
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public boolean cancel(UUID subOrderId, UUID expectedSlotId, UUID evaluationId) {
        return decisions.forceWeatherRefund(subOrderId, expectedSlotId, evaluationId);
    }
}
