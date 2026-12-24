package com.danasea.backend.modules.order.application.dtos;

import java.util.UUID;

public record CreateOrderCommand(
        UUID customerId,
        UUID bookingId,
        String idempotencyKey,
        String discountCode,
        String contactName,
        String contactPhone,
        String contactEmail,
        String customerNotes
) {
    public CreateOrderCommand(UUID customerId, UUID bookingId, String idempotencyKey, String discountCode) {
        this(customerId, bookingId, idempotencyKey, discountCode, null, null, null, null);
    }

    public CreateOrderCommand(UUID customerId, UUID bookingId, String idempotencyKey) {
        this(customerId, bookingId, idempotencyKey, null);
    }
}
