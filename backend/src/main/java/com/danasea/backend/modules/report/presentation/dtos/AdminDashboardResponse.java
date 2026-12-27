package com.danasea.backend.modules.report.presentation.dtos;

import com.danasea.backend.modules.report.domain.models.DashboardMetrics;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public class AdminDashboardResponse {

    private String status = "ADMIN_ACCESS_GRANTED";
    private BigDecimal totalRevenue;
    private BigDecimal netPayout;
    private long newOrders;
    private long completedOrders;
    private double completionRate;
    private double cancellationRate;
    private List<ReportAlertDto> alerts = new ArrayList<>();
    private Map<String, Long> vendorBadgeDistribution = new LinkedHashMap<>();
    private BigDecimal collectedCash = BigDecimal.ZERO;
    private BigDecimal totalRefunds = BigDecimal.ZERO;
    private long inProgressOrders;
    private long activeVendors;
    private long activeServices;
    private long pendingRefunds;
    private Map<String, Long> paymentProviderCounts = new LinkedHashMap<>();
    private Map<String, BigDecimal> paymentProviderAmounts = new LinkedHashMap<>();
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

    public AdminDashboardResponse() {
        this.status = "ADMIN_ACCESS_GRANTED";
    }

    public AdminDashboardResponse(
            BigDecimal totalRevenue,
            BigDecimal netPayout,
            long newOrders,
            long completedOrders,
            double completionRate,
            double cancellationRate,
            List<ReportAlertDto> alerts) {
        this(
                totalRevenue,
                netPayout,
                newOrders,
                completedOrders,
                completionRate,
                cancellationRate,
                alerts,
                new LinkedHashMap<>());
    }

    public AdminDashboardResponse(
            BigDecimal totalRevenue,
            BigDecimal netPayout,
            long newOrders,
            long completedOrders,
            double completionRate,
            double cancellationRate,
            List<ReportAlertDto> alerts,
            Map<String, Long> vendorBadgeDistribution) {
        this.status = "ADMIN_ACCESS_GRANTED";
        this.totalRevenue = totalRevenue != null ? totalRevenue : BigDecimal.ZERO;
        this.netPayout = netPayout != null ? netPayout : BigDecimal.ZERO;
        this.newOrders = newOrders;
        this.completedOrders = completedOrders;
        this.completionRate = completionRate;
        this.cancellationRate = cancellationRate;
        this.alerts = alerts != null ? alerts : new ArrayList<>();
        this.vendorBadgeDistribution =
                vendorBadgeDistribution != null
                        ? new LinkedHashMap<>(vendorBadgeDistribution)
                        : new LinkedHashMap<>();
    }

    public static AdminDashboardResponse from(DashboardMetrics metrics) {
        if (metrics == null) {
            return new AdminDashboardResponse(
                    BigDecimal.ZERO, BigDecimal.ZERO, 0L, 0L, 0.0, 0.0, List.of(), Map.of());
        }
        List<ReportAlertDto> alertDtos =
                metrics.getAlerts() != null
                        ? metrics.getAlerts().stream().map(ReportAlertDto::from).toList()
                        : List.of();
        return new AdminDashboardResponse(
                metrics.getTotalRevenue(),
                metrics.getNetRevenue(),
                metrics.getNewOrders(),
                metrics.getCompletedOrders(),
                metrics.getCompletionRate(),
                metrics.getCancellationRate(),
                alertDtos,
                metrics.getVendorBadgeDistribution())
                .withExtendedTotals(
                        metrics.getCollectedCash(),
                        metrics.getTotalRefunds(),
                        metrics.getInProgressOrders(),
                        metrics.getActiveVendors(),
                        metrics.getActiveServices(),
                        metrics.getPendingRefunds())
                .withDomainTelemetry(
                        metrics.getPaymentProviderCounts(),
                        metrics.getPaymentProviderAmounts(),
                        metrics.getTotalPaymentAttempts(),
                        metrics.getFailedPaymentCount(),
                        metrics.getPaymentFailureRate(),
                        metrics.getExpiredHoldCount(),
                        metrics.getPendingRiskCasesCount())
                .withPlatformRevenueBreakdown(
                        metrics.getGrossPlatformCommission(),
                        metrics.getFlashSaleSubsidy(),
                        metrics.getPlatformVoucherSubsidy(),
                        metrics.getCompensationVoucherAmount(),
                        metrics.getPlatformSubsidy(),
                        metrics.getNetPlatformRevenue());
    }

    private AdminDashboardResponse withExtendedTotals(
            BigDecimal collectedCash,
            BigDecimal totalRefunds,
            long inProgressOrders,
            long activeVendors,
            long activeServices,
            long pendingRefunds) {
        this.collectedCash = collectedCash != null ? collectedCash : BigDecimal.ZERO;
        this.totalRefunds = totalRefunds != null ? totalRefunds : BigDecimal.ZERO;
        this.inProgressOrders = Math.max(0L, inProgressOrders);
        this.activeVendors = Math.max(0L, activeVendors);
        this.activeServices = Math.max(0L, activeServices);
        this.pendingRefunds = Math.max(0L, pendingRefunds);
        return this;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public BigDecimal getTotalRevenue() {
        return totalRevenue;
    }

    public void setTotalRevenue(BigDecimal totalRevenue) {
        this.totalRevenue = totalRevenue;
    }

    public BigDecimal getNetPayout() {
        return netPayout;
    }

    public void setNetPayout(BigDecimal netPayout) {
        this.netPayout = netPayout;
    }

    public long getNewOrders() {
        return newOrders;
    }

    public void setNewOrders(long newOrders) {
        this.newOrders = newOrders;
    }

    public long getCompletedOrders() {
        return completedOrders;
    }

    public void setCompletedOrders(long completedOrders) {
        this.completedOrders = completedOrders;
    }

    public double getCompletionRate() {
        return completionRate;
    }

    public void setCompletionRate(double completionRate) {
        this.completionRate = completionRate;
    }

    public double getCancellationRate() {
        return cancellationRate;
    }

    public void setCancellationRate(double cancellationRate) {
        this.cancellationRate = cancellationRate;
    }

    public List<ReportAlertDto> getAlerts() {
        return alerts;
    }

    public void setAlerts(List<ReportAlertDto> alerts) {
        this.alerts = alerts;
    }

    public Map<String, Long> getVendorBadgeDistribution() {
        return vendorBadgeDistribution;
    }

    public void setVendorBadgeDistribution(Map<String, Long> vendorBadgeDistribution) {
        this.vendorBadgeDistribution =
                vendorBadgeDistribution != null
                        ? new LinkedHashMap<>(vendorBadgeDistribution)
                        : new LinkedHashMap<>();
    }

    public BigDecimal getCollectedCash() {
        return collectedCash;
    }

    public void setCollectedCash(BigDecimal collectedCash) {
        this.collectedCash = collectedCash != null ? collectedCash : BigDecimal.ZERO;
    }

    public BigDecimal getTotalRefunds() {
        return totalRefunds;
    }

    public void setTotalRefunds(BigDecimal totalRefunds) {
        this.totalRefunds = totalRefunds != null ? totalRefunds : BigDecimal.ZERO;
    }

    public long getInProgressOrders() {
        return inProgressOrders;
    }

    public void setInProgressOrders(long inProgressOrders) {
        this.inProgressOrders = Math.max(0L, inProgressOrders);
    }

    public long getActiveVendors() {
        return activeVendors;
    }

    public void setActiveVendors(long activeVendors) {
        this.activeVendors = Math.max(0L, activeVendors);
    }

    public long getActiveServices() {
        return activeServices;
    }

    public void setActiveServices(long activeServices) {
        this.activeServices = Math.max(0L, activeServices);
    }

    public long getPendingRefunds() {
        return pendingRefunds;
    }

    public void setPendingRefunds(long pendingRefunds) {
        this.pendingRefunds = Math.max(0L, pendingRefunds);
    }

    private AdminDashboardResponse withDomainTelemetry(
            Map<String, Long> paymentProviderCounts,
            Map<String, BigDecimal> paymentProviderAmounts,
            long totalPaymentAttempts,
            long failedPaymentCount,
            double paymentFailureRate,
            long expiredHoldCount,
            long pendingRiskCasesCount) {
        this.paymentProviderCounts =
                paymentProviderCounts != null
                        ? new LinkedHashMap<>(paymentProviderCounts)
                        : new LinkedHashMap<>();
        this.paymentProviderAmounts =
                paymentProviderAmounts != null
                        ? new LinkedHashMap<>(paymentProviderAmounts)
                        : new LinkedHashMap<>();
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

    public void setPaymentProviderCounts(Map<String, Long> paymentProviderCounts) {
        this.paymentProviderCounts =
                paymentProviderCounts != null
                        ? new LinkedHashMap<>(paymentProviderCounts)
                        : new LinkedHashMap<>();
    }

    public Map<String, BigDecimal> getPaymentProviderAmounts() {
        return paymentProviderAmounts;
    }

    public void setPaymentProviderAmounts(Map<String, BigDecimal> paymentProviderAmounts) {
        this.paymentProviderAmounts =
                paymentProviderAmounts != null
                        ? new LinkedHashMap<>(paymentProviderAmounts)
                        : new LinkedHashMap<>();
    }

    public long getTotalPaymentAttempts() {
        return totalPaymentAttempts;
    }

    public void setTotalPaymentAttempts(long totalPaymentAttempts) {
        this.totalPaymentAttempts = Math.max(0L, totalPaymentAttempts);
    }

    public long getFailedPaymentCount() {
        return failedPaymentCount;
    }

    public void setFailedPaymentCount(long failedPaymentCount) {
        this.failedPaymentCount = Math.max(0L, failedPaymentCount);
    }

    public double getPaymentFailureRate() {
        return paymentFailureRate;
    }

    public void setPaymentFailureRate(double paymentFailureRate) {
        this.paymentFailureRate = Math.max(0.0, Math.min(100.0, paymentFailureRate));
    }

    public long getExpiredHoldCount() {
        return expiredHoldCount;
    }

    public void setExpiredHoldCount(long expiredHoldCount) {
        this.expiredHoldCount = Math.max(0L, expiredHoldCount);
    }

    public long getPendingRiskCasesCount() {
        return pendingRiskCasesCount;
    }

    public void setPendingRiskCasesCount(long pendingRiskCasesCount) {
        this.pendingRiskCasesCount = Math.max(0L, pendingRiskCasesCount);
    }

    private AdminDashboardResponse withPlatformRevenueBreakdown(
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

    public void setGrossPlatformCommission(BigDecimal grossPlatformCommission) {
        this.grossPlatformCommission =
                grossPlatformCommission != null ? grossPlatformCommission : BigDecimal.ZERO;
    }

    public BigDecimal getFlashSaleSubsidy() {
        return flashSaleSubsidy;
    }

    public void setFlashSaleSubsidy(BigDecimal flashSaleSubsidy) {
        this.flashSaleSubsidy = flashSaleSubsidy != null ? flashSaleSubsidy : BigDecimal.ZERO;
    }

    public BigDecimal getPlatformVoucherSubsidy() {
        return platformVoucherSubsidy;
    }

    public void setPlatformVoucherSubsidy(BigDecimal platformVoucherSubsidy) {
        this.platformVoucherSubsidy =
                platformVoucherSubsidy != null ? platformVoucherSubsidy : BigDecimal.ZERO;
    }

    public BigDecimal getCompensationVoucherAmount() {
        return compensationVoucherAmount;
    }

    public void setCompensationVoucherAmount(BigDecimal compensationVoucherAmount) {
        this.compensationVoucherAmount =
                compensationVoucherAmount != null ? compensationVoucherAmount : BigDecimal.ZERO;
    }

    public BigDecimal getPlatformSubsidy() {
        return platformSubsidy;
    }

    public void setPlatformSubsidy(BigDecimal platformSubsidy) {
        this.platformSubsidy = platformSubsidy != null ? platformSubsidy : BigDecimal.ZERO;
    }

    public BigDecimal getNetPlatformRevenue() {
        return netPlatformRevenue;
    }

    public void setNetPlatformRevenue(BigDecimal netPlatformRevenue) {
        this.netPlatformRevenue =
                netPlatformRevenue != null ? netPlatformRevenue : BigDecimal.ZERO;
    }
}
