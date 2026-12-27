package com.danasea.backend.modules.report.domain.models;

import java.math.BigDecimal;
import java.util.Objects;

/**
 * Một dòng dữ liệu trong báo cáo doanh thu theo chu kỳ thời gian (Time-series revenue item). Bảo
 * đảm tính toàn vẹn của 5 chỉ số tài chính: 1. GMV (Gross Merchandise Value / Booked Amount) 2.
 * Collected Cash = GMV - Discount 3. Refunds (Tiền hoàn lại khách) 4. Platform Commission (Hoa hồng
 * sàn thu) 5. Net Vendor Payout = Collected Cash - Commission - Vendor Refunds
 */
public final class RevenueReportItem {

    private final String periodKey;
    private final BigDecimal gmv;
    private final BigDecimal discountAmount;
    private final BigDecimal collectedCash;
    private final BigDecimal refunds;
    private final BigDecimal platformCommission;
    private final BigDecimal netVendorPayout;
    private final long orderCount;
    private final BigDecimal vendorDiscountAmount;
    private final BigDecimal flashSaleSubsidy;
    private final BigDecimal platformVoucherSubsidy;
    private final BigDecimal compensationVoucherAmount;
    private final BigDecimal platformSubsidy;
    private final BigDecimal netPlatformRevenue;

    public RevenueReportItem(
            String periodKey,
            BigDecimal gmv,
            BigDecimal discountAmount,
            BigDecimal collectedCash,
            BigDecimal refunds,
            BigDecimal platformCommission,
            BigDecimal netVendorPayout,
            long orderCount) {
        this(
                periodKey,
                gmv,
                discountAmount,
                collectedCash,
                refunds,
                platformCommission,
                netVendorPayout,
                orderCount,
                BigDecimal.ZERO,
                BigDecimal.ZERO,
                BigDecimal.ZERO,
                BigDecimal.ZERO,
                BigDecimal.ZERO,
                platformCommission);
    }

    public RevenueReportItem(
            String periodKey,
            BigDecimal gmv,
            BigDecimal discountAmount,
            BigDecimal collectedCash,
            BigDecimal refunds,
            BigDecimal platformCommission,
            BigDecimal netVendorPayout,
            long orderCount,
            BigDecimal vendorDiscountAmount,
            BigDecimal flashSaleSubsidy,
            BigDecimal platformVoucherSubsidy,
            BigDecimal compensationVoucherAmount,
            BigDecimal platformSubsidy,
            BigDecimal netPlatformRevenue) {
        this.periodKey = Objects.requireNonNull(periodKey, "periodKey cannot be null");
        this.gmv = gmv != null ? gmv : BigDecimal.ZERO;
        this.discountAmount = discountAmount != null ? discountAmount : BigDecimal.ZERO;
        this.collectedCash = collectedCash != null ? collectedCash : BigDecimal.ZERO;
        this.refunds = refunds != null ? refunds : BigDecimal.ZERO;
        this.platformCommission = platformCommission != null ? platformCommission : BigDecimal.ZERO;
        this.netVendorPayout = netVendorPayout != null ? netVendorPayout : BigDecimal.ZERO;
        this.orderCount = orderCount;
        this.vendorDiscountAmount =
                vendorDiscountAmount != null ? vendorDiscountAmount : BigDecimal.ZERO;
        this.flashSaleSubsidy = flashSaleSubsidy != null ? flashSaleSubsidy : BigDecimal.ZERO;
        this.platformVoucherSubsidy =
                platformVoucherSubsidy != null ? platformVoucherSubsidy : BigDecimal.ZERO;
        this.compensationVoucherAmount =
                compensationVoucherAmount != null ? compensationVoucherAmount : BigDecimal.ZERO;
        this.platformSubsidy = platformSubsidy != null ? platformSubsidy : BigDecimal.ZERO;
        this.netPlatformRevenue =
                netPlatformRevenue != null ? netPlatformRevenue : this.platformCommission;
    }

