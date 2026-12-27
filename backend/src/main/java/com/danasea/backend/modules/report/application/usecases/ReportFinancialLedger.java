package com.danasea.backend.modules.report.application.usecases;

import com.danasea.backend.modules.order.domain.models.PaymentStatus;
import com.danasea.backend.modules.order.domain.models.RefundStatus;
import com.danasea.backend.modules.report.application.ports.PaymentRecord;
import com.danasea.backend.modules.report.application.ports.RefundRecord;
import com.danasea.backend.modules.report.application.ports.ReportDataPort;
import com.danasea.backend.modules.report.application.ports.SubOrderRecord;
import com.danasea.backend.modules.report.domain.models.TimeRange;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/** Cash and commission events; negative adjustments stay in the period of the refund. */
final class ReportFinancialLedger {
    record Entry(
            UUID subOrderId,
            UUID vendorId,
            OffsetDateTime occurredAt,
            BigDecimal gmv,
            BigDecimal discount,
            BigDecimal cash,
            BigDecimal refunds,
            BigDecimal commission,
            boolean payment,
            BigDecimal payout,
            BigDecimal vendorDiscount,
            BigDecimal flashSaleSubsidy,
            BigDecimal platformVoucherSubsidy,
            BigDecimal compensationVoucher,
            BigDecimal platformSubsidy,
            BigDecimal netPlatformRevenue) {
        public Entry(
                UUID subOrderId,
                UUID vendorId,
                OffsetDateTime occurredAt,
                BigDecimal gmv,
                BigDecimal discount,
                BigDecimal cash,
                BigDecimal refunds,
                BigDecimal commission,
                boolean payment) {
            this(
                    subOrderId,
                    vendorId,
                    occurredAt,
                    gmv,
                    discount,
                    cash,
                    refunds,
                    commission,
                    payment,
                    payment ? cash.subtract(commission) : commission.subtract(refunds));
        }

        public Entry(
                UUID subOrderId,
                UUID vendorId,
                OffsetDateTime occurredAt,
                BigDecimal gmv,
                BigDecimal discount,
                BigDecimal cash,
                BigDecimal refunds,
                BigDecimal commission,
                boolean payment,
                BigDecimal payout) {
            this(
                    subOrderId,
                    vendorId,
                    occurredAt,
                    gmv,
                    discount,
                    cash,
                    refunds,
                    commission,
                    payment,
                    payout,
                    BigDecimal.ZERO,
                    BigDecimal.ZERO,
                    BigDecimal.ZERO,
                    BigDecimal.ZERO,
                    BigDecimal.ZERO,
                    commission);
        }
    }

    private record IncentiveBreakdown(
            BigDecimal vendorDiscount,
            BigDecimal flashSaleSubsidy,
            BigDecimal platformVoucherSubsidy,
            BigDecimal compensationVoucher) {
        BigDecimal platformSubsidy() {
            return flashSaleSubsidy.add(platformVoucherSubsidy);
        }
    }

    private record RefundStepAdjustments(
            BigDecimal commissionReversal,
            BigDecimal payoutReversal,
            BigDecimal vendorDiscountReversal,
            BigDecimal flashSaleSubsidyReversal,
            BigDecimal platformVoucherSubsidyReversal,
            BigDecimal compensationVoucherReversal,
            BigDecimal platformSubsidyReversal,
            BigDecimal netPlatformRevenueReversal) {}

    private ReportFinancialLedger() {}

