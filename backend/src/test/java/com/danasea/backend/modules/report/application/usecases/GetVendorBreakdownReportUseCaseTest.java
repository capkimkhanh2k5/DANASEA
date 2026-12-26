package com.danasea.backend.modules.report.application.usecases;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.when;

import com.danasea.backend.modules.order.domain.models.SubOrderStatus;
import com.danasea.backend.modules.report.ReportFinancialTestFixtures;
import com.danasea.backend.modules.report.application.ports.ReportDataPort;
import com.danasea.backend.modules.report.application.ports.ServiceRecord;
import com.danasea.backend.modules.report.application.ports.ServiceSlotRecord;
import com.danasea.backend.modules.report.application.ports.SubOrderRecord;
import com.danasea.backend.modules.report.domain.enums.GroupByPeriod;
import com.danasea.backend.modules.report.domain.models.RevenueReportItem;
import com.danasea.backend.modules.report.domain.models.TimeRange;
import com.danasea.backend.modules.report.presentation.dtos.VendorBreakdownResponse;
import com.danasea.backend.modules.service.domain.models.ServiceStatus;
import com.danasea.backend.modules.service.domain.models.SlotStatus;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;

@ExtendWith(MockitoExtension.class)
@DisplayName("GetVendorBreakdownReportUseCase — SSOT, >150 Orders & Slot Accuracy Tests")
class GetVendorBreakdownReportUseCaseTest {

    @Mock private ReportDataPort reportDataPort;

    private GetVendorBreakdownReportUseCase breakdownUseCase;
    private GetRevenueReportUseCase revenueUseCase;

