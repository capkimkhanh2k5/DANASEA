package com.danasea.backend.modules.report.application.usecases;

import com.danasea.backend.modules.order.domain.models.RefundReason;
import com.danasea.backend.modules.order.domain.models.SubOrderStatus;
import com.danasea.backend.modules.report.application.ports.ReportDataPort;
import com.danasea.backend.modules.report.application.ports.ServiceRecord;
import com.danasea.backend.modules.report.application.ports.ServiceSlotRecord;
import com.danasea.backend.modules.report.application.ports.SubOrderRecord;
import com.danasea.backend.modules.report.domain.models.TimeRange;
import com.danasea.backend.modules.report.presentation.dtos.VendorBreakdownResponse;
import com.danasea.backend.modules.report.presentation.dtos.VendorBreakdownResponse.HourlySlotItem;
import com.danasea.backend.modules.report.presentation.dtos.VendorBreakdownResponse.ServiceBreakdownItem;
import com.danasea.backend.modules.report.presentation.dtos.VendorBreakdownResponse.ShiftBucketItem;
import com.danasea.backend.modules.report.presentation.dtos.VendorBreakdownResponse.Summary;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;

/**
 * UseCase tổng hợp phân rã hiệu suất theo dịch vụ, khung giờ và công suất cho Vendor. Sử dụng
 * {@link ReportFinancialLedger} làm nguồn sự thật duy nhất để bảo đảm 0 đ sai lệch so với báo cáo
 * doanh thu và loại bỏ hoàn toàn giới hạn 100 đơn / N+1 query ở Frontend.
 */
@Service
@Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
public class GetVendorBreakdownReportUseCase {

    private static final DateTimeFormatter HH_MM = DateTimeFormatter.ofPattern("HH:mm");

    private final ReportDataPort reportDataPort;

    public GetVendorBreakdownReportUseCase(ReportDataPort reportDataPort) {
        this.reportDataPort =
                Objects.requireNonNull(reportDataPort, "reportDataPort cannot be null");
    }

