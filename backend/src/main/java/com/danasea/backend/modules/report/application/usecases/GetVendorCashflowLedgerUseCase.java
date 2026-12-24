package com.danasea.backend.modules.report.application.usecases;

import com.danasea.backend.modules.order.domain.models.PaymentOrderStatus;
import com.danasea.backend.modules.order.domain.models.SubOrderStatus;
import com.danasea.backend.modules.report.application.ports.MasterOrderRecord;
import com.danasea.backend.modules.report.application.ports.ReportDataPort;
import com.danasea.backend.modules.report.application.ports.ServiceRecord;
import com.danasea.backend.modules.report.application.ports.ServiceSlotRecord;
import com.danasea.backend.modules.report.application.ports.SubOrderRecord;
import com.danasea.backend.modules.report.domain.models.TimeRange;
import com.danasea.backend.modules.report.presentation.dtos.VendorCashflowResponse;
import com.danasea.backend.modules.report.presentation.dtos.VendorCashflowResponse.VendorCashflowItem;
import com.danasea.backend.shared.util.DisplayCodeFormatter;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

/**
 * UseCase trả sổ cái dòng tiền (Cashflow Ledger) theo từng SubOrder đã thanh toán / hoàn tiền cho
 * Vendor, thay thế vòng lặp N+1 `getSubOrder` ở Frontend.
 */
@Service
@Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
public class GetVendorCashflowLedgerUseCase {

    private static final Set<SubOrderStatus> PAID_ORDER_STATUSES =
            Set.of(
                    SubOrderStatus.CONFIRMED,
                    SubOrderStatus.CHECKED_IN,
                    SubOrderStatus.IN_PROGRESS,
                    SubOrderStatus.COMPLETED,
                    SubOrderStatus.NO_SHOW);

    private static final Set<SubOrderStatus> REFUND_ORDER_STATUSES =
            Set.of(SubOrderStatus.REFUNDED, SubOrderStatus.PARTIALLY_REFUNDED);

    private final ReportDataPort reportDataPort;

    public GetVendorCashflowLedgerUseCase(ReportDataPort reportDataPort) {
        this.reportDataPort =
                Objects.requireNonNull(reportDataPort, "reportDataPort cannot be null");
    }