    static List<Entry> load(ReportDataPort port, TimeRange range, UUID vendorId) {
        List<PaymentRecord> payments =
                port.findPayments(range).stream()
                        .filter(ReportFinancialLedger::isPaid)
                        .filter(p -> range.contains(p.paidAt()))
                        .toList();
        List<RefundRecord> refunds =
                port.findRefunds(range, vendorId).stream()
                        .filter(
                                r ->
                                        r.status() == RefundStatus.PROCESSED
                                                && range.contains(r.processedAt()))
                        .toList();
        Map<UUID, SubOrderRecord> orders = new HashMap<>();
        port.findSubOrdersByMasterOrderIds(
                        payments.stream().map(PaymentRecord::masterOrderId).distinct().toList())
                .forEach(o -> orders.put(o.id(), o));
        port.findSubOrdersByIds(refunds.stream().map(RefundRecord::subOrderId).distinct().toList())
                .forEach(o -> orders.put(o.id(), o));

        List<UUID> bookingItemIds =
                orders.values().stream()
                        .map(SubOrderRecord::bookingItemId)
                        .filter(Objects::nonNull)
                        .distinct()
                        .toList();
        Map<UUID, BigDecimal> rawFsMap =
                bookingItemIds.isEmpty()
                        ? Map.of()
                        : port.findFlashSaleSubsidiesByBookingItemIds(bookingItemIds);
        Map<UUID, BigDecimal> fsSubsidyByBookingItemId = rawFsMap != null ? rawFsMap : Map.of();

        List<UUID> masterOrderIds =
                orders.values().stream()
                        .map(SubOrderRecord::masterOrderId)
                        .filter(Objects::nonNull)
                        .distinct()
                        .toList();
        Set<UUID> rawCompMasters =
                masterOrderIds.isEmpty()
                        ? Set.of()
                        : port.findCompensationOrReplacementMasterOrderIds(masterOrderIds);
        Set<UUID> compMasterOrderIds = rawCompMasters != null ? rawCompMasters : Set.of();

        Map<UUID, IncentiveBreakdown> breakdowns = new HashMap<>();
        for (SubOrderRecord order : orders.values()) {
            breakdowns.put(
                    order.id(),
                    resolveIncentiveBreakdown(order, fsSubsidyByBookingItemId, compMasterOrderIds));
        }

        Map<UUID, List<SubOrderRecord>> byMaster =
                orders.values().stream()
                        .collect(Collectors.groupingBy(SubOrderRecord::masterOrderId));
        List<Entry> result = new ArrayList<>();
        for (PaymentRecord payment : payments) {
            List<SubOrderRecord> lines =
                    byMaster.getOrDefault(payment.masterOrderId(), List.of()).stream()
                            .sorted(Comparator.comparing(o -> o.id().toString()))
                            .toList();
            Map<UUID, BigDecimal> cashShares = allocate(safe(payment.amount()), lines);
            for (SubOrderRecord order : lines) {
                if (vendorId != null && !vendorId.equals(order.vendorId())) continue;
                BigDecimal gross = safe(order.subtotalAmount());
                BigDecimal cash = cashShares.getOrDefault(order.id(), BigDecimal.ZERO);
                BigDecimal comm = commission(order, BigDecimal.ZERO);
                BigDecimal vendorNet = effectiveVendorNetRevenue(order);
                BigDecimal payout = vendorNet.subtract(comm).max(BigDecimal.ZERO);
                IncentiveBreakdown inc = breakdowns.get(order.id());
                BigDecimal platformSub = inc.platformSubsidy();
                BigDecimal netPlatform = comm.subtract(platformSub);
                result.add(
                        new Entry(
                                order.id(),
                                order.vendorId(),
                                payment.paidAt(),
                                gross,
                                gross.subtract(cash),
                                cash,
                                BigDecimal.ZERO,
                                comm,
                                true,
                                payout,
                                inc.vendorDiscount(),
                                inc.flashSaleSubsidy(),
                                inc.platformVoucherSubsidy(),
                                inc.compensationVoucher(),
                                platformSub,
                                netPlatform));
            }
        }
        // Read the full refund history for each affected line to reverse rounded amounts once.
        Map<UUID, List<RefundRecord>> history =
                port
                        .findRefundsBySubOrderIds(
                                refunds.stream().map(RefundRecord::subOrderId).distinct().toList())
                        .stream()
                        .filter(
                                r ->
                                        r.status() == RefundStatus.PROCESSED
                                                && r.processedAt() != null)
                        .collect(Collectors.groupingBy(RefundRecord::subOrderId));
        Map<UUID, RefundStepAdjustments> refundAdjustments = new HashMap<>();
        for (Map.Entry<UUID, List<RefundRecord>> group : history.entrySet()) {
            SubOrderRecord order = orders.get(group.getKey());
            if (order == null) continue;
            IncentiveBreakdown inc = breakdowns.get(order.id());
            BigDecimal vendorNet = effectiveVendorNetRevenue(order);
            BigDecimal cash = effectiveCashPayable(order);
            BigDecimal cumulative = BigDecimal.ZERO;
            for (RefundRecord refund :
                    group.getValue().stream()
                            .sorted(
                                    Comparator.comparing(RefundRecord::processedAt)
                                            .thenComparing(r -> r.id().toString()))
                            .toList()) {
                BigDecimal beforeVendorNet = remainingAfterRefund(vendorNet, cumulative, cash);
                BigDecimal beforeComm = commission(order, cumulative);
                BigDecimal beforeVd = remainingAfterRefund(inc.vendorDiscount(), cumulative, cash);
                BigDecimal beforeFs = remainingAfterRefund(inc.flashSaleSubsidy(), cumulative, cash);
                BigDecimal beforePv =
                        remainingAfterRefund(inc.platformVoucherSubsidy(), cumulative, cash);
                BigDecimal beforeComp =
                        remainingAfterRefund(inc.compensationVoucher(), cumulative, cash);

                cumulative = cumulative.add(safe(refund.amount()));

                BigDecimal afterVendorNet = remainingAfterRefund(vendorNet, cumulative, cash);
                BigDecimal afterComm = commission(order, cumulative);
                BigDecimal afterVd = remainingAfterRefund(inc.vendorDiscount(), cumulative, cash);
                BigDecimal afterFs = remainingAfterRefund(inc.flashSaleSubsidy(), cumulative, cash);
                BigDecimal afterPv =
                        remainingAfterRefund(inc.platformVoucherSubsidy(), cumulative, cash);
                BigDecimal afterComp =
                        remainingAfterRefund(inc.compensationVoucher(), cumulative, cash);

                BigDecimal commReversal = beforeComm.subtract(afterComm);
                BigDecimal vendorNetReversal = beforeVendorNet.subtract(afterVendorNet);
                BigDecimal payoutReversal = vendorNetReversal.subtract(commReversal);
                BigDecimal vdReversal = beforeVd.subtract(afterVd);
                BigDecimal fsReversal = beforeFs.subtract(afterFs);
                BigDecimal pvReversal = beforePv.subtract(afterPv);
                BigDecimal compReversal = beforeComp.subtract(afterComp);
                BigDecimal platformSubReversal = fsReversal.add(pvReversal);
                BigDecimal netPlatformReversal = commReversal.subtract(platformSubReversal);

                refundAdjustments.put(
                        refund.id(),
                        new RefundStepAdjustments(
                                commReversal,
                                payoutReversal,
                                vdReversal,
                                fsReversal,
                                pvReversal,
                                compReversal,
                                platformSubReversal,
                                netPlatformReversal));
            }
        }
        for (RefundRecord refund : refunds) {
            SubOrderRecord order = orders.get(refund.subOrderId());
            if (order == null || (vendorId != null && !vendorId.equals(order.vendorId()))) continue;
            RefundStepAdjustments adj = refundAdjustments.get(refund.id());
            BigDecimal commReversal = adj != null ? adj.commissionReversal() : BigDecimal.ZERO;
            BigDecimal payoutReversal = adj != null ? adj.payoutReversal() : BigDecimal.ZERO;
            BigDecimal vdReversal = adj != null ? adj.vendorDiscountReversal() : BigDecimal.ZERO;
            BigDecimal fsReversal = adj != null ? adj.flashSaleSubsidyReversal() : BigDecimal.ZERO;
            BigDecimal pvReversal =
                    adj != null ? adj.platformVoucherSubsidyReversal() : BigDecimal.ZERO;
            BigDecimal compReversal =
                    adj != null ? adj.compensationVoucherReversal() : BigDecimal.ZERO;
            BigDecimal platformSubReversal =
                    adj != null ? adj.platformSubsidyReversal() : BigDecimal.ZERO;
            BigDecimal netPlatformReversal =
                    adj != null ? adj.netPlatformRevenueReversal() : BigDecimal.ZERO;
            result.add(
                    new Entry(
                            order.id(),
                            order.vendorId(),
                            refund.processedAt(),
                            BigDecimal.ZERO,
                            BigDecimal.ZERO,
                            BigDecimal.ZERO,
                            safe(refund.amount()),
                            commReversal.negate(),
                            false,
                            payoutReversal.negate(),
                            vdReversal.negate(),
                            fsReversal.negate(),
                            pvReversal.negate(),
                            compReversal.negate(),
                            platformSubReversal.negate(),
                            netPlatformReversal.negate()));
        }
        return result;
    }