    public VendorBreakdownResponse execute(UUID vendorId, TimeRange timeRange) {
        Objects.requireNonNull(vendorId, "vendorId cannot be null");
        Objects.requireNonNull(timeRange, "timeRange cannot be null");

        List<ServiceRecord> services = reportDataPort.findServicesByVendor(vendorId);
        List<SubOrderRecord> subOrders = reportDataPort.findSubOrders(timeRange, vendorId);
        List<ReportFinancialLedger.Entry> ledgerEntries =
                ReportFinancialLedger.load(reportDataPort, timeRange, vendorId);
        List<ServiceSlotRecord> slotsInRange =
                reportDataPort.findServiceSlots(timeRange, vendorId);

        Map<UUID, SubOrderRecord> orderById = new LinkedHashMap<>();
        for (SubOrderRecord s : subOrders) {
            orderById.put(s.id(), s);
        }
        List<UUID> missingOrderIds =
                ledgerEntries.stream()
                        .map(ReportFinancialLedger.Entry::subOrderId)
                        .filter(Objects::nonNull)
                        .filter(id -> !orderById.containsKey(id))
                        .distinct()
                        .toList();
        if (!missingOrderIds.isEmpty()) {
            for (SubOrderRecord s : reportDataPort.findSubOrdersByIds(missingOrderIds)) {
                orderById.put(s.id(), s);
            }
        }

        Map<UUID, ServiceSlotRecord> slotById = new LinkedHashMap<>();
        for (ServiceSlotRecord sl : slotsInRange) {
            slotById.put(sl.id(), sl);
        }
        List<UUID> missingSlotIds =
                orderById.values().stream()
                        .map(SubOrderRecord::slotId)
                        .filter(Objects::nonNull)
                        .filter(id -> !slotById.containsKey(id))
                        .distinct()
                        .toList();
        if (!missingSlotIds.isEmpty()) {
            for (ServiceSlotRecord sl : reportDataPort.findServiceSlotsByIds(missingSlotIds)) {
                slotById.put(sl.id(), sl);
            }
        }

        Map<UUID, ServiceAccumulator> serviceAccMap = new LinkedHashMap<>();
        for (ServiceRecord s : services) {
            serviceAccMap.put(s.id(), new ServiceAccumulator(s));
        }

        // Accumulate financial metrics per service strictly from ReportFinancialLedger
        BigDecimal totalGmv = BigDecimal.ZERO;
        BigDecimal totalCollectedCash = BigDecimal.ZERO;
        BigDecimal totalCommission = BigDecimal.ZERO;
        BigDecimal totalRefunds = BigDecimal.ZERO;
        Set<UUID> allPaidOrders = new HashSet<>();
        Map<UUID, BigDecimal> paidCashByOrderId = new HashMap<>();

        for (ReportFinancialLedger.Entry entry : ledgerEntries) {
            totalGmv = totalGmv.add(entry.gmv());
            totalCollectedCash = totalCollectedCash.add(entry.cash());
            totalCommission = totalCommission.add(entry.commission());
            totalRefunds = totalRefunds.add(entry.refunds());
            BigDecimal entryNet =
                    entry.cash().subtract(entry.commission()).subtract(entry.refunds());

            if (entry.payment()) {
                allPaidOrders.add(entry.subOrderId());
                paidCashByOrderId.merge(entry.subOrderId(), entry.cash(), BigDecimal::add);
            }

            SubOrderRecord order = orderById.get(entry.subOrderId());
            UUID serviceId = order != null ? order.serviceId() : null;
            if (serviceId != null) {
                ServiceAccumulator acc =
                        serviceAccMap.computeIfAbsent(
                                serviceId, id -> new ServiceAccumulator(fallbackService(id, vendorId)));
                acc.revenue = acc.revenue.add(entry.cash());
                acc.netPayout = acc.netPayout.add(entryNet);
                if (entry.payment()) {
                    acc.paidOrders.add(entry.subOrderId());
                }
            }
        }

        // Accumulate order statuses & cancellations
        Map<UUID, RefundReason> reasons =
                BookingCancellationClassifier.reasons(reportDataPort, subOrders);
        long cancelledOrderCount = 0;
        long checkedInCount = 0;
        long noShowCount = 0;

        for (SubOrderRecord order : subOrders) {
            boolean cancelled = BookingCancellationClassifier.isCancelled(order, reasons);
            if (cancelled) cancelledOrderCount++;
            if (order.status() == SubOrderStatus.CHECKED_IN
                    || order.status() == SubOrderStatus.COMPLETED) {
                checkedInCount++;
            }
            if (order.status() == SubOrderStatus.NO_SHOW) {
                noShowCount++;
            }

            if (order.serviceId() != null) {
                ServiceAccumulator acc =
                        serviceAccMap.computeIfAbsent(
                                order.serviceId(),
                                id -> new ServiceAccumulator(fallbackService(id, vendorId)));
                acc.totalOrders++;
                if (cancelled) acc.cancelledCount++;
                if (order.status() == SubOrderStatus.NO_SHOW) acc.noShowCount++;
            }
        }

        // Accumulate slot capacity & booked seats across the whole period
        int totalBookedSeatsAll = 0;
        int totalCapacityAll = 0;
        Map<LocalTime, HourlyAccumulator> hourlyMap = new TreeMap<>();

        for (ServiceSlotRecord slot : slotsInRange) {
            int cap = Math.max(0, slot.capacity() != null ? slot.capacity() : 0);
            int booked = Math.max(0, slot.bookedCount() != null ? slot.bookedCount() : 0);
            totalBookedSeatsAll += booked;
            totalCapacityAll += cap;

            if (slot.serviceId() != null) {
                ServiceAccumulator acc =
                        serviceAccMap.computeIfAbsent(
                                slot.serviceId(),
                                id -> new ServiceAccumulator(fallbackService(id, vendorId)));
                acc.bookedSeats += booked;
                acc.totalCapacity += cap;
            }

            if (slot.startTime() != null) {
                LocalTime normalizedTime =
                        LocalTime.of(slot.startTime().getHour(), slot.startTime().getMinute());
                HourlyAccumulator hAcc =
                        hourlyMap.computeIfAbsent(
                                normalizedTime, t -> new HourlyAccumulator(t, slot.endTime()));
                hAcc.bookedSeats += booked;
                hAcc.capacity += cap;
            }
        }

        // Shift buckets & hourly payment order distribution
        ShiftAccumulator morning = new ShiftAccumulator("morning", "Sáng", "05:00–11:59");
        ShiftAccumulator noon = new ShiftAccumulator("noon", "Trưa", "12:00–14:59");
        ShiftAccumulator afternoon =
                new ShiftAccumulator("afternoon", "Chiều / Tối", "15:00–21:00");

        for (UUID paidOrderId : allPaidOrders) {
            SubOrderRecord order = orderById.get(paidOrderId);
            BigDecimal cash = paidCashByOrderId.getOrDefault(paidOrderId, BigDecimal.ZERO);
            LocalTime startTime = resolveDepartureTime(order, slotById);
            if (startTime != null) {
                int minutes = startTime.getHour() * 60 + startTime.getMinute();
                if (minutes < 12 * 60) {
                    morning.orders++;
                    morning.revenue = morning.revenue.add(cash);
                } else if (minutes < 15 * 60) {
                    noon.orders++;
                    noon.revenue = noon.revenue.add(cash);
                } else {
                    afternoon.orders++;
                    afternoon.revenue = afternoon.revenue.add(cash);
                }

                LocalTime normalizedTime =
                        LocalTime.of(startTime.getHour(), startTime.getMinute());
                ServiceSlotRecord slot =
                        order != null && order.slotId() != null ? slotById.get(order.slotId()) : null;
                HourlyAccumulator hAcc =
                        hourlyMap.computeIfAbsent(
                                normalizedTime,
                                t ->
                                        new HourlyAccumulator(
                                                t, slot != null ? slot.endTime() : null));
                hAcc.orders++;
                hAcc.revenue = hAcc.revenue.add(cash);
            }
        }

        List<ServiceBreakdownItem> serviceBreakdown =
                serviceAccMap.values().stream()
                        .map(
                                acc -> {
                                    long denom =
                                            Math.max(
                                                    acc.totalOrders,
                                                    acc.paidOrders.size() + acc.cancelledCount);
                                    double cancelRate =
                                            denom > 0
                                                    ? round2(
                                                            (double) acc.cancelledCount
                                                                    / denom
                                                                    * 100.0)
                                                    : 0.0;
                                    double occRate =
                                            clampOccupancy(acc.bookedSeats, acc.totalCapacity);
                                    double convRate =
                                            acc.service.viewCount() > 0
                                                    ? round2(
                                                            (double) acc.paidOrders.size()
                                                                    / acc.service.viewCount()
                                                                    * 100.0)
                                                    : 0.0;
                                    return new ServiceBreakdownItem(
                                            acc.service.id(),
                                            acc.service.name(),
                                            acc.service.status() != null
                                                    ? acc.service.status().name()
                                                    : "PUBLISHED",
                                            acc.revenue,
                                            acc.netPayout,
                                            acc.paidOrders.size(),
                                            acc.cancelledCount,
                                            cancelRate,
                                            acc.bookedSeats,
                                            acc.totalCapacity,
                                            occRate,
                                            acc.service.viewCount(),
                                            acc.service.avgRating(),
                                            acc.service.ratingCount(),
                                            convRate,
                                            acc.noShowCount);
                                })
                        .sorted(
                                Comparator.comparing(ServiceBreakdownItem::revenue)
                                        .reversed()
                                        .thenComparing(
                                                Comparator.comparingLong(
                                                                ServiceBreakdownItem::paidOrderCount)
                                                        .reversed())
                                        .thenComparing(ServiceBreakdownItem::serviceName))
                        .toList();

        long totalShiftOrders = morning.orders + noon.orders + afternoon.orders;
        List<ShiftBucketItem> shiftBuckets =
                List.of(morning, noon, afternoon).stream()
                        .map(
                                s ->
                                        new ShiftBucketItem(
                                                s.id,
                                                s.shortLabel,
                                                s.rangeLabel,
                                                s.orders,
                                                s.revenue,
                                                totalShiftOrders > 0
                                                        ? round2(
                                                                (double) s.orders
                                                                        / totalShiftOrders
                                                                        * 100.0)
                                                        : 0.0))
                        .toList();

        List<HourlySlotItem> hourlySlots = new ArrayList<>(hourlyMap.size());
        for (HourlyAccumulator hAcc : hourlyMap.values()) {
            String startStr = hAcc.startTime.format(HH_MM);
            String label =
                    hAcc.endTime != null
                            ? startStr + " - " + hAcc.endTime.format(HH_MM)
                            : startStr;
            hourlySlots.add(
                    new HourlySlotItem(
                            startStr,
                            label,
                            hAcc.bookedSeats,
                            hAcc.capacity,
                            clampOccupancy(hAcc.bookedSeats, hAcc.capacity),
                            hAcc.orders,
                            hAcc.revenue));
        }

        BigDecimal totalNetPayout =
                totalCollectedCash.subtract(totalCommission).subtract(totalRefunds);

        long earlyDispatchedCount =
                reportDataPort.countEarlyDispatchedSubOrders(vendorId, timeRange);
        long noShowDenom = checkedInCount + noShowCount;
        double noShowRate =
                (noShowDenom <= 0L || noShowCount <= 0L)
                        ? 0.0
                        : Math.min(100.0, Math.round((noShowCount * 1000.0) / noShowDenom) / 10.0);

        Summary summary =
                new Summary(
                        totalGmv,
                        totalCollectedCash,
                        totalCommission,
                        totalRefunds,
                        totalNetPayout,
                        totalBookedSeatsAll,
                        totalCapacityAll,
                        clampOccupancy(totalBookedSeatsAll, totalCapacityAll),
                        checkedInCount,
                        noShowCount,
                        allPaidOrders.size(),
                        cancelledOrderCount,
                        noShowRate,
                        earlyDispatchedCount);

        return new VendorBreakdownResponse(
                summary, serviceBreakdown, shiftBuckets, hourlySlots, timeRange);
    }

