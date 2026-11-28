package com.danasea.backend.modules.settlement.application.dtos;

import com.danasea.backend.modules.operation.domain.models.PayoutRequestStatus;
import com.danasea.backend.modules.vendor.domain.models.BadgeTier;
import com.danasea.backend.shared.util.DisplayCodeFormatter;
import lombok.Builder;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.UUID;

@Builder
public record PayoutRequestResponse(
    UUID id,
    UUID vendorId,
    UUID settlementId,
    BigDecimal amount,
    PayoutRequestStatus status,
    UUID processedBy,
    OffsetDateTime processedAt,
    String rejectionReason,
    String bankReference,
    String adminNote,
    String note,
    String vendorNote,
    OffsetDateTime createdAt,
    OffsetDateTime updatedAt,
    BadgeTier vendorBadgeTier,
    String payoutCode
) {
    public PayoutRequestResponse {
        if ((payoutCode == null || payoutCode.isBlank()) && id != null) {
            payoutCode = DisplayCodeFormatter.format(id, DisplayCodeFormatter.PREFIX_PAYOUT);
        }
    }

    public PayoutRequestResponse(
            UUID id,
            UUID vendorId,
            UUID settlementId,
            BigDecimal amount,
            PayoutRequestStatus status,
            UUID processedBy,
            OffsetDateTime processedAt,
            String rejectionReason,
            String bankReference,
            String adminNote,
            String note,
            String vendorNote,
            OffsetDateTime createdAt,
            OffsetDateTime updatedAt,
            BadgeTier vendorBadgeTier) {
        this(id, vendorId, settlementId, amount, status, processedBy, processedAt, rejectionReason, bankReference,
                adminNote, note, vendorNote, createdAt, updatedAt, vendorBadgeTier, null);
    }
    public PayoutRequestResponse(
            UUID id,
            UUID vendorId,
            UUID settlementId,
            BigDecimal amount,
            PayoutRequestStatus status,
            UUID processedBy,
            OffsetDateTime processedAt,
            String rejectionReason,
            String bankReference,
            String adminNote,
            String note,
            String vendorNote,
            OffsetDateTime createdAt,
            OffsetDateTime updatedAt) {
        this(
                id,
                vendorId,
                settlementId,
                amount,
                status,
                processedBy,
                processedAt,
                rejectionReason,
                bankReference,
                adminNote,
                note,
                vendorNote,
                createdAt,
                updatedAt,
                null);
    }
}