    private static IncentiveBreakdown resolveIncentiveBreakdown(
            SubOrderRecord order, Map<UUID, BigDecimal> fsMap, Set<UUID> compMasterIds) {
        BigDecimal vendorDiscount = safe(order.vendorDiscountAmount()).max(BigDecimal.ZERO);
        if (order.flashSaleSubsidyAmount() != null
                || order.platformVoucherDiscountAmount() != null
                || order.compensationVoucherDiscountAmount() != null) {
            return new IncentiveBreakdown(
                    vendorDiscount,
                    safe(order.flashSaleSubsidyAmount()).max(BigDecimal.ZERO),
                    safe(order.platformVoucherDiscountAmount()).max(BigDecimal.ZERO),
                    safe(order.compensationVoucherDiscountAmount()).max(BigDecimal.ZERO));
        }
        BigDecimal totalPlatformDisc = safe(order.platformDiscountAmount()).max(BigDecimal.ZERO);
        BigDecimal rawFs =
                order.bookingItemId() != null
                        ? safe(fsMap.get(order.bookingItemId())).max(BigDecimal.ZERO)
                        : BigDecimal.ZERO;
        BigDecimal fs = totalPlatformDisc.min(rawFs).max(BigDecimal.ZERO);
        BigDecimal rem = totalPlatformDisc.subtract(fs).max(BigDecimal.ZERO);
        boolean isComp =
                order.masterOrderId() != null && compMasterIds.contains(order.masterOrderId());
        BigDecimal comp = isComp ? rem : BigDecimal.ZERO;
        BigDecimal pv = isComp ? BigDecimal.ZERO : rem;
        return new IncentiveBreakdown(vendorDiscount, fs, pv, comp);
    }

