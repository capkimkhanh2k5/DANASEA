package com.danasea.backend.modules.report.application.ports;

import com.danasea.backend.modules.service.domain.models.ServiceStatus;

import java.math.BigDecimal;
import java.util.UUID;

/** Projection record chứa thông tin dịch vụ phục vụ thống kê hiệu suất Vendor. */
public record ServiceRecord(
        UUID id,
        UUID vendorId,
        String name,
        ServiceStatus status,
        int viewCount,
        BigDecimal avgRating,
        int ratingCount) {}
