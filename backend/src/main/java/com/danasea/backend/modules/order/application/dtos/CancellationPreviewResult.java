package com.danasea.backend.modules.order.application.dtos;

import com.danasea.backend.shared.util.DisplayCodeFormatter;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;

public record CancellationPreviewResult(
        UUID orderId,
        BigDecimal originalAmount,
        BigDecimal refundPercentage,
        BigDecimal refundAmount,
        String policyApplied,
        List<SubOrderCancellationPreviewResult> items
) {
    public record SubOrderCancellationPreviewResult(
            UUID subOrderId,
            UUID serviceId,
            UUID slotId,
            LocalDateTime departureTime,
            BigDecimal originalAmount,
            BigDecimal refundPercentage,
            BigDecimal refundAmount,
            String policyApplied,
            String subOrderCode
    ) {
        public SubOrderCancellationPreviewResult(
                UUID subOrderId,
                UUID serviceId,
                UUID slotId,
                LocalDateTime departureTime,
                BigDecimal originalAmount,
                BigDecimal refundPercentage,
                BigDecimal refundAmount,
                String policyApplied
        ) {
            this(subOrderId, serviceId, slotId, departureTime, originalAmount, refundPercentage, refundAmount,
                    policyApplied, subOrderId == null ? null : DisplayCodeFormatter.format(subOrderId, "SUB"));
        }
    }
}
