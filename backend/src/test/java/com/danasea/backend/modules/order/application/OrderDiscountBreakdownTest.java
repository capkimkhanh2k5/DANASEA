package com.danasea.backend.modules.order.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.danasea.backend.modules.order.domain.models.MasterOrder;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.DiscountRedemptionJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaDiscountRedemptionRepository;
import java.math.BigDecimal;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class OrderDiscountBreakdownTest {

    @Test
    @DisplayName("resolve handles Flash Sale only, voucher only, combined Flash Sale + voucher, negative/over-deducted clamps, and missing repo")
    void resolveCoversAllCases() {
        UUID orderId = UUID.randomUUID();
        UUID codeId = UUID.randomUUID();
        JpaDiscountRedemptionRepository redemptions = mock(JpaDiscountRedemptionRepository.class);

        // 1. No voucher applied -> entire discount goes to flashSaleDiscountAmount
        var flashOnly = OrderDiscountBreakdown.resolve(orderId, null, new BigDecimal("50000.00"), redemptions);
        assertThat(flashOnly.flashSaleDiscountAmount()).isEqualByComparingTo("50000.00");
        assertThat(flashOnly.voucherDiscountAmount()).isEqualByComparingTo("0");
        verifyNoInteractions(redemptions);

        // 2. No voucher + negative/null discount -> clamped to zero
        var negativeTotal = OrderDiscountBreakdown.resolve(orderId, null, new BigDecimal("-100.00"), redemptions);
        assertThat(negativeTotal.flashSaleDiscountAmount()).isEqualByComparingTo("0");
        assertThat(negativeTotal.voucherDiscountAmount()).isEqualByComparingTo("0");

        var nullTotal = OrderDiscountBreakdown.resolve(orderId, null, null, null);
        assertThat(nullTotal.flashSaleDiscountAmount()).isEqualByComparingTo("0");
        assertThat(nullTotal.voucherDiscountAmount()).isEqualByComparingTo("0");

        // 3. Combined Flash Sale (50k) + Voucher (150k) = 200k total
        var redemptionA = new DiscountRedemptionJpaEntity();
        redemptionA.setAmountDeducted(new BigDecimal("100000.00"));
        var redemptionB = new DiscountRedemptionJpaEntity();
        redemptionB.setAmountDeducted(new BigDecimal("50000.00"));
        var redemptionNullAmount = new DiscountRedemptionJpaEntity();
        when(redemptions.findByMasterOrderId(orderId))
                .thenReturn(List.of(redemptionA, redemptionB, redemptionNullAmount));

        var mixed = OrderDiscountBreakdown.resolve(orderId, codeId, new BigDecimal("200000.00"), redemptions);
        assertThat(mixed.flashSaleDiscountAmount()).isEqualByComparingTo("50000.00");
        assertThat(mixed.voucherDiscountAmount()).isEqualByComparingTo("150000.00");

        // 4. Voucher only -> flashSale=0, voucher=50k
        var voucherRedemption = new DiscountRedemptionJpaEntity();
        voucherRedemption.setAmountDeducted(new BigDecimal("50000.00"));
        when(redemptions.findByMasterOrderId(orderId)).thenReturn(List.of(voucherRedemption));
        var voucherOnly = OrderDiscountBreakdown.resolve(orderId, codeId, new BigDecimal("50000.00"), redemptions);
        assertThat(voucherOnly.flashSaleDiscountAmount()).isEqualByComparingTo("0.00");
        assertThat(voucherOnly.voucherDiscountAmount()).isEqualByComparingTo("50000.00");

        // 5. Fallback when redemption repo returns empty or is null
        when(redemptions.findByMasterOrderId(orderId)).thenReturn(Collections.emptyList());
        var emptyFallback = OrderDiscountBreakdown.resolve(orderId, codeId, new BigDecimal("30000.00"), redemptions);
        assertThat(emptyFallback.flashSaleDiscountAmount()).isEqualByComparingTo("0.00");
        assertThat(emptyFallback.voucherDiscountAmount()).isEqualByComparingTo("30000.00");

        var nullRepoFallback = OrderDiscountBreakdown.resolve(orderId, codeId, new BigDecimal("30000.00"), null);
        assertThat(nullRepoFallback.flashSaleDiscountAmount()).isEqualByComparingTo("0.00");
        assertThat(nullRepoFallback.voucherDiscountAmount()).isEqualByComparingTo("30000.00");

        // 6. Clamps Flash Sale to 0 if recorded redemption exceeds discountAmount
        var overRedemption = new DiscountRedemptionJpaEntity();
        overRedemption.setAmountDeducted(new BigDecimal("90000.00"));
        when(redemptions.findByMasterOrderId(orderId)).thenReturn(List.of(overRedemption));
        var clamped = OrderDiscountBreakdown.resolve(orderId, codeId, new BigDecimal("70000.00"), redemptions);
        assertThat(clamped.flashSaleDiscountAmount()).isEqualByComparingTo("0");
        assertThat(clamped.voucherDiscountAmount()).isEqualByComparingTo("90000.00");
    }

    @Test
    @DisplayName("applyTo handles null order safely and populates MasterOrder breakdown fields")
    void applyToUpdatesMasterOrderAndIgnoresNull() {
        OrderDiscountBreakdown.applyTo(null, null);

        UUID orderId = UUID.randomUUID();
        UUID codeId = UUID.randomUUID();
        JpaDiscountRedemptionRepository redemptions = mock(JpaDiscountRedemptionRepository.class);
        var redemption = new DiscountRedemptionJpaEntity();
        redemption.setAmountDeducted(new BigDecimal("40000.00"));
        when(redemptions.findByMasterOrderId(orderId)).thenReturn(List.of(redemption));

        MasterOrder order = new MasterOrder();
        order.setId(orderId);
        order.setDiscountCodeId(codeId);
        order.setDiscountAmount(new BigDecimal("90000.00"));

        OrderDiscountBreakdown.applyTo(order, redemptions);
        assertThat(order.getFlashSaleDiscountAmount()).isEqualByComparingTo("50000.00");
        assertThat(order.getVoucherDiscountAmount()).isEqualByComparingTo("40000.00");
    }
}
