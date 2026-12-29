package com.danasea.backend.modules.order.application.services;

import com.danasea.backend.modules.booking.infrastructure.persistence.entities.BookingItemJpaEntity;
import com.danasea.backend.modules.booking.infrastructure.persistence.entities.BookingJpaEntity;
import com.danasea.backend.modules.booking.infrastructure.persistence.repositories.JpaBookingRepository;
import com.danasea.backend.modules.order.domain.exceptions.InvalidOrderStateException;
import com.danasea.backend.modules.order.domain.models.RefundReason;
import com.danasea.backend.modules.service.domain.models.SlotStatus;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceSlotRepository;
import com.danasea.backend.shared.presentation.ApiConflictException;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

@Component
@RequiredArgsConstructor
public class DepartureCheckoutGuard {
    private final JpaBookingRepository bookings;
    private final JpaServiceSlotRepository slots;

    public BookingJpaEntity lockBooking(UUID bookingId) {
        return bookings.findByIdWithItemsForUpdate(bookingId)
                .orElseThrow(() -> new InvalidOrderStateException("Booking is missing from the checkout."));
    }

    public Map<UUID, RefundReason> affectedItems(BookingJpaEntity booking) {
        var cancelled = new HashMap<UUID, RefundReason>();
        booking.getItems().stream().map(BookingItemJpaEntity::getSlotId).distinct().sorted()
                .forEach(slotId -> {
                    var slot = slots.findByIdForUpdate(slotId)
                            .orElseThrow(() -> new InvalidOrderStateException("A departure is missing from the checkout."));
                    if (slot.getStatus() == SlotStatus.CANCELLED) {
                        cancelled.put(slotId, slot.isWeatherCancelled() ? RefundReason.WEATHER : RefundReason.VENDOR_FAULT);
                    }
                });
        var affected = new HashMap<UUID, RefundReason>();
        for (var item : booking.getItems()) {
            RefundReason reason = cancelled.get(item.getSlotId());
            if (reason != null) {
                affected.put(item.getId(), reason);
            } else if (!item.getAllocations().isEmpty() && slots.hasBlockedEquipmentForBookingItem(item.getId())) {
                affected.put(item.getId(), RefundReason.VENDOR_FAULT);
            }
        }
        return affected;
    }

    public void requireBookable(BookingJpaEntity booking) {
        Map<UUID, RefundReason> affected = affectedItems(booking);
        if (affected.containsValue(RefundReason.WEATHER)) {
            throw new ApiConflictException("DEPARTURE_CANCELLED_FOR_WEATHER",
                    "A departure was cancelled due to unsafe weather. Choose another departure to continue.");
        }
        if (!affected.isEmpty()) {
            throw new InvalidOrderStateException("A departure or assigned equipment is unavailable. Start a new checkout.");
        }
    }
}
