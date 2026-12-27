package com.danasea.backend.modules.report.domain.models;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/** Chỉ số hoạt động tổng quan (Real-time Dashboard Metrics) cho Admin hoặc Vendor. */
public final class DashboardMetrics {

    private final BigDecimal totalRevenue;
    private final BigDecimal netRevenue;
    private final long newOrders;
    private final long completedOrders;
    private final long cancelledOrders;
    private final double completionRate;
    private final double cancellationRate;
    private final List<VendorDiagnosisAlert> alerts;
    private final Map<String, Long> vendorBadgeDistribution;
    private final BigDecimal collectedCash;
    private final BigDecimal totalRefunds;
    private final long inProgressOrders;
    private final long activeVendors;
    private final long activeServices;
    private final long pendingRefunds;
    private Map<String, Long> paymentProviderCounts = java.util.Collections.emptyMap();
    private Map<String, BigDecimal> paymentProviderAmounts = java.util.Collections.emptyMap();
    private long totalPaymentAttempts;
    private long failedPaymentCount;
    private double paymentFailureRate;
    private long expiredHoldCount;
    private long pendingRiskCasesCount;
    private BigDecimal grossPlatformCommission = BigDecimal.ZERO;
    private BigDecimal flashSaleSubsidy = BigDecimal.ZERO;
    private BigDecimal platformVoucherSubsidy = BigDecimal.ZERO;
    private BigDecimal compensationVoucherAmount = BigDecimal.ZERO;
    private BigDecimal platformSubsidy = BigDecimal.ZERO;
    private BigDecimal netPlatformRevenue = BigDecimal.ZERO;

    public DashboardMetrics(
            BigDecimal totalRevenue,
            BigDecimal netRevenue,
            long newOrders,
            long completedOrders,
            long cancelledOrders,
            double completionRate,
            double cancellationRate,
            List<VendorDiagnosisAlert> alerts) {
        this(
                totalRevenue,
                netRevenue,
                newOrders,
                completedOrders,
                cancelledOrders,
                completionRate,
                cancellationRate,
                alerts,
                Collections.emptyMap());
    }

    public DashboardMetrics(
            BigDecimal totalRevenue,
            BigDecimal netRevenue,
            long newOrders,
            long completedOrders,
            long cancelledOrders,
            double completionRate,
            double cancellationRate,
            List<VendorDiagnosisAlert> alerts,
            Map<String, Long> vendorBadgeDistribution) {
        this(
                totalRevenue,
                netRevenue,
                newOrders,
                completedOrders,
                cancelledOrders,
                completionRate,
                cancellationRate,
                alerts,
                vendorBadgeDistribution,
                BigDecimal.ZERO,
                BigDecimal.ZERO,
                Math.max(0L, newOrders - completedOrders - cancelledOrders),
                0L,
                0L,
                0L);
    }

    public DashboardMetrics(
            BigDecimal totalRevenue,
            BigDecimal netRevenue,
            long newOrders,
            long completedOrders,
            long cancelledOrders,
            double completionRate,
            double cancellationRate,
            List<VendorDiagnosisAlert> alerts,
            Map<String, Long> vendorBadgeDistribution,
            BigDecimal collectedCash,
            BigDecimal totalRefunds,
            long inProgressOrders,
            long activeVendors,
            long activeServices,
            long pendingRefunds) {
        this.totalRevenue = totalRevenue != null ? totalRevenue : BigDecimal.ZERO;
        this.netRevenue = netRevenue != null ? netRevenue : BigDecimal.ZERO;
        this.newOrders = newOrders;
        this.completedOrders = completedOrders;
        this.cancelledOrders = cancelledOrders;
        this.completionRate = completionRate;
        this.cancellationRate = cancellationRate;
        this.alerts =
                alerts != null
                        ? Collections.unmodifiableList(new ArrayList<>(alerts))
                        : Collections.emptyList();
        this.vendorBadgeDistribution =
                vendorBadgeDistribution != null
                        ? Collections.unmodifiableMap(new LinkedHashMap<>(vendorBadgeDistribution))
                        : Collections.emptyMap();
        this.collectedCash = collectedCash != null ? collectedCash : BigDecimal.ZERO;
        this.totalRefunds = totalRefunds != null ? totalRefunds : BigDecimal.ZERO;
        this.inProgressOrders = Math.max(0L, inProgressOrders);
        this.activeVendors = Math.max(0L, activeVendors);
        this.activeServices = Math.max(0L, activeServices);
        this.pendingRefunds = Math.max(0L, pendingRefunds);
        this.grossPlatformCommission = this.netRevenue;
        this.netPlatformRevenue = this.netRevenue;
    }