    public VendorCashflowResponse execute(UUID vendorId, TimeRange timeRange) {
        Objects.requireNonNull(vendorId, "vendorId cannot be null");
        Objects.requireNonNull(timeRange, "timeRange cannot be null");

        List<SubOrderRecord> subOrders = reportDataPort.findSubOrders(timeRange, vendorId);
        if (subOrders.isEmpty()) {
            return new VendorCashflowResponse(List.of(), timeRange);
        }

        List<UUID> masterOrderIds =
                subOrders.stream()
                        .map(SubOrderRecord::masterOrderId)
                        .filter(Objects::nonNull)
                        .distinct()
                        .toList();
        Map<UUID, MasterOrderRecord> masterById = new HashMap<>();
        for (MasterOrderRecord m : reportDataPort.findMasterOrdersByIds(masterOrderIds)) {
            masterById.put(m.id(), m);
        }

        List<UUID> slotIds =
                subOrders.stream()
                        .map(SubOrderRecord::slotId)
                        .filter(Objects::nonNull)
                        .distinct()
                        .toList();
        Map<UUID, ServiceSlotRecord> slotById = new HashMap<>();
        for (ServiceSlotRecord sl : reportDataPort.findServiceSlotsByIds(slotIds)) {
            slotById.put(sl.id(), sl);
        }

        Map<UUID, String> serviceNames = new HashMap<>();
        for (ServiceRecord s : reportDataPort.findServicesByVendor(vendorId)) {
            serviceNames.put(s.id(), s.name());
        }

        List<SubOrderRecord> sortedOrders =
                subOrders.stream()
                        .sorted(
                                Comparator.comparing(
                                                SubOrderRecord::createdAt,
                                                Comparator.nullsLast(Comparator.reverseOrder()))
                                        .thenComparing(o -> o.id().toString()))
                        .toList();

        List<VendorCashflowItem> items = new ArrayList<>();
        for (SubOrderRecord order : sortedOrders) {
            SubOrderStatus status = order.status();
            boolean isRefund = REFUND_ORDER_STATUSES.contains(status);
            if (!isRefund && !PAID_ORDER_STATUSES.contains(status)) {
                continue;
            }

            MasterOrderRecord master =
                    order.masterOrderId() != null ? masterById.get(order.masterOrderId()) : null;
            PaymentOrderStatus payStatus = master != null ? master.paymentStatus() : null;
            if (!isRefund
                    && payStatus != null
                    && payStatus != PaymentOrderStatus.PAID
                    && payStatus != PaymentOrderStatus.NO_REFUND) {
                continue;
            }

            BigDecimal gross = resolveGrossAmount(order);
            BigDecimal commission = safe(order.commissionAmount());
            BigDecimal rate = resolveCommissionRate(order, gross, commission);
            BigDecimal net =
                    order.vendorPayoutAmount() != null
                            ? order.vendorPayoutAmount()
                            : gross.subtract(commission);

            String cashStatus = "ESCROW";
            if (isRefund) {
                cashStatus = "REFUNDED";
            } else if (status == SubOrderStatus.CHECKED_IN
                    || status == SubOrderStatus.COMPLETED
                    || status == SubOrderStatus.NO_SHOW) {
                cashStatus = "AVAILABLE";
            }

            ServiceSlotRecord slot =
                    order.slotId() != null ? slotById.get(order.slotId()) : null;
            String createdAtIso =
                    order.createdAt() != null
                            ? order.createdAt()
                                    .atZoneSameInstant(TimeRange.VIETNAM_ZONE)
                                    .toOffsetDateTime()
                                    .toString()
                            : null;
            String bookingDate =
                    slot != null && slot.date() != null
                            ? slot.date().toString()
                            : (order.createdAt() != null
                                    ? order.createdAt()
                                            .atZoneSameInstant(TimeRange.VIETNAM_ZONE)
                                            .toLocalDate()
                                            .toString()
                                    : "—");

            String serviceName =
                    order.serviceId() != null
                            ? serviceNames.getOrDefault(
                                    order.serviceId(), "Dịch vụ trải nghiệm biển")
                            : "Dịch vụ trải nghiệm biển";

            items.add(
                    new VendorCashflowItem(
                            order.id(),
                            "#"
                                    + DisplayCodeFormatter.format(
                                            order.id(), DisplayCodeFormatter.PREFIX_SUB_ORDER),
                            order.serviceId(),
                            serviceName,
                            bookingDate,
                            createdAtIso,
                            order.quantity() != null ? order.quantity() : 1,
                            gross,
                            rate,
                            commission,
                            net,
                            cashStatus,
                            status != null ? status.name() : "UNKNOWN"));
        }

        return new VendorCashflowResponse(items, timeRange);
    }

    private static BigDecimal resolveGrossAmount(SubOrderRecord order) {
        if (order.finalAmount() != null && order.finalAmount().signum() >= 0) {
            return order.finalAmount();
        }
        if (order.subtotalAmount() != null) {
            return order.subtotalAmount();
        }
        BigDecimal unit = safe(order.unitPrice());
        int qty = order.quantity() != null ? order.quantity() : 1;
        return unit.multiply(BigDecimal.valueOf(qty));
    }

    private static BigDecimal resolveCommissionRate(
            SubOrderRecord order, BigDecimal gross, BigDecimal commission) {
        if (order.commissionRate() != null && order.commissionRate().signum() > 0) {
            BigDecimal raw = order.commissionRate();
            return raw.compareTo(BigDecimal.ONE) > 0
                    ? raw.divide(BigDecimal.valueOf(100), 4, RoundingMode.HALF_UP)
                    : raw;
        }
        BigDecimal basis =
                order.subtotalAmount() != null && order.subtotalAmount().signum() > 0
                        ? order.subtotalAmount()
                        : gross;
        if (basis.signum() > 0 && commission.signum() > 0) {
            return commission.divide(basis, 4, RoundingMode.HALF_UP);
        }
        return BigDecimal.ZERO;
    }

    private static BigDecimal safe(BigDecimal value) {
        return value != null ? value : BigDecimal.ZERO;
    }
}
