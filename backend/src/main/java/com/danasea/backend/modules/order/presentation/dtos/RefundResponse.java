package com.danasea.backend.modules.order.presentation.dtos;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.UUID;

import com.danasea.backend.modules.order.domain.models.RefundReason;
import com.danasea.backend.modules.order.domain.models.RefundStatus;
import com.danasea.backend.shared.util.DisplayCodeFormatter;

public record RefundResponse(
        UUID id,
        UUID subOrderId,
        BigDecimal amount,
        BigDecimal percentage,
        RefundReason reason,
        RefundStatus status,
        OffsetDateTime createdAt,
        String refundCode
) {
    public RefundResponse {
        if ((refundCode == null || refundCode.isBlank()) && id != null) {
            refundCode = DisplayCodeFormatter.format(id, DisplayCodeFormatter.PREFIX_REFUND);
        }
    }

    public RefundResponse(
            UUID id,
            UUID subOrderId,
            BigDecimal amount,
            BigDecimal percentage,
            RefundReason reason,
            RefundStatus status,
            OffsetDateTime createdAt
    ) {
        this(id, subOrderId, amount, percentage, reason, status, createdAt, null);
    }
}