    /** Tạo DashboardMetrics với tính toán tỷ lệ tự động và an toàn (tránh chia cho 0). */
    public static DashboardMetrics of(
            BigDecimal totalRevenue,
            BigDecimal netRevenue,
            long newOrders,
            long completedOrders,
            long cancelledOrders,
            List<VendorDiagnosisAlert> alerts) {
        return of(
                totalRevenue,
                netRevenue,
                newOrders,
                completedOrders,
                cancelledOrders,
                alerts,
                Collections.emptyMap());
    }

    public static DashboardMetrics of(
            BigDecimal totalRevenue,
            BigDecimal netRevenue,
            long newOrders,
            long completedOrders,
            long cancelledOrders,
            List<VendorDiagnosisAlert> alerts,
            Map<String, Long> vendorBadgeDistribution) {
        long totalOrders = newOrders;
        if (totalOrders <= 0) {
            totalOrders = completedOrders + cancelledOrders;
        }

        double completionRate = 0.0;
        double cancellationRate = 0.0;
        if (totalOrders > 0) {
            completionRate =
                    BigDecimal.valueOf((double) completedOrders / totalOrders * 100.0)
                            .setScale(2, RoundingMode.HALF_UP)
                            .doubleValue();
            cancellationRate =
                    BigDecimal.valueOf((double) cancelledOrders / totalOrders * 100.0)
                            .setScale(2, RoundingMode.HALF_UP)
                            .doubleValue();
        }

        return new DashboardMetrics(
                totalRevenue,
                netRevenue,
                newOrders,
                completedOrders,
                cancelledOrders,
                completionRate,
                cancellationRate,
                alerts,
                vendorBadgeDistribution);
    }

    public static DashboardMetrics empty() {
        return new DashboardMetrics(
                BigDecimal.ZERO, BigDecimal.ZERO, 0, 0, 0, 0.0, 0.0, Collections.emptyList());
    }

    public BigDecimal getTotalRevenue() {
        return totalRevenue;
    }

    public BigDecimal getNetRevenue() {
        return netRevenue;
    }

    public long getNewOrders() {
        return newOrders;
    }

    public long getCompletedOrders() {
        return completedOrders;
    }

    public long getCancelledOrders() {
        return cancelledOrders;
    }

    public double getCompletionRate() {
        return completionRate;
    }

    public double getCancellationRate() {
        return cancellationRate;
    }

    public List<VendorDiagnosisAlert> getAlerts() {
        return alerts;
    }

    public DashboardMetrics withPlatformTotals(
            BigDecimal collectedCash,
            BigDecimal totalRefunds,
            long inProgressOrders,
            long activeVendors,
            long activeServices,
            long pendingRefunds) {
        return new DashboardMetrics(
                totalRevenue,
                netRevenue,
                newOrders,
                completedOrders,
                cancelledOrders,
                completionRate,
                cancellationRate,
                alerts,
                vendorBadgeDistribution,
                collectedCash,
                totalRefunds,
                inProgressOrders,
                activeVendors,
                activeServices,
                pendingRefunds);
    }

    public DashboardMetrics withDomainTelemetry(
            Map<String, Long> paymentProviderCounts,
            Map<String, BigDecimal> paymentProviderAmounts,
            long totalPaymentAttempts,
            long failedPaymentCount,
            double paymentFailureRate,
            long expiredHoldCount,
            long pendingRiskCasesCount) {
        this.paymentProviderCounts =
                paymentProviderCounts == null
                        ? java.util.Collections.emptyMap()
                        : java.util.Collections.unmodifiableMap(new LinkedHashMap<>(paymentProviderCounts));
        this.paymentProviderAmounts =
                paymentProviderAmounts == null
                        ? java.util.Collections.emptyMap()
                        : java.util.Collections.unmodifiableMap(new LinkedHashMap<>(paymentProviderAmounts));
        this.totalPaymentAttempts = Math.max(0L, totalPaymentAttempts);
        this.failedPaymentCount = Math.max(0L, failedPaymentCount);
        this.paymentFailureRate = Math.max(0.0, Math.min(100.0, paymentFailureRate));
        this.expiredHoldCount = Math.max(0L, expiredHoldCount);
        this.pendingRiskCasesCount = Math.max(0L, pendingRiskCasesCount);
        return this;
    }

