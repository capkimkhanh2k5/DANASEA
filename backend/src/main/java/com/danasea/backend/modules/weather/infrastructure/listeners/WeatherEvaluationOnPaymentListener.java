package com.danasea.backend.modules.weather.infrastructure.listeners;

import com.danasea.backend.modules.order.domain.events.PaymentSuccessEvent;
import com.danasea.backend.modules.order.domain.models.SubOrderStatus;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.SubOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaSubOrderRepository;
import com.danasea.backend.modules.weather.infrastructure.jobs.SlotWeatherMonitoringJob;
import java.time.Clock;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

@Component
@RequiredArgsConstructor
public class WeatherEvaluationOnPaymentListener {

    private final JpaSubOrderRepository subOrderRepository;
    private final SlotWeatherMonitoringJob slotWeatherMonitoringJob;

    @Autowired(required = false)
    private Clock clock;

    @Async
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onPaymentSuccess(PaymentSuccessEvent event) {
        if (event == null || event.orderId() == null) {
            return;
        }
        Set<UUID> slotIds = subOrderRepository.findByMasterOrderId(event.orderId()).stream()
                .filter(sub -> sub.getStatus() == SubOrderStatus.CONFIRMED && sub.getSlotId() != null)
                .map(SubOrderJpaEntity::getSlotId)
                .collect(Collectors.toSet());

        if (slotIds.isEmpty()) {
            return;
        }

        Clock activeClock = clock != null ? clock : Clock.system(ZoneId.of("Asia/Ho_Chi_Minh"));
        LocalDateTime now = LocalDateTime.now(activeClock);

        slotIds.stream().sorted().forEach(slotId -> slotWeatherMonitoringJob.monitorSlot(slotId, now));
    }
}
