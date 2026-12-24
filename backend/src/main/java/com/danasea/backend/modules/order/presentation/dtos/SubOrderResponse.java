package com.danasea.backend.modules.order.presentation.dtos;

import com.danasea.backend.modules.order.domain.models.SubOrderStatus;
import com.danasea.backend.shared.util.DisplayCodeFormatter;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.UUID;

public record SubOrderResponse(
        UUID id,
        UUID vendorId,
        UUID serviceId,
        UUID slotId,
        Integer quantity,
        BigDecimal unitPrice,
        BigDecimal subtotalAmount,
        SubOrderStatus status,
        BigDecimal discountAmount,
        BigDecimal finalAmount,
        Boolean waiverRequired,
        Integer waiverVersion,
        String waiverContent,
        String waiverLanguage,
        Boolean waiverFallbackUsed,
        Boolean waiverAccepted,
        OffsetDateTime waiverAcceptedAt,
        UUID waiverAcceptedBy,
        String waiverAcceptedLanguage,
        String cancellationPolicyVersion,
        String subOrderCode,
        Departure departure
) {
    public record Departure(UUID slotId, java.time.LocalDate date, java.time.LocalTime startTime, java.time.LocalTime endTime) {}

    public SubOrderResponse(
        UUID id,
        UUID vendorId,
        UUID serviceId,
        UUID slotId,
        Integer quantity,
        BigDecimal unitPrice,
        BigDecimal subtotalAmount,
        SubOrderStatus status,
        BigDecimal discountAmount,
        BigDecimal finalAmount,
        Boolean waiverRequired,
        Integer waiverVersion,
        String waiverContent,
        String waiverLanguage,
        Boolean waiverFallbackUsed,
        Boolean waiverAccepted,
        OffsetDateTime waiverAcceptedAt,
        UUID waiverAcceptedBy,
        String waiverAcceptedLanguage,
        String cancellationPolicyVersion,
        String subOrderCode
    ) {
        this(id, vendorId, serviceId, slotId, quantity, unitPrice, subtotalAmount, status, discountAmount, finalAmount,
                waiverRequired, waiverVersion, waiverContent, waiverLanguage, waiverFallbackUsed, waiverAccepted,
                waiverAcceptedAt, waiverAcceptedBy, waiverAcceptedLanguage, cancellationPolicyVersion, subOrderCode, null);
    }

    public SubOrderResponse {
        if ((subOrderCode == null || subOrderCode.isBlank()) && id != null) {
            subOrderCode = DisplayCodeFormatter.format(id, DisplayCodeFormatter.PREFIX_SUB_ORDER);
        }
    }

    public SubOrderResponse(
            UUID id,
            UUID vendorId,
            UUID serviceId,
            UUID slotId,
            Integer quantity,
            BigDecimal unitPrice,
            BigDecimal subtotalAmount,
            SubOrderStatus status,
            BigDecimal discountAmount,
            BigDecimal finalAmount,
            Boolean waiverRequired,
            Integer waiverVersion,
            String waiverContent,
            String waiverLanguage,
            Boolean waiverFallbackUsed,
            Boolean waiverAccepted,
            OffsetDateTime waiverAcceptedAt,
            UUID waiverAcceptedBy,
            String waiverAcceptedLanguage,
            String cancellationPolicyVersion
    ) {
        this(id, vendorId, serviceId, slotId, quantity, unitPrice, subtotalAmount, status, discountAmount, finalAmount,
                waiverRequired, waiverVersion, waiverContent, waiverLanguage, waiverFallbackUsed, waiverAccepted,
                waiverAcceptedAt, waiverAcceptedBy, waiverAcceptedLanguage, cancellationPolicyVersion, null);
    }

    public SubOrderResponse(
            UUID id,
            UUID vendorId,
            UUID serviceId,
            UUID slotId,
            Integer quantity,
            BigDecimal unitPrice,
            BigDecimal subtotalAmount,
            SubOrderStatus status,
            BigDecimal discountAmount,
            BigDecimal finalAmount
    ) {
        this(id, vendorId, serviceId, slotId, quantity, unitPrice, subtotalAmount, status,
                discountAmount, finalAmount, false, 1, null, null, false, false, null, null, null, "STANDARD_24H_V2", null);
    }

    public SubOrderResponse(
            UUID id,
            UUID vendorId,
            UUID serviceId,
            UUID slotId,
            Integer quantity,
            BigDecimal unitPrice,
            BigDecimal subtotalAmount,
            SubOrderStatus status
    ) {
        this(id, vendorId, serviceId, slotId, quantity, unitPrice, subtotalAmount, status, BigDecimal.ZERO, subtotalAmount);
    }
}
