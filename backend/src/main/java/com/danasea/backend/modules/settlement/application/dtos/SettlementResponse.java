package com.danasea.backend.modules.settlement.application.dtos;

import com.danasea.backend.modules.settlement.domain.models.SettlementStatus;
import com.danasea.backend.shared.util.DisplayCodeFormatter;
import lombok.Builder;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.UUID;

@Builder
public record SettlementResponse(
    UUID id,
    UUID vendorId,
    LocalDate periodStart,
    LocalDate periodEnd,
    BigDecimal grossAmount,
    BigDecimal commissionAmount,
    BigDecimal netPayableAmount,
    BigDecimal vendorFaultCompensationDeductedAmount,
    BigDecimal safetyRebateRate,
    BigDecimal safetyRebateAmount,
    Boolean safetyRebateQualified,
    String safetyRebateNote,
    SettlementStatus status,
    OffsetDateTime generatedAt,
    OffsetDateTime createdAt,
    OffsetDateTime updatedAt,
    String settlementCode
) {
    public SettlementResponse {
        if ((settlementCode == null || settlementCode.isBlank()) && id != null) {
            settlementCode = DisplayCodeFormatter.format(id, DisplayCodeFormatter.PREFIX_SETTLEMENT);
        }
    }
}
