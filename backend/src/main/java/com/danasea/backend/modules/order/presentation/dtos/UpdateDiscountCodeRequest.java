package com.danasea.backend.modules.order.presentation.dtos;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Positive;

public record UpdateDiscountCodeRequest(
        @DecimalMin(value = "0.01", message = "{validation.discount_value_positive}")
        BigDecimal discountValue,

        @DecimalMin(value = "0.00", message = "{validation.discount_min_nonnegative}")
        BigDecimal minOrderAmount,

        @DecimalMin(value = "0.01", message = "{validation.discount_cap_positive}")
        BigDecimal maxDiscountAmount,

        @Positive(message = "{validation.discount_uses_positive}")
        Integer maxUses,

        @Positive(message = "{validation.discount_user_uses_positive}")
        Integer maxUsesPerUser,

        OffsetDateTime validFrom,

        OffsetDateTime validTo,

        Boolean isActive,

        Boolean clearMinOrderAmount,

        Boolean clearMaxDiscountAmount,

        Boolean clearMaxUsesPerUser,

        @DecimalMin(value = "0.01", message = "{validation.discount_budget_positive}")
        BigDecimal totalBudget,

        Boolean clearTotalBudget
) {
    public UpdateDiscountCodeRequest(
            BigDecimal discountValue,
            BigDecimal minOrderAmount,
            BigDecimal maxDiscountAmount,
            Integer maxUses,
            Integer maxUsesPerUser,
            OffsetDateTime validFrom,
            OffsetDateTime validTo,
            Boolean isActive
    ) {
        this(discountValue, minOrderAmount, maxDiscountAmount, maxUses, maxUsesPerUser,
                validFrom, validTo, isActive, null, null, null, null, null);
    }

    public UpdateDiscountCodeRequest(
            BigDecimal discountValue,
            BigDecimal minOrderAmount,
            BigDecimal maxDiscountAmount,
            Integer maxUses,
            Integer maxUsesPerUser,
            OffsetDateTime validFrom,
            OffsetDateTime validTo,
            Boolean isActive,
            Boolean clearMinOrderAmount,
            Boolean clearMaxDiscountAmount,
            Boolean clearMaxUsesPerUser
    ) {
        this(discountValue, minOrderAmount, maxDiscountAmount, maxUses, maxUsesPerUser,
                validFrom, validTo, isActive, clearMinOrderAmount, clearMaxDiscountAmount, clearMaxUsesPerUser, null, null);
    }
}