    public Map<String, Long> getPaymentProviderCounts() {
        return paymentProviderCounts;
    }

    public Map<String, BigDecimal> getPaymentProviderAmounts() {
        return paymentProviderAmounts;
    }

    public long getTotalPaymentAttempts() {
        return totalPaymentAttempts;
    }

    public long getFailedPaymentCount() {
        return failedPaymentCount;
    }

    public double getPaymentFailureRate() {
        return paymentFailureRate;
    }

    public long getExpiredHoldCount() {
        return expiredHoldCount;
    }

    public long getPendingRiskCasesCount() {
        return pendingRiskCasesCount;
    }

    public DashboardMetrics withPlatformRevenueBreakdown(
            BigDecimal grossPlatformCommission,
            BigDecimal flashSaleSubsidy,
            BigDecimal platformVoucherSubsidy,
            BigDecimal compensationVoucherAmount,
            BigDecimal platformSubsidy,
            BigDecimal netPlatformRevenue) {
        this.grossPlatformCommission =
                grossPlatformCommission != null ? grossPlatformCommission : BigDecimal.ZERO;
        this.flashSaleSubsidy = flashSaleSubsidy != null ? flashSaleSubsidy : BigDecimal.ZERO;
        this.platformVoucherSubsidy =
                platformVoucherSubsidy != null ? platformVoucherSubsidy : BigDecimal.ZERO;
        this.compensationVoucherAmount =
                compensationVoucherAmount != null ? compensationVoucherAmount : BigDecimal.ZERO;
        this.platformSubsidy = platformSubsidy != null ? platformSubsidy : BigDecimal.ZERO;
        this.netPlatformRevenue =
                netPlatformRevenue != null ? netPlatformRevenue : BigDecimal.ZERO;
        return this;
    }

    public BigDecimal getGrossPlatformCommission() {
        return grossPlatformCommission;
    }

    public BigDecimal getFlashSaleSubsidy() {
        return flashSaleSubsidy;
    }

    public BigDecimal getPlatformVoucherSubsidy() {
        return platformVoucherSubsidy;
    }

    public BigDecimal getCompensationVoucherAmount() {
        return compensationVoucherAmount;
    }

    public BigDecimal getPlatformSubsidy() {
        return platformSubsidy;
    }

    public BigDecimal getNetPlatformRevenue() {
        return netPlatformRevenue;
    }

    public Map<String, Long> getVendorBadgeDistribution() {
        return vendorBadgeDistribution;
    }

    public BigDecimal getCollectedCash() {
        return collectedCash;
    }

    public BigDecimal getTotalRefunds() {
        return totalRefunds;
    }

    public long getInProgressOrders() {
        return inProgressOrders;
    }

    public long getActiveVendors() {
        return activeVendors;
    }

    public long getActiveServices() {
        return activeServices;
    }

    public long getPendingRefunds() {
        return pendingRefunds;
    }

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (o == null || getClass() != o.getClass()) return false;
        DashboardMetrics that = (DashboardMetrics) o;
        return newOrders == that.newOrders
                && completedOrders == that.completedOrders
                && cancelledOrders == that.cancelledOrders
                && Double.compare(that.completionRate, completionRate) == 0
                && Double.compare(that.cancellationRate, cancellationRate) == 0
                && Objects.equals(totalRevenue, that.totalRevenue)
                && Objects.equals(netRevenue, that.netRevenue)
                && Objects.equals(alerts, that.alerts);
    }

    @Override
    public int hashCode() {
        return Objects.hash(
                totalRevenue,
                netRevenue,
                newOrders,
                completedOrders,
                cancelledOrders,
                completionRate,
                cancellationRate,
                alerts);
    }

    @Override
    public String toString() {
        return "DashboardMetrics{"
                + "totalRevenue="
                + totalRevenue
                + ", netRevenue="
                + netRevenue
                + ", newOrders="
                + newOrders
                + ", completedOrders="
                + completedOrders
                + ", cancelledOrders="
                + cancelledOrders
                + ", completionRate="
                + completionRate
                + ", cancellationRate="
                + cancellationRate
                + ", alertsCount="
                + alerts.size()
                + '}';
    }
}
