package com.danasea.backend.modules.order.presentation.dtos;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import com.danasea.backend.modules.order.domain.models.MasterOrderStatus;
import com.danasea.backend.modules.order.domain.models.PaymentOrderStatus;
import com.danasea.backend.shared.util.DisplayCodeFormatter;

public record AdminOrderSummaryResponse(
        UUID id,
        UUID bookingId,
        UUID customerId,
        MasterOrderStatus status,
        PaymentOrderStatus paymentStatus,
        BigDecimal totalAmount,
        BigDecimal discountAmount,
        int totalItems,
        List<UUID> vendorIds,
        OffsetDateTime paymentDeadline,
        OffsetDateTime createdAt,
        OffsetDateTime updatedAt,
        String orderCode
) {
    public AdminOrderSummaryResponse {
        if ((orderCode == null || orderCode.isBlank()) && id != null) {
            orderCode = DisplayCodeFormatter.format(id, DisplayCodeFormatter.PREFIX_ORDER);
        }
    }

    public AdminOrderSummaryResponse(
            UUID id,
            UUID bookingId,
            UUID customerId,
            MasterOrderStatus status,
            PaymentOrderStatus paymentStatus,
            BigDecimal totalAmount,
            BigDecimal discountAmount,
            int totalItems,
            List<UUID> vendorIds,
            OffsetDateTime paymentDeadline,
            OffsetDateTime createdAt,
            OffsetDateTime updatedAt
    ) {
        this(id, bookingId, customerId, status, paymentStatus, totalAmount, discountAmount, totalItems,
                vendorIds, paymentDeadline, createdAt, updatedAt, null);
    }
}
