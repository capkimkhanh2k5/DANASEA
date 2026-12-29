package com.danasea.backend.modules.weather;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.danasea.backend.modules.order.domain.events.PaymentSuccessEvent;
import com.danasea.backend.modules.order.domain.models.SubOrderStatus;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.SubOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaSubOrderRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceSlotJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceSlotRepository;
import com.danasea.backend.modules.weather.infrastructure.jobs.SlotWeatherMonitoringJob;
import com.danasea.backend.modules.weather.infrastructure.listeners.WeatherEvaluationOnPaymentListener;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

class WeatherEvaluationOnPaymentListenerTest {

    private static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    @Test
    void onPaymentSuccess_evaluatesConfirmedSlotWithin25hAndSkipsBeyond() {
        JpaSubOrderRepository subOrderRepository = mock(JpaSubOrderRepository.class);
        JpaServiceSlotRepository slotRepository = mock(JpaServiceSlotRepository.class);
        SlotWeatherMonitoringJob job = mock(SlotWeatherMonitoringJob.class);

        LocalDateTime now = LocalDateTime.of(2026, 12, 29, 16, 0);
        Clock fixedClock = Clock.fixed(now.atZone(VN_ZONE).toInstant(), VN_ZONE);

        WeatherEvaluationOnPaymentListener listener =
                new WeatherEvaluationOnPaymentListener(subOrderRepository, slotRepository, job);
        ReflectionTestUtils.setField(listener, "clock", fixedClock);

        UUID orderId = UUID.randomUUID();
        UUID slotWithinHorizonId = UUID.randomUUID();
        UUID slotTooFarId = UUID.randomUUID();

        SubOrderJpaEntity subNear = new SubOrderJpaEntity();
        subNear.setSlotId(slotWithinHorizonId);
        subNear.setStatus(SubOrderStatus.CONFIRMED);

        SubOrderJpaEntity subFar = new SubOrderJpaEntity();
        subFar.setSlotId(slotTooFarId);
        subFar.setStatus(SubOrderStatus.CONFIRMED);

        ServiceSlotJpaEntity nearSlot = new ServiceSlotJpaEntity();
        nearSlot.setId(slotWithinHorizonId);
        nearSlot.setDate(now.plusHours(16).toLocalDate());
        nearSlot.setStartTime(now.plusHours(16).toLocalTime());
        nearSlot.setBookedCount(2);

        ServiceSlotJpaEntity farSlot = new ServiceSlotJpaEntity();
        farSlot.setId(slotTooFarId);
        farSlot.setDate(now.plusHours(48).toLocalDate());
        farSlot.setStartTime(now.plusHours(48).toLocalTime());
        farSlot.setBookedCount(1);

        when(subOrderRepository.findByMasterOrderId(orderId)).thenReturn(List.of(subNear, subFar));
        when(slotRepository.findById(slotWithinHorizonId)).thenReturn(Optional.of(nearSlot));
        when(slotRepository.findById(slotTooFarId)).thenReturn(Optional.of(farSlot));
        when(job.isSlotWithinMonitoringHorizon(nearSlot, now)).thenReturn(true);
        when(job.isSlotWithinMonitoringHorizon(farSlot, now)).thenReturn(false);
        when(job.evaluateAndAlertSlot(nearSlot)).thenReturn(true);

        listener.onPaymentSuccess(new PaymentSuccessEvent(orderId, UUID.randomUUID(), UUID.randomUUID()));

        verify(job).evaluateAndAlertSlot(nearSlot);
        verify(job).checkAutoEscalationFallback(nearSlot, now);
        verify(job, never()).evaluateAndAlertSlot(farSlot);
    }
}
