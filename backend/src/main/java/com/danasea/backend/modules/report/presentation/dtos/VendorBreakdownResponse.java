package com.danasea.backend.modules.report.presentation.dtos;

import com.danasea.backend.modules.report.domain.models.TimeRange;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

public record VendorBreakdownResponse(
        Summary summary,
        List<ServiceBreakdownItem> serviceBreakdown,
        List<ShiftBucketItem> shiftBuckets,
        List<HourlySlotItem> hourlySlots,
        TimeRange timeRange) {

    public record Summary(
            BigDecimal totalGmv,
            BigDecimal collectedCash,
            BigDecimal platformCommission,
            BigDecimal refunds,
            BigDecimal netPayout,
            int totalBookedSeats,
            int totalCapacity,
            double overallOccupancyRate,
            long checkedInCount,
            long noShowCount,
            long paidOrderCount,
            long cancelledOrderCount,
            double noShowRate,
            long earlyDispatchedCount) {

        public Summary(
                BigDecimal totalGmv,
                BigDecimal collectedCash,
                BigDecimal platformCommission,
                BigDecimal refunds,
                BigDecimal netPayout,
                int totalBookedSeats,
                int totalCapacity,
                double overallOccupancyRate,
                long checkedInCount,
                long noShowCount,
                long paidOrderCount,
                long cancelledOrderCount) {
            this(
                    totalGmv,
                    collectedCash,
                    platformCommission,
                    refunds,
                    netPayout,
                    totalBookedSeats,
                    totalCapacity,
                    overallOccupancyRate,
                    checkedInCount,
                    noShowCount,
                    paidOrderCount,
                    cancelledOrderCount,
                    computeNoShowRate(checkedInCount, noShowCount),
                    0L);
        }

        private static double computeNoShowRate(long checkedInCount, long noShowCount) {
            long denom = checkedInCount + noShowCount;
            if (denom <= 0L || noShowCount <= 0L) {
                return 0.0;
            }
            return Math.min(100.0, Math.round((noShowCount * 1000.0) / denom) / 10.0);
        }
    }

    public record ServiceBreakdownItem(
            UUID serviceId,
            String serviceName,
            String status,
            BigDecimal revenue,
            BigDecimal netPayout,
            long paidOrderCount,
            long cancelledCount,
            double cancellationRate,
            int bookedSeats,
            int totalCapacity,
            double occupancyRate,
            int viewCount,
            BigDecimal avgRating,
            int ratingCount,
            double conversionRate,
            long noShowCount) {}

    public record ShiftBucketItem(
            String id,
            String shortLabel,
            String rangeLabel,
            long orders,
            BigDecimal revenue,
            double sharePercent) {}

    public record HourlySlotItem(
            String slotTime,
            String label,
            int bookedSeats,
            int capacity,
            double occupancyRate,
            long orders,
            BigDecimal revenue) {}
}
