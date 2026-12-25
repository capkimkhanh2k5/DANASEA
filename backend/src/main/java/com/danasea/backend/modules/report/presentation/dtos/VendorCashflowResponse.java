package com.danasea.backend.modules.report.presentation.dtos;

import com.danasea.backend.modules.report.domain.models.TimeRange;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

public record VendorCashflowResponse(List<VendorCashflowItem> items, TimeRange timeRange) {

    public record VendorCashflowItem(
            UUID id,
            String subOrderCode,
            UUID serviceId,
            String serviceName,
            String bookingDate,
            String createdAt,
            int quantity,
            BigDecimal grossAmount,
            BigDecimal commissionRate,
            BigDecimal commissionAmount,
            BigDecimal netAmount,
            String cashStatus,
            String orderStatus) {}
}
