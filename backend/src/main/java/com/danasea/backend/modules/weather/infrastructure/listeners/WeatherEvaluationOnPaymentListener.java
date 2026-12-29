package com.danasea.backend.modules.weather.infrastructure.listeners;

import com.danasea.backend.modules.order.domain.events.PaymentSuccessEvent;
import com.danasea.backend.modules.order.domain.models.SubOrderStatus;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.SubOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaSubOrderRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceSlotRepository;
import com.danasea.backend.modules.weather.infrastructure.jobs.SlotWeatherMonitoringJob;
import java.time.Clock;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

@Slf4j
@Component
@RequiredArgsConstructor
public class WeatherEvaluationOnPaymentListener {

    private final JpaSubOrderRepository subOrderRepository;
    private final JpaServiceSlotRepository slotRepository;
    private final SlotWeatherMonitoringJob slotWeatherMonitoringJob;

    @Autowired(required = false)
    private Clock clock;

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void onPaymentSuccess(PaymentSuccessEvent event) {
        if (event == null || event.orderId() == null) {
            return;
        }
        Set<UUID> slotIds = subOrderRepository.findByMasterOrderId(event.orderId()).stream()
                .filter(sub -> sub.getStatus() == SubOrderStatus.CONFIRMED && sub.getSlotId() != null)
                .map(SubOrderJpaEntity::getSlotId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());

        if (slotIds.isEmpty()) {
            return;
        }

        Clock activeClock = clock != null ? clock : Clock.system(ZoneId.of("Asia/Ho_Chi_Minh"));
        LocalDateTime now = LocalDateTime.now(activeClock);

        for (UUID slotId : slotIds) {
            slotRepository.findById(slotId).ifPresent(slot -> {
                if (slot.getBookedCount() != null
                        && slot.getBookedCount() > 0
                        && slotWeatherMonitoringJob.isSlotWithinMonitoringHorizon(slot, now)) {
                    try {
                        boolean alerted = slotWeatherMonitoringJob.evaluateAndAlertSlot(slot);
                        if (alerted) {
                            slotWeatherMonitoringJob.checkAutoEscalationFallback(slot, now);
                        }
                    } catch (Exception ex) {
                        log.warn("Immediate weather evaluation failed for slot {}: {}", slotId, ex.getMessage());
                    }
                }
            });
        }
    }
}