    private static LocalTime resolveDepartureTime(
            SubOrderRecord order, Map<UUID, ServiceSlotRecord> slotById) {
        if (order == null) return null;
        if (order.slotId() != null) {
            ServiceSlotRecord slot = slotById.get(order.slotId());
            if (slot != null && slot.startTime() != null) {
                return slot.startTime();
            }
        }
        if (order.createdAt() != null) {
            return order.createdAt().atZoneSameInstant(TimeRange.VIETNAM_ZONE).toLocalTime();
        }
        return null;
    }

    private static ServiceRecord fallbackService(UUID serviceId, UUID vendorId) {
        return new ServiceRecord(serviceId, vendorId, "Dịch vụ biển", null, 0, null, 0);
    }

    private static double clampOccupancy(int booked, int capacity) {
        if (capacity <= 0 || booked <= 0) {
            return 0.0;
        }
        return Math.min(100.0, round2((double) booked / capacity * 100.0));
    }

    private static double round2(double value) {
        return BigDecimal.valueOf(value).setScale(2, RoundingMode.HALF_UP).doubleValue();
    }

    private static class ServiceAccumulator {
        final ServiceRecord service;
        BigDecimal revenue = BigDecimal.ZERO;
        BigDecimal netPayout = BigDecimal.ZERO;
        final Set<UUID> paidOrders = new HashSet<>();
        long totalOrders = 0;
        long cancelledCount = 0;
        long noShowCount = 0;
        int bookedSeats = 0;
        int totalCapacity = 0;

        ServiceAccumulator(ServiceRecord service) {
            this.service = service;
        }
    }

    private static class ShiftAccumulator {
        final String id;
        final String shortLabel;
        final String rangeLabel;
        long orders = 0;
        BigDecimal revenue = BigDecimal.ZERO;

        ShiftAccumulator(String id, String shortLabel, String rangeLabel) {
            this.id = id;
            this.shortLabel = shortLabel;
            this.rangeLabel = rangeLabel;
        }
    }

    private static class HourlyAccumulator {
        final LocalTime startTime;
        final LocalTime endTime;
        int bookedSeats = 0;
        int capacity = 0;
        long orders = 0;
        BigDecimal revenue = BigDecimal.ZERO;

        HourlyAccumulator(LocalTime startTime, LocalTime endTime) {
            this.startTime = startTime;
            this.endTime = endTime;
        }
    }
}
