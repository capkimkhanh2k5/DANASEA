package com.danasea.backend.modules.report.application.usecases;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;
import com.danasea.backend.modules.order.domain.models.*;
import com.danasea.backend.modules.report.application.ports.*;
import com.danasea.backend.modules.report.domain.models.TimeRange;
import java.math.BigDecimal;
import java.time.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class FlashSaleReportLedgerTest {
    final UUID master=UUID.randomUUID(),vendor=UUID.randomUUID();
    final OffsetDateTime paid=OffsetDateTime.parse("2026-10-25T10:00:00+07:00");
    final TimeRange range=TimeRange.of(paid.toLocalDate(),paid.toLocalDate());
    static BigDecimal n(String s) { return new BigDecimal(s); }
    SubOrderRecord order(String original,String cash,String commission,String funding,String basis) {
        return new SubOrderRecord(UUID.randomUUID(),master,vendor,UUID.randomUUID(),UUID.randomUUID(),1,
                n(original),n(original),n("0.10"),n(commission),n(basis).subtract(n(commission)),SubOrderStatus.COMPLETED,
                paid,paid,null,n(cash),n(funding),n(basis));
    }
    RefundRecord refund(SubOrderRecord order,String amount,int minute) {
        return new RefundRecord(UUID.randomUUID(),order.id(),UUID.randomUUID(),n(amount),null,RefundReason.CUSTOMER_CANCEL,
                RefundStatus.PROCESSED,paid.plusMinutes(minute),paid.plusMinutes(minute));
    }
    List<ReportFinancialLedger.Entry> ledger(List<SubOrderRecord> lines,String cash,List<RefundRecord> refunds) {
        var port=mock(ReportDataPort.class);
        when(port.findPayments(range)).thenReturn(List.of(new PaymentRecord(UUID.randomUUID(),master,n(cash),PaymentStatus.SUCCESS,PaymentProvider.SEPAY,paid,paid,paid)));
        when(port.findRefunds(range,vendor)).thenReturn(refunds);
        when(port.findSubOrdersByMasterOrderIds(anyList())).thenReturn(lines);
        when(port.findSubOrdersByIds(anyList())).thenReturn(lines);
        when(port.findRefundsBySubOrderIds(anyList())).thenReturn(refunds);
        return ReportFinancialLedger.load(port,range,vendor);
    }
    BigDecimal payout(List<ReportFinancialLedger.Entry> entries) { return entries.stream().map(ReportFinancialLedger.Entry::payout).reduce(BigDecimal.ZERO,BigDecimal::add); }
    BigDecimal commission(List<ReportFinancialLedger.Entry> entries) { return entries.stream().map(ReportFinancialLedger.Entry::commission).reduce(BigDecimal.ZERO,BigDecimal::add); }
    @Test void platformFundingPreservesVendorReceivableInReports() {
        var order=order("500000","470000","50000","30000","500000");
        var entries=ledger(List.of(order),"470000",List.of());
        assertThat(payout(entries)).isEqualByComparingTo("450000");
        assertThat(entries.get(0).platformSubsidy()).isEqualByComparingTo("30000");
        assertThat(entries.get(0).netPlatformRevenue()).isEqualByComparingTo("20000");
    }
    @Test void resolvesFlashSaleSubsidyAndCompensationVoucherAndPlatformLossAccurately() {
        UUID fsBookingItemId = UUID.randomUUID();
        UUID compMasterId = UUID.randomUUID();
        UUID promoMasterId = UUID.randomUUID();

        var fsWithComp = new SubOrderRecord(
                UUID.randomUUID(), compMasterId, vendor, UUID.randomUUID(), UUID.randomUUID(), 1,
                n("650000"), n("650000"), n("0.10"), n("65000"), n("585000"), SubOrderStatus.COMPLETED,
                paid, paid, null, n("537000"), n("113000"), n("650000"), BigDecimal.ZERO,
                fsBookingItemId, null, null, null);
        var platformLossPromo = new SubOrderRecord(
                UUID.randomUUID(), promoMasterId, vendor, UUID.randomUUID(), UUID.randomUUID(), 1,
                n("500000"), n("500000"), n("0.10"), n("50000"), n("450000"), SubOrderStatus.COMPLETED,
                paid, paid, null, n("420000"), n("80000"), n("500000"), BigDecimal.ZERO,
                null, null, null, null);

        var port = mock(ReportDataPort.class);
        when(port.findPayments(range)).thenReturn(List.of(
                new PaymentRecord(UUID.randomUUID(), compMasterId, n("537000"), PaymentStatus.SUCCESS, PaymentProvider.SEPAY, paid, paid, paid),
                new PaymentRecord(UUID.randomUUID(), promoMasterId, n("420000"), PaymentStatus.SUCCESS, PaymentProvider.SEPAY, paid, paid, paid)
        ));
        when(port.findRefunds(range, vendor)).thenReturn(List.of());
        when(port.findSubOrdersByMasterOrderIds(anyList())).thenReturn(List.of(fsWithComp, platformLossPromo));
        when(port.findSubOrdersByIds(anyList())).thenReturn(List.of());
        when(port.findRefundsBySubOrderIds(anyList())).thenReturn(List.of());
        when(port.findFlashSaleSubsidiesByBookingItemIds(anyList())).thenReturn(Map.of(fsBookingItemId, n("50000")));
        when(port.findCompensationOrReplacementMasterOrderIds(anyList())).thenReturn(Set.of(compMasterId));

        var entries = ReportFinancialLedger.load(port, range, vendor);
        var compEntry = entries.stream().filter(e -> e.subOrderId().equals(fsWithComp.id())).findFirst().orElseThrow();
        assertThat(compEntry.flashSaleSubsidy()).isEqualByComparingTo("50000");
        assertThat(compEntry.compensationVoucher()).isEqualByComparingTo("63000");
        assertThat(compEntry.platformVoucherSubsidy()).isEqualByComparingTo("0");
        assertThat(compEntry.platformSubsidy()).isEqualByComparingTo("50000");
        assertThat(compEntry.netPlatformRevenue()).isEqualByComparingTo("15000");
        assertThat(compEntry.payout().add(compEntry.netPlatformRevenue()).subtract(compEntry.compensationVoucher()))
                .isEqualByComparingTo(compEntry.cash());

        var lossEntry = entries.stream().filter(e -> e.subOrderId().equals(platformLossPromo.id())).findFirst().orElseThrow();
        assertThat(lossEntry.flashSaleSubsidy()).isEqualByComparingTo("0");
        assertThat(lossEntry.platformVoucherSubsidy()).isEqualByComparingTo("80000");
        assertThat(lossEntry.platformSubsidy()).isEqualByComparingTo("80000");
        assertThat(lossEntry.netPlatformRevenue()).isEqualByComparingTo("-30000");
        assertThat(lossEntry.payout().add(lossEntry.netPlatformRevenue())).isEqualByComparingTo(lossEntry.cash());
    }
    @Test void fullCustomerCashRefundReversesAllCommissionAndPayout() {
        var order=order("500000","470000","50000","30000","500000");
        var entries=ledger(List.of(order),"470000",List.of(refund(order,"470000",1)));
        assertThat(commission(entries)).isEqualByComparingTo("0"); assertThat(payout(entries)).isEqualByComparingTo("0");
        assertThat(entries.stream().map(ReportFinancialLedger.Entry::platformSubsidy).reduce(BigDecimal.ZERO, BigDecimal::add)).isEqualByComparingTo("0");
        assertThat(entries.stream().map(ReportFinancialLedger.Entry::netPlatformRevenue).reduce(BigDecimal.ZERO, BigDecimal::add)).isEqualByComparingTo("0");
    }
    @Test void partialCustomerCashRefundReversesFundingProportionately() {
        var order=order("500000","470000","50000","30000","500000");
        var entries=ledger(List.of(order),"470000",List.of(refund(order,"235000",1)));
        assertThat(commission(entries)).isEqualByComparingTo("25000"); assertThat(payout(entries)).isEqualByComparingTo("225000");
        assertThat(entries.stream().map(ReportFinancialLedger.Entry::platformSubsidy).reduce(BigDecimal.ZERO, BigDecimal::add)).isEqualByComparingTo("15000");
        assertThat(entries.stream().map(ReportFinancialLedger.Entry::netPlatformRevenue).reduce(BigDecimal.ZERO, BigDecimal::add)).isEqualByComparingTo("10000");
    }
    @Test void mixedItemsUseTheirActualFinalAmountsForCashAllocation() {
        var offer=order("500000","470000","50000","30000","500000"); var regular=order("500000","500000","50000","0","500000");
        var entries=ledger(List.of(offer,regular),"970000",List.of());
        assertThat(entries.stream().filter(e->e.subOrderId().equals(offer.id())).findFirst().orElseThrow().cash()).isEqualByComparingTo("470000");
        assertThat(payout(entries)).isEqualByComparingTo("900000");
    }
    @Test void existingVendorDiscountUsesItsStoredCommissionBasis() {
        var order=order("500000","450000","45000","0","450000");
        assertThat(payout(ledger(List.of(order),"450000",List.of()))).isEqualByComparingTo("405000");
    }
    @Test void cumulativeCentRefundsLeaveNoResidualCommissionOrFunding() {
        var order=order("0.04","0.03","0.01","0.01","0.04");
        var entries=ledger(List.of(order),"0.03",List.of(refund(order,"0.01",1),refund(order,"0.01",2),refund(order,"0.01",3)));
        assertThat(commission(entries)).isEqualByComparingTo("0"); assertThat(payout(entries)).isEqualByComparingTo("0");
        assertThat(entries.stream().map(ReportFinancialLedger.Entry::platformSubsidy).reduce(BigDecimal.ZERO, BigDecimal::add)).isEqualByComparingTo("0");
        assertThat(entries.stream().map(ReportFinancialLedger.Entry::netPlatformRevenue).reduce(BigDecimal.ZERO, BigDecimal::add)).isEqualByComparingTo("0");
    }
    @Test void stackedFlashSaleAndVendorVoucherReconcilesK2PayoutAndPartialRefund() {
        // K2 stacked: original=650k, platformSubsidy=50k, vendorDiscount=150k, customerCash=450k, basis=650k, commission=65k, payout=435k
        var stacked = new SubOrderRecord(
                UUID.randomUUID(), master, vendor, UUID.randomUUID(), UUID.randomUUID(), 1,
                n("650000"), n("650000"), n("0.10"), n("65000"), n("435000"), SubOrderStatus.COMPLETED,
                paid, paid, null, n("450000"), n("50000"), n("650000"), n("150000")
        );
        var paidEntries = ledger(List.of(stacked), "450000", List.of());
        assertThat(commission(paidEntries)).isEqualByComparingTo("65000");
        assertThat(payout(paidEntries)).isEqualByComparingTo("435000");
        assertThat(paidEntries.get(0).vendorDiscount()).isEqualByComparingTo("150000");
        assertThat(paidEntries.get(0).platformSubsidy()).isEqualByComparingTo("50000");
        assertThat(paidEntries.get(0).netPlatformRevenue()).isEqualByComparingTo("15000");

        var partialEntries = ledger(List.of(stacked), "450000", List.of(refund(stacked, "225000", 1)));
        assertThat(commission(partialEntries)).isEqualByComparingTo("32500");
        assertThat(payout(partialEntries)).isEqualByComparingTo("217500");
        assertThat(partialEntries.stream().map(ReportFinancialLedger.Entry::netPlatformRevenue).reduce(BigDecimal.ZERO, BigDecimal::add)).isEqualByComparingTo("7500");

        var fullRefundEntries = ledger(List.of(stacked), "450000", List.of(refund(stacked, "450000", 1)));
        assertThat(commission(fullRefundEntries)).isEqualByComparingTo("0");
        assertThat(payout(fullRefundEntries)).isEqualByComparingTo("0");
        assertThat(fullRefundEntries.stream().map(ReportFinancialLedger.Entry::netPlatformRevenue).reduce(BigDecimal.ZERO, BigDecimal::add)).isEqualByComparingTo("0");
    }
}
