package com.danasea.backend.modules.order.presentation.dtos;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import com.danasea.backend.modules.order.domain.models.MasterOrderStatus;
import com.danasea.backend.shared.util.DisplayCodeFormatter;

public record OrderResponse(
        UUID id,
        UUID bookingId,
        UUID customerId,
        MasterOrderStatus status,
        BigDecimal totalAmount,
        BigDecimal discountAmount,
        List<SubOrderResponse> items,
        OffsetDateTime createdAt,
        OffsetDateTime updatedAt,
        OffsetDateTime paymentDeadline,
        String orderCode,
        String contactName,
        String contactPhone,
        String contactEmail,
        String customerNotes,
        BigDecimal flashSaleDiscountAmount,
        BigDecimal voucherDiscountAmount
) {
    public OrderResponse {
        if ((orderCode == null || orderCode.isBlank()) && id != null) {
            orderCode = DisplayCodeFormatter.format(id, DisplayCodeFormatter.PREFIX_ORDER);
        }
    }

    public OrderResponse(
            UUID id,
            UUID bookingId,
            UUID customerId,
            MasterOrderStatus status,
            BigDecimal totalAmount,
            BigDecimal discountAmount,
            List<SubOrderResponse> items,
            OffsetDateTime createdAt,
            OffsetDateTime updatedAt,
            OffsetDateTime paymentDeadline
    ) {
        this(id, bookingId, customerId, status, totalAmount, discountAmount, items, createdAt, updatedAt, paymentDeadline, null);
    }

    public OrderResponse(UUID id, UUID bookingId, UUID customerId, MasterOrderStatus status,
            BigDecimal totalAmount, BigDecimal discountAmount, List<SubOrderResponse> items,
            OffsetDateTime createdAt, OffsetDateTime updatedAt, OffsetDateTime paymentDeadline, String orderCode) {
        this(id, bookingId, customerId, status, totalAmount, discountAmount, items, createdAt, updatedAt,
                paymentDeadline, orderCode, null, null, null, null, null, null);
    }

    public OrderResponse(UUID id, UUID bookingId, UUID customerId, MasterOrderStatus status,
            BigDecimal totalAmount, BigDecimal discountAmount, List<SubOrderResponse> items,
            OffsetDateTime createdAt, OffsetDateTime updatedAt, OffsetDateTime paymentDeadline, String orderCode,
            String contactName, String contactPhone, String contactEmail, String customerNotes) {
        this(id, bookingId, customerId, status, totalAmount, discountAmount, items, createdAt, updatedAt,
                paymentDeadline, orderCode, contactName, contactPhone, contactEmail, customerNotes, null, null);
    }
}
