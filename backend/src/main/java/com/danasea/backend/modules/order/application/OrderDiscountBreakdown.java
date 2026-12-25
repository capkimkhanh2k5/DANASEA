package com.danasea.backend.modules.order.application;

import com.danasea.backend.modules.order.domain.models.MasterOrder;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.DiscountRedemptionJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaDiscountRedemptionRepository;
import java.math.BigDecimal;
import java.util.Objects;
import java.util.UUID;

public final class OrderDiscountBreakdown {

    public record Breakdown(BigDecimal flashSaleDiscountAmount, BigDecimal voucherDiscountAmount) {}

    private OrderDiscountBreakdown() {}

    public static Breakdown resolve(
            UUID orderId,
            UUID discountCodeId,
            BigDecimal discountAmount,
            JpaDiscountRedemptionRepository redemptions) {
        BigDecimal total = discountAmount != null ? discountAmount : BigDecimal.ZERO;
        if (discountCodeId == null) {
            return new Breakdown(total.max(BigDecimal.ZERO), BigDecimal.ZERO);
        }
        BigDecimal voucher = null;
        if (redemptions != null && orderId != null) {
            var list = redemptions.findByMasterOrderId(orderId);
            if (list != null && !list.isEmpty()) {
                voucher = list.stream()
                        .map(DiscountRedemptionJpaEntity::getAmountDeducted)
                        .filter(Objects::nonNull)
                        .reduce(BigDecimal.ZERO, BigDecimal::add);
            }
        }
        if (voucher == null) {
            voucher = total;
        }
        return new Breakdown(total.subtract(voucher).max(BigDecimal.ZERO), voucher);
    }

    public static void applyTo(MasterOrder order, JpaDiscountRedemptionRepository redemptions) {
        if (order == null) {
            return;
        }
        Breakdown breakdown = resolve(order.getId(), order.getDiscountCodeId(), order.getDiscountAmount(), redemptions);
        order.setFlashSaleDiscountAmount(breakdown.flashSaleDiscountAmount());
        order.setVoucherDiscountAmount(breakdown.voucherDiscountAmount());
    }
}