    private static BigDecimal remainingAfterRefund(
            BigDecimal total, BigDecimal cumulativeRefund, BigDecimal cash) {
        BigDecimal safeTotal = safe(total).max(BigDecimal.ZERO);
        BigDecimal safeCum = safe(cumulativeRefund).max(BigDecimal.ZERO);
        BigDecimal reversed =
                cash.signum() > 0
                        ? safeTotal.multiply(safeCum).divide(cash, 2, RoundingMode.HALF_UP)
                        : safeCum;
        return safeTotal.subtract(reversed).max(BigDecimal.ZERO);
    }

    private static boolean isPaid(PaymentRecord p) {
        return p.status() == PaymentStatus.SUCCESS || p.status() == PaymentStatus.REFUNDED;
    }

    private static BigDecimal safe(BigDecimal value) {
        return value == null ? BigDecimal.ZERO : value;
    }

    private static BigDecimal effectiveCashPayable(SubOrderRecord o) {
        if (o.finalAmount() != null && o.finalAmount().signum() > 0) {
            return o.finalAmount();
        }
        BigDecimal gross = safe(o.subtotalAmount());
        if (gross.signum() > 0) {
            BigDecimal net = gross.subtract(safe(o.vendorDiscountAmount())).subtract(safe(o.platformDiscountAmount()));
            if (net.signum() > 0) {
                return net;
            }
        }
        return safe(o.finalAmount());
    }

