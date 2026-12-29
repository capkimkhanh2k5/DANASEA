package com.danasea.backend.modules.weather;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

import com.danasea.backend.modules.order.domain.events.PaymentSuccessEvent;
import com.danasea.backend.modules.order.domain.models.SubOrderStatus;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.SubOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaSubOrderRepository;
import com.danasea.backend.modules.weather.infrastructure.jobs.SlotWeatherMonitoringJob;
import com.danasea.backend.modules.weather.infrastructure.listeners.WeatherEvaluationOnPaymentListener;
import java.time.Clock;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

class WeatherEvaluationOnPaymentListenerTest {

    @Test
    void dispatchesEachPaidDepartureOnlyOnce() {
        var orders = mock(JpaSubOrderRepository.class);
        var job = mock(SlotWeatherMonitoringJob.class);
        var zone = ZoneId.of("Asia/Ho_Chi_Minh");
        var now = LocalDateTime.of(2026, 12, 29, 16, 0);
        var listener = new WeatherEvaluationOnPaymentListener(orders, job);
        ReflectionTestUtils.setField(listener, "clock", Clock.fixed(now.atZone(zone).toInstant(), zone));

        UUID orderId = UUID.randomUUID();
        UUID confirmedSlot = UUID.randomUUID();
        when(orders.findByMasterOrderId(orderId)).thenReturn(List.of(
                subOrder(confirmedSlot, SubOrderStatus.CONFIRMED),
                subOrder(confirmedSlot, SubOrderStatus.CONFIRMED),
                subOrder(null, SubOrderStatus.CONFIRMED),
                subOrder(UUID.randomUUID(), SubOrderStatus.PENDING)));

        listener.onPaymentSuccess(new PaymentSuccessEvent(orderId, UUID.randomUUID(), UUID.randomUUID()));

        verify(job, times(1)).monitorSlot(confirmedSlot, now);
        verifyNoMoreInteractions(job);
    }

    private SubOrderJpaEntity subOrder(UUID slot, SubOrderStatus status) {
        var subOrder = new SubOrderJpaEntity();
        subOrder.setSlotId(slot);
        subOrder.setStatus(status);
        return subOrder;
    }
}