    /** Tạo một dòng báo cáo doanh thu với các chỉ số được tính toán đối soát tự động. */
    public static RevenueReportItem of(
            String periodKey,
            BigDecimal gmv,
            BigDecimal discountAmount,
            BigDecimal refunds,
            BigDecimal platformCommission,
            BigDecimal netVendorPayout,
            long orderCount) {
        BigDecimal safeGmv = gmv != null ? gmv : BigDecimal.ZERO;
        BigDecimal safeDiscount = discountAmount != null ? discountAmount : BigDecimal.ZERO;
        BigDecimal safeRefunds = refunds != null ? refunds : BigDecimal.ZERO;
        BigDecimal safeCommission =
                platformCommission != null ? platformCommission : BigDecimal.ZERO;
        BigDecimal safePayout = netVendorPayout != null ? netVendorPayout : BigDecimal.ZERO;

        BigDecimal calculatedCollectedCash = safeGmv.subtract(safeDiscount);
        if (calculatedCollectedCash.compareTo(BigDecimal.ZERO) < 0) {
            calculatedCollectedCash = BigDecimal.ZERO;
        }

        return new RevenueReportItem(
                periodKey,
                safeGmv,
                safeDiscount,
                calculatedCollectedCash,
                safeRefunds,
                safeCommission,
                safePayout,
                orderCount);
    }

    /** Tạo một data point rỗng (zero-fill) cho các chu kỳ không phát sinh đơn hàng. */
    public static RevenueReportItem empty(String periodKey) {
        return new RevenueReportItem(
                periodKey,
                BigDecimal.ZERO,
                BigDecimal.ZERO,
                BigDecimal.ZERO,
                BigDecimal.ZERO,
                BigDecimal.ZERO,
                BigDecimal.ZERO,
                0L);
    }

    public String getPeriodKey() {
        return periodKey;
    }

    public BigDecimal getGmv() {
        return gmv;
    }

    public BigDecimal getDiscountAmount() {
        return discountAmount;
    }

    public BigDecimal getCollectedCash() {
        return collectedCash;
    }

    public BigDecimal getRefunds() {
        return refunds;
    }

    public BigDecimal getPlatformCommission() {
        return platformCommission;
    }

    public BigDecimal getNetVendorPayout() {
        return netVendorPayout;
    }

    public long getOrderCount() {
        return orderCount;
    }

    public BigDecimal getVendorDiscountAmount() {
        return vendorDiscountAmount;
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

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (o == null || getClass() != o.getClass()) return false;
        RevenueReportItem that = (RevenueReportItem) o;
        return orderCount == that.orderCount
                && Objects.equals(periodKey, that.periodKey)
                && Objects.equals(gmv, that.gmv)
                && Objects.equals(discountAmount, that.discountAmount)
                && Objects.equals(collectedCash, that.collectedCash)
                && Objects.equals(refunds, that.refunds)
                && Objects.equals(platformCommission, that.platformCommission)
                && Objects.equals(netVendorPayout, that.netVendorPayout)
                && Objects.equals(vendorDiscountAmount, that.vendorDiscountAmount)
                && Objects.equals(flashSaleSubsidy, that.flashSaleSubsidy)
                && Objects.equals(platformVoucherSubsidy, that.platformVoucherSubsidy)
                && Objects.equals(compensationVoucherAmount, that.compensationVoucherAmount)
                && Objects.equals(platformSubsidy, that.platformSubsidy)
                && Objects.equals(netPlatformRevenue, that.netPlatformRevenue);
    }

    @Override
    public int hashCode() {
        return Objects.hash(
                periodKey,
                gmv,
                discountAmount,
                collectedCash,
                refunds,
                platformCommission,
                netVendorPayout,
                orderCount,
                vendorDiscountAmount,
                flashSaleSubsidy,
                platformVoucherSubsidy,
                compensationVoucherAmount,
                platformSubsidy,
                netPlatformRevenue);
    }

    @Override
    public String toString() {
        return "RevenueReportItem{"
                + "periodKey='"
                + periodKey
                + '\''
                + ", gmv="
                + gmv
                + ", discountAmount="
                + discountAmount
                + ", collectedCash="
                + collectedCash
                + ", refunds="
                + refunds
                + ", platformCommission="
                + platformCommission
                + ", netVendorPayout="
                + netVendorPayout
                + ", orderCount="
                + orderCount
                + ", vendorDiscountAmount="
                + vendorDiscountAmount
                + ", flashSaleSubsidy="
                + flashSaleSubsidy
                + ", platformVoucherSubsidy="
                + platformVoucherSubsidy
                + ", compensationVoucherAmount="
                + compensationVoucherAmount
                + ", platformSubsidy="
                + platformSubsidy
                + ", netPlatformRevenue="
                + netPlatformRevenue
                + '}';
    }
}