    private final ZoneId zone = TimeRange.VIETNAM_ZONE;
    private final UUID vendorId = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        breakdownUseCase = new GetVendorBreakdownReportUseCase(reportDataPort);
        revenueUseCase = new GetRevenueReportUseCase(reportDataPort);
    }

    @Test
    @DisplayName(
            "Tổng hợp chính xác 160 đơn (>100) với 0 đ chênh lệch so với RevenueReport, không"
                    + " nhảy sai ca 08:30 và công suất nằm trong [0, 100]%")
    void shouldReconcile160OrdersWithZeroDiscrepancyAndAccurateSlots() {
        TimeRange range = TimeRange.of(LocalDate.of(2026, 10, 1), LocalDate.of(2026, 10, 30));
        UUID srvA = UUID.randomUUID();
        UUID srvB = UUID.randomUUID();

        UUID slot0830 = UUID.randomUUID();
        UUID slot1430 = UUID.randomUUID();

        ServiceSlotRecord rec0830 =
                new ServiceSlotRecord(
                        slot0830,
                        srvA,
                        vendorId,
                        LocalDate.of(2026, 10, 10),
                        LocalTime.of(8, 30),
                        LocalTime.of(10, 0),
                        100,
                        110, // overbooked to test [0, 100] clamping
                        SlotStatus.OPEN);
        ServiceSlotRecord rec1430 =
                new ServiceSlotRecord(
                        slot1430,
                        srvB,
                        vendorId,
                        LocalDate.of(2026, 10, 12),
                        LocalTime.of(14, 30),
                        LocalTime.of(16, 0),
                        100,
                        60,
                        SlotStatus.OPEN);

        List<SubOrderRecord> orders = new ArrayList<>();
        for (int i = 0; i < 160; i++) {
            boolean isA = i < 100;
            LocalDate day = LocalDate.of(2026, 10, (i % 28) + 1);
            OffsetDateTime dt = day.atTime(isA ? 8 : 14, 30).atZone(zone).toOffsetDateTime();
            orders.add(
                    new SubOrderRecord(
                            UUID.randomUUID(),
                            UUID.randomUUID(),
                            vendorId,
                            isA ? srvA : srvB,
                            isA ? slot0830 : slot1430,
                            1,
                            BigDecimal.valueOf(500_000),
                            BigDecimal.valueOf(500_000),
                            BigDecimal.valueOf(0.10),
                            BigDecimal.valueOf(50_000),
                            BigDecimal.valueOf(450_000),
                            SubOrderStatus.COMPLETED,
                            dt,
                            dt));
        }

        when(reportDataPort.findServicesByVendor(vendorId))
                .thenReturn(
                        List.of(
                                new ServiceRecord(
                                        srvA,
                                        vendorId,
                                        "Moto nước",
                                        ServiceStatus.PUBLISHED,
                                        400,
                                        BigDecimal.valueOf(4.8),
                                        20),
                                new ServiceRecord(
                                        srvB,
                                        vendorId,
                                        "Lặn ngắm san hô",
                                        ServiceStatus.PUBLISHED,
                                        200,
                                        BigDecimal.valueOf(4.7),
                                        15)));
        when(reportDataPort.findSubOrders(range, vendorId)).thenReturn(orders);
        ReportFinancialTestFixtures.paidOrders(reportDataPort, orders);
        lenient()
                .when(reportDataPort.findRefunds(range, vendorId))
                .thenReturn(Collections.emptyList());
        lenient()
                .when(reportDataPort.findRefundsBySubOrderIds(any()))
                .thenReturn(Collections.emptyList());
        when(reportDataPort.findServiceSlots(range, vendorId))
                .thenReturn(List.of(rec0830, rec1430));

        VendorBreakdownResponse breakdown = breakdownUseCase.execute(vendorId, range);
        List<RevenueReportItem> revenueItems =
                revenueUseCase.execute(range, GroupByPeriod.DAY, vendorId);

        BigDecimal expectedRevenue =
                revenueItems.stream()
                        .map(RevenueReportItem::getCollectedCash)
                        .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal expectedNet =
                revenueItems.stream()
                        .map(RevenueReportItem::getNetVendorPayout)
                        .reduce(BigDecimal.ZERO, BigDecimal::add);

        BigDecimal sumServiceRevenue =
                breakdown.serviceBreakdown().stream()
                        .map(VendorBreakdownResponse.ServiceBreakdownItem::revenue)
                        .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal sumServiceNet =
                breakdown.serviceBreakdown().stream()
                        .map(VendorBreakdownResponse.ServiceBreakdownItem::netPayout)
                        .reduce(BigDecimal.ZERO, BigDecimal::add);

        // 0 VND discrepancy with RevenueReport across all 160 orders
        assertThat(breakdown.summary().paidOrderCount()).isEqualTo(160L);
        assertThat(breakdown.summary().collectedCash()).isEqualByComparingTo(expectedRevenue);
        assertThat(breakdown.summary().netPayout()).isEqualByComparingTo(expectedNet);
        assertThat(sumServiceRevenue).isEqualByComparingTo(expectedRevenue);
        assertThat(sumServiceNet).isEqualByComparingTo(expectedNet);

        // Occupancy must stay within [0, 100]%
        assertThat(breakdown.summary().overallOccupancyRate()).isBetween(0.0, 100.0);
        assertThat(breakdown.serviceBreakdown().get(0).occupancyRate()).isEqualTo(100.0);
        assertThat(breakdown.serviceBreakdown().get(1).occupancyRate()).isEqualTo(60.0);
        assertThat(breakdown.serviceBreakdown().get(0).conversionRate()).isEqualTo(25.0);

        // Hourly slots preserve exact 08:30 and 14:30 without hardcoding or mis-bucketing
        assertThat(breakdown.hourlySlots())
                .extracting(VendorBreakdownResponse.HourlySlotItem::slotTime)
                .containsExactly("08:30", "14:30");
        assertThat(breakdown.hourlySlots().get(0).orders()).isEqualTo(100L);
        assertThat(breakdown.hourlySlots().get(1).orders()).isEqualTo(60L);

        // Shift buckets: 100 morning, 60 noon, 0 afternoon
        assertThat(breakdown.shiftBuckets().get(0).orders()).isEqualTo(100L);
        assertThat(breakdown.shiftBuckets().get(1).orders()).isEqualTo(60L);
        assertThat(breakdown.shiftBuckets().get(2).orders()).isEqualTo(0L);
    }

    @Test
    @DisplayName("An toàn khi capacity = 0 và không có đơn hàng")
    void shouldHandleZeroCapacitySafely() {
        TimeRange range = TimeRange.of(LocalDate.of(2026, 10, 1), LocalDate.of(2026, 10, 7));
        UUID srv = UUID.randomUUID();
        when(reportDataPort.findServicesByVendor(vendorId))
                .thenReturn(
                        List.of(
                                new ServiceRecord(
                                        srv,
                                        vendorId,
                                        "Kayak",
                                        ServiceStatus.PUBLISHED,
                                        0,
                                        null,
                                        0)));
        when(reportDataPort.findSubOrders(range, vendorId)).thenReturn(Collections.emptyList());
        ReportFinancialTestFixtures.paidOrders(reportDataPort, Collections.emptyList());
        lenient()
                .when(reportDataPort.findRefunds(range, vendorId))
                .thenReturn(Collections.emptyList());
        lenient()
                .when(reportDataPort.findRefundsBySubOrderIds(any()))
                .thenReturn(Collections.emptyList());
        when(reportDataPort.findServiceSlots(range, vendorId)).thenReturn(Collections.emptyList());

        VendorBreakdownResponse breakdown = breakdownUseCase.execute(vendorId, range);

        assertThat(breakdown.summary().overallOccupancyRate()).isEqualTo(0.0);
        assertThat(breakdown.summary().collectedCash()).isEqualByComparingTo(BigDecimal.ZERO);
        assertThat(breakdown.serviceBreakdown()).hasSize(1);
        assertThat(breakdown.serviceBreakdown().get(0).occupancyRate()).isEqualTo(0.0);
        assertThat(breakdown.serviceBreakdown().get(0).conversionRate()).isEqualTo(0.0);
        assertThat(breakdown.summary().noShowRate()).isEqualTo(0.0);
        assertThat(breakdown.summary().earlyDispatchedCount()).isZero();
    }

    @Test
    @DisplayName("Tính chính xác tỷ lệ No-Show và số đơn điều phối đi sớm FIFO")
    void shouldComputeNoShowRateAndEarlyDispatchedCount() {
        TimeRange range = TimeRange.of(LocalDate.of(2026, 10, 1), LocalDate.of(2026, 10, 7));
        UUID srv = UUID.randomUUID();
        UUID slotId = UUID.randomUUID();
        OffsetDateTime dt =
                LocalDate.of(2026, 10, 3).atTime(9, 0).atZone(zone).toOffsetDateTime();

        when(reportDataPort.findServicesByVendor(vendorId))
                .thenReturn(
                        List.of(
                                new ServiceRecord(
                                        srv,
                                        vendorId,
                                        "Moto nước",
                                        ServiceStatus.PUBLISHED,
                                        10,
                                        null,
                                        10)));
        List<SubOrderRecord> orders =
                List.of(
                        new SubOrderRecord(
                                UUID.randomUUID(),
                                UUID.randomUUID(),
                                vendorId,
                                srv,
                                slotId,
                                1,
                                BigDecimal.valueOf(500_000),
                                BigDecimal.valueOf(500_000),
                                BigDecimal.valueOf(0.1),
                                BigDecimal.valueOf(50_000),
                                BigDecimal.valueOf(450_000),
                                SubOrderStatus.CHECKED_IN,
                                dt,
                                dt),
                        new SubOrderRecord(
                                UUID.randomUUID(),
                                UUID.randomUUID(),
                                vendorId,
                                srv,
                                slotId,
                                1,
                                BigDecimal.valueOf(500_000),
                                BigDecimal.valueOf(500_000),
                                BigDecimal.valueOf(0.1),
                                BigDecimal.valueOf(50_000),
                                BigDecimal.valueOf(450_000),
                                SubOrderStatus.COMPLETED,
                                dt,
                                dt),
                        new SubOrderRecord(
                                UUID.randomUUID(),
                                UUID.randomUUID(),
                                vendorId,
                                srv,
                                slotId,
                                1,
                                BigDecimal.valueOf(500_000),
                                BigDecimal.valueOf(500_000),
                                BigDecimal.valueOf(0.1),
                                BigDecimal.valueOf(50_000),
                                BigDecimal.valueOf(450_000),
                                SubOrderStatus.CHECKED_IN,
                                dt,
                                dt),
                        new SubOrderRecord(
                                UUID.randomUUID(),
                                UUID.randomUUID(),
                                vendorId,
                                srv,
                                slotId,
                                1,
                                BigDecimal.valueOf(500_000),
                                BigDecimal.valueOf(500_000),
                                BigDecimal.valueOf(0.1),
                                BigDecimal.valueOf(50_000),
                                BigDecimal.valueOf(450_000),
                                SubOrderStatus.NO_SHOW,
                                dt,
                                dt));
        when(reportDataPort.findSubOrders(range, vendorId)).thenReturn(orders);
        ReportFinancialTestFixtures.paidOrders(reportDataPort, orders);
        lenient()
                .when(reportDataPort.findRefunds(range, vendorId))
                .thenReturn(Collections.emptyList());
        lenient()
                .when(reportDataPort.findRefundsBySubOrderIds(any()))
                .thenReturn(Collections.emptyList());
        when(reportDataPort.findServiceSlots(range, vendorId))
                .thenReturn(
                        List.of(
                                new ServiceSlotRecord(
                                        slotId,
                                        srv,
                                        vendorId,
                                        LocalDate.of(2026, 10, 3),
                                        LocalTime.of(9, 0),
                                        LocalTime.of(10, 0),
                                        10,
                                        4,
                                        SlotStatus.OPEN)));
        when(reportDataPort.countEarlyDispatchedSubOrders(vendorId, range)).thenReturn(2L);

        VendorBreakdownResponse breakdown = breakdownUseCase.execute(vendorId, range);

        assertThat(breakdown.summary().checkedInCount()).isEqualTo(3L);
        assertThat(breakdown.summary().noShowCount()).isEqualTo(1L);
        assertThat(breakdown.summary().noShowRate()).isEqualTo(25.0);
        assertThat(breakdown.summary().earlyDispatchedCount()).isEqualTo(2L);
    }

    @Test
    @DisplayName(
            "SSOT: Platform voucher 16.000 không trừ khỏi netPayout (6.210.000 GMV - 310.500"
                    + " hoa hồng = 5.899.500) và khớp 0 đ chênh lệch với RevenueReport")
    void shouldMatchRevenueReportWhenPlatformDiscountIsSubsidized() {
        TimeRange range = TimeRange.of(LocalDate.of(2026, 12, 20), LocalDate.of(2026, 12, 26));
        UUID srv = UUID.randomUUID();
        UUID slotId = UUID.randomUUID();
        OffsetDateTime dt =
                LocalDate.of(2026, 12, 22).atTime(10, 0).atZone(zone).toOffsetDateTime();

        when(reportDataPort.findServicesByVendor(vendorId))
                .thenReturn(
                        List.of(
                                new ServiceRecord(
                                        srv,
                                        vendorId,
                                        "Dù bay",
                                        ServiceStatus.PUBLISHED,
                                        100,
                                        BigDecimal.valueOf(4.8),
                                        10)));
        SubOrderRecord subOrder =
                new SubOrderRecord(
                        UUID.randomUUID(),
                        UUID.randomUUID(),
                        vendorId,
                        srv,
                        slotId,
                        1,
                        BigDecimal.valueOf(6_210_000),
                        BigDecimal.valueOf(6_210_000),
                        BigDecimal.valueOf(0.05),
                        BigDecimal.valueOf(310_500),
                        BigDecimal.valueOf(5_899_500),
                        SubOrderStatus.COMPLETED,
                        dt,
                        dt,
                        null,
                        BigDecimal.valueOf(6_194_000),
                        BigDecimal.valueOf(16_000),
                        BigDecimal.valueOf(6_210_000),
                        BigDecimal.ZERO);
        when(reportDataPort.findSubOrders(range, vendorId)).thenReturn(List.of(subOrder));
        ReportFinancialTestFixtures.paidOrders(reportDataPort, List.of(subOrder));
        lenient()
                .when(reportDataPort.findMasterOrders(range))
                .thenReturn(
                        List.of(
                                new com.danasea.backend.modules.report.application.ports
                                        .MasterOrderRecord(
                                        subOrder.masterOrderId(),
                                        UUID.randomUUID(),
                                        UUID.randomUUID(),
                                        null,
                                        BigDecimal.valueOf(6_194_000),
                                        BigDecimal.valueOf(16_000),
                                        null,
                                        com.danasea.backend.modules.order.domain.models
                                                .PaymentOrderStatus.PAID,
                                        dt,
                                        dt)));
        lenient()
                .when(reportDataPort.findRefunds(range, vendorId))
                .thenReturn(Collections.emptyList());
        lenient()
                .when(reportDataPort.findRefundsBySubOrderIds(any()))
                .thenReturn(Collections.emptyList());
        when(reportDataPort.findServiceSlots(range, vendorId)).thenReturn(Collections.emptyList());

        VendorBreakdownResponse breakdown = breakdownUseCase.execute(vendorId, range);
        List<RevenueReportItem> revenueItems =
                revenueUseCase.execute(range, GroupByPeriod.DAY, vendorId);
        BigDecimal revenueNet =
                revenueItems.stream()
                        .map(RevenueReportItem::getNetVendorPayout)
                        .reduce(BigDecimal.ZERO, BigDecimal::add);

        assertThat(breakdown.summary().collectedCash()).isEqualByComparingTo("6194000");
        assertThat(breakdown.summary().netPayout())
                .isEqualByComparingTo("5899500")
                .isEqualByComparingTo(revenueNet);
        assertThat(breakdown.serviceBreakdown().getFirst().netPayout())
                .isEqualByComparingTo("5899500");
    }
}