    private static BigDecimal effectiveCommissionBasis(SubOrderRecord o) {
        if (o.commissionBasisAmount() != null && o.commissionBasisAmount().signum() > 0) {
            return o.commissionBasisAmount();
        }
        BigDecimal gross = safe(o.subtotalAmount());
        if (gross.signum() > 0) {
            BigDecimal net = gross.subtract(safe(o.vendorDiscountAmount()));
            if (net.signum() > 0) {
                return net;
            }
        }
        return safe(o.commissionBasisAmount());
    }

    private static BigDecimal effectiveVendorNetRevenue(SubOrderRecord o) {
        BigDecimal basis = effectiveCommissionBasis(o);
        if (o.subtotalAmount() == null) return basis;
        BigDecimal netAfterVendorDiscount = safe(o.subtotalAmount()).subtract(safe(o.vendorDiscountAmount())).max(BigDecimal.ZERO);
        return basis.min(netAfterVendorDiscount);
    }

    private static BigDecimal commission(SubOrderRecord order, BigDecimal refundedCash) {
        BigDecimal basis = effectiveCommissionBasis(order);
        BigDecimal cash = effectiveCashPayable(order);
        BigDecimal reversedBasis = cash.signum() > 0
                ? basis.multiply(safe(refundedCash)).divide(cash, 2, RoundingMode.HALF_UP)
                : safe(refundedCash);
        BigDecimal remaining = basis.subtract(reversedBasis).max(BigDecimal.ZERO);
        if (order.commissionRate() != null) {
            return remaining.multiply(order.commissionRate()).setScale(2, RoundingMode.HALF_UP);
        }
        BigDecimal gross = effectiveCommissionBasis(order);
        return gross.signum() == 0
                ? BigDecimal.ZERO
                : safe(order.commissionAmount())
                        .multiply(remaining)
                        .divide(gross, 2, RoundingMode.HALF_UP);
    }

    // Largest remainder allocation preserves the exact cash total, including at cent boundaries.
    private static Map<UUID, BigDecimal> allocate(BigDecimal total, List<SubOrderRecord> orders) {
        BigDecimal weight =
                orders.stream()
                        .map(ReportFinancialLedger::effectiveCashPayable)
                        .reduce(BigDecimal.ZERO, BigDecimal::add);
        if (weight.signum() <= 0) return Map.of();
        Map<UUID, BigDecimal> amounts = new HashMap<>();
        Map<UUID, BigDecimal> remainders = new HashMap<>();
        BigDecimal allocated = BigDecimal.ZERO;
        for (SubOrderRecord order : orders) {
            BigDecimal exact =
                    total.multiply(effectiveCashPayable(order))
                            .divide(weight, 12, RoundingMode.HALF_UP);
            BigDecimal rounded = exact.setScale(2, RoundingMode.DOWN);
            amounts.put(order.id(), rounded);
            remainders.put(order.id(), exact.subtract(rounded));
            allocated = allocated.add(rounded);
        }
        int cents = total.subtract(allocated).movePointRight(2).intValueExact();
        List<SubOrderRecord> ranked =
                orders.stream()
                        .sorted(
                                Comparator.<SubOrderRecord, BigDecimal>comparing(
                                                o -> remainders.get(o.id()))
                                        .reversed()
                                        .thenComparing(o -> o.id().toString()))
                        .toList();
        for (int i = 0; i < cents; i++) {
            UUID id = ranked.get(i % ranked.size()).id();
            amounts.put(id, amounts.get(id).add(new BigDecimal("0.01")));
        }
        return amounts;
    }
}
