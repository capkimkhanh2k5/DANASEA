package com.danasea.backend.modules.order.application;

import com.danasea.backend.modules.order.domain.exceptions.InvalidDiscountException;
import com.danasea.backend.modules.order.domain.models.DiscountScope;
import com.danasea.backend.modules.order.domain.models.DiscountSponsorType;
import com.danasea.backend.modules.order.domain.models.DiscountType;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.DiscountCodeJpaEntity;
import com.danasea.backend.modules.order.presentation.dtos.UpdateDiscountCodeRequest;

import java.math.BigDecimal;

public final class DiscountCodeRules {
    private DiscountCodeRules() { }

    public static void applyUpdates(DiscountCodeJpaEntity entity, UpdateDiscountCodeRequest request) {
        if (request.discountValue() != null) {
            entity.setDiscountValue(request.discountValue());
        }
        if (request.minOrderAmount() != null) {
            entity.setMinOrderAmount(request.minOrderAmount());
        } else if (Boolean.TRUE.equals(request.clearMinOrderAmount())) {
            entity.setMinOrderAmount(null);
        }
        if (request.maxDiscountAmount() != null) {
            entity.setMaxDiscountAmount(request.maxDiscountAmount());
        } else if (Boolean.TRUE.equals(request.clearMaxDiscountAmount())) {
            entity.setMaxDiscountAmount(null);
        }
        if (request.maxUses() != null) {
            if (entity.getUsedCount() != null && request.maxUses() < entity.getUsedCount()) {
                throw new InvalidDiscountException("MAX_USES_LESS_THAN_USED",
                        "Maximum uses cannot be less than reserved or consumed uses.");
            }
            entity.setMaxUses(request.maxUses());
        }
        if (request.maxUsesPerUser() != null) {
            entity.setMaxUsesPerUser(request.maxUsesPerUser());
        } else if (Boolean.TRUE.equals(request.clearMaxUsesPerUser())) {
            entity.setMaxUsesPerUser(null);
        }
        if (request.validFrom() != null) {
            entity.setValidFrom(request.validFrom());
        }
        if (request.validTo() != null) {
            entity.setValidTo(request.validTo());
        }
        if (request.isActive() != null) {
            entity.setIsActive(request.isActive());
        }
    }

    public static void validate(DiscountCodeJpaEntity code) {
        if (code.getReplacementSubOrderId() != null
                && (code.getRecipientCustomerId() == null || !Integer.valueOf(1).equals(code.getMaxUses())
                    || !Integer.valueOf(1).equals(code.getMaxUsesPerUser())
                    || code.getDiscountType() != DiscountType.FIXED || code.getScope() != DiscountScope.PLATFORM
                    || code.getSponsorType() != DiscountSponsorType.PLATFORM)) {
            invalid("INVALID_DISCOUNT", "Replacement vouchers must remain personal, single-use platform fixed discounts.");
        }
        if (code.getScope() == null || code.getDiscountType() == null || code.getDiscountValue() == null
                || code.getDiscountValue().signum() <= 0) {
            invalid("INVALID_DISCOUNT", "Discount scope, type, and a positive value are required.");
        }
        if (code.getDiscountType() == DiscountType.PERCENTAGE
                && code.getDiscountValue().compareTo(BigDecimal.valueOf(100)) > 0) {
            invalid("DISCOUNT_PERCENTAGE_INVALID", "Percentage discount cannot exceed 100.");
        }
        if (code.getDiscountType() == DiscountType.PERCENTAGE
                && code.getDiscountValue().compareTo(BigDecimal.valueOf(100)) == 0
                && code.getMaxDiscountAmount() == null) {
            invalid("DISCOUNT_PERCENTAGE_CAP_REQUIRED", "100% percentage discounts require a maximum discount cap.");
        }
        if (code.getValidFrom() != null && code.getValidTo() != null
                && !code.getValidTo().isAfter(code.getValidFrom())) {
            invalid("DISCOUNT_DATE_RANGE_INVALID", "Discount end time must be after its start time.");
        }
        if (code.getScope() == DiscountScope.VENDOR && code.getVendorId() == null) {
            invalid("VENDOR_ID_REQUIRED", "Vendor-scoped discounts require a vendor ID.");
        }
        if (code.getCategoryId() != null && code.getServiceId() != null) {
            invalid("DISCOUNT_SCOPE_CONFLICT", "Cannot specify both category and service scope on the same discount code.");
        }
        if (code.getCategoryId() != null && code.getScope() != DiscountScope.PLATFORM) {
            invalid("DISCOUNT_CATEGORY_SCOPE_INVALID", "Category scope is only supported for platform discount codes.");
        }
        if ((code.getScope() == DiscountScope.PLATFORM && code.getVendorId() != null)
                || (code.getSponsorType() == DiscountSponsorType.VENDOR && code.getScope() != DiscountScope.VENDOR)) {
            invalid("DISCOUNT_SPONSOR_SCOPE_INVALID", "Vendor sponsorship requires the corresponding vendor scope.");
        }
        if ((code.getMinOrderAmount() != null && code.getMinOrderAmount().signum() < 0)
                || (code.getMaxDiscountAmount() != null && code.getMaxDiscountAmount().signum() <= 0)
                || (code.getMaxUses() != null && code.getMaxUses() <= 0)
                || (code.getMaxUsesPerUser() != null && code.getMaxUsesPerUser() <= 0)) {
            invalid("INVALID_DISCOUNT", "Discount caps and usage limits must be positive.");
        }
    }

    private static void invalid(String code, String message) {
        throw new InvalidDiscountException(code, message);
    }
}
