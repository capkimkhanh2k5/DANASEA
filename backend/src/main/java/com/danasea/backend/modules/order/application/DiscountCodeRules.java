package com.danasea.backend.modules.order.application;

import com.danasea.backend.modules.order.domain.exceptions.InvalidDiscountException;
import com.danasea.backend.modules.order.domain.models.DiscountScope;
import com.danasea.backend.modules.order.domain.models.DiscountSponsorType;
import com.danasea.backend.modules.order.domain.models.DiscountType;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.DiscountCodeJpaEntity;
import com.danasea.backend.modules.order.presentation.dtos.UpdateDiscountCodeRequest;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

public final class DiscountCodeRules {

    public static final BigDecimal MAX_PLATFORM_PERCENTAGE = new BigDecimal("90");
    public static final BigDecimal MAX_VENDOR_PERCENTAGE = new BigDecimal("80");
    private static final BigDecimal ONE_HUNDRED = new BigDecimal("100");

    public record ValidationContext(
            OffsetDateTime now,
            boolean enforceFutureValidTo,
            BigDecimal vendorCommissionRate,
            BigDecimal maxActiveOptionPrice
    ) {
        public static ValidationContext basic() {
            return new ValidationContext(OffsetDateTime.now(), false, null, null);
        }
    }

    private DiscountCodeRules() { }

    public static boolean isWholeVnd(BigDecimal value) {
        return value == null || value.stripTrailingZeros().scale() <= 0;
    }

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
        if (request.totalBudget() != null) {
            BigDecimal currentSpent = entity.getSpentBudget() != null ? entity.getSpentBudget() : BigDecimal.ZERO;
            if (request.totalBudget().compareTo(currentSpent) < 0) {
                throw new InvalidDiscountException("TOTAL_BUDGET_LESS_THAN_SPENT",
                        "Total budget cannot be less than already reserved or consumed budget.");
            }
            entity.setTotalBudget(request.totalBudget());
        } else if (Boolean.TRUE.equals(request.clearTotalBudget())) {
            entity.setTotalBudget(null);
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
        validate(code, ValidationContext.basic());
    }

    public static void validate(DiscountCodeJpaEntity code, ValidationContext ctx) {
        validateCore(code, ctx);
        validateFinancialThresholds(code, ctx);
    }

    public static void validateCore(DiscountCodeJpaEntity code, ValidationContext ctx) {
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
        if (code.getDiscountType() == DiscountType.PERCENTAGE) {
            if (code.getScope() == DiscountScope.VENDOR) {
                if (code.getDiscountValue().compareTo(MAX_VENDOR_PERCENTAGE) > 0) {
                    invalid("DISCOUNT_PERCENTAGE_INVALID", "Vendor percentage discount cannot exceed 80.");
                }
                if (ctx != null && ctx.vendorCommissionRate() != null
                        && ctx.vendorCommissionRate().signum() >= 0
                        && ctx.vendorCommissionRate().compareTo(BigDecimal.ONE) < 0) {
                    BigDecimal safeVendorPct = MAX_VENDOR_PERCENTAGE
                            .min(ONE_HUNDRED.subtract(ctx.vendorCommissionRate().multiply(ONE_HUNDRED)).subtract(BigDecimal.ONE))
                            .max(BigDecimal.ONE);
                    if (code.getDiscountValue().compareTo(safeVendorPct) > 0) {
                        invalid("DISCOUNT_PERCENTAGE_EXCEEDS_VENDOR_PAYOUT",
                                "Vendor percentage discount exceeds the maximum safe payout threshold after platform commission.");
                    }
                }
            } else if (code.getDiscountValue().compareTo(MAX_PLATFORM_PERCENTAGE) > 0) {
                invalid("DISCOUNT_PERCENTAGE_INVALID", "Platform percentage discount cannot exceed 90.");
            }
        }
        if (code.getValidFrom() != null && code.getValidTo() != null
                && !code.getValidTo().isAfter(code.getValidFrom())) {
            invalid("DISCOUNT_DATE_RANGE_INVALID", "Discount end time must be after its start time.");
        }
        if (ctx != null && ctx.enforceFutureValidTo() && code.getValidTo() != null) {
            OffsetDateTime effectiveNow = ctx.now() != null ? ctx.now() : OffsetDateTime.now();
            if (!code.getValidTo().isAfter(effectiveNow)) {
                invalid("DISCOUNT_EXPIRED_END_DATE", "Discount end time must be in the future.");
            }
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
        if (code.getMaxUses() != null && code.getMaxUsesPerUser() != null
                && code.getMaxUsesPerUser() > code.getMaxUses()) {
            invalid("DISCOUNT_USER_LIMIT_EXCEEDS_MAX_USES",
                    "Per-user usage limit cannot exceed the total voucher usage limit.");
        }
        if (!isWholeVnd(code.getMinOrderAmount()) || !isWholeVnd(code.getMaxDiscountAmount())) {
            invalid("INVALID_MONEY_PRECISION", "Monetary discount thresholds must be whole VND amounts.");
        }
        if (code.getTotalBudget() != null) {
            if (code.getTotalBudget().signum() <= 0) {
                invalid("INVALID_DISCOUNT", "Total budget must be positive.");
            }
            if (!isWholeVnd(code.getTotalBudget())) {
                invalid("INVALID_MONEY_PRECISION", "Total budget must be a whole VND amount.");
            }
            BigDecimal spent = code.getSpentBudget() != null ? code.getSpentBudget() : BigDecimal.ZERO;
            if (code.getTotalBudget().compareTo(spent) < 0) {
                invalid("TOTAL_BUDGET_LESS_THAN_SPENT",
                        "Total budget cannot be less than already reserved or consumed budget.");
            }
            if (code.getDiscountType() == DiscountType.FIXED
                    && code.getDiscountValue() != null
                    && code.getTotalBudget().compareTo(code.getDiscountValue()) < 0) {
                invalid("DISCOUNT_BUDGET_BELOW_MIN_DISCOUNT",
                        "Total budget must be at least the fixed discount value.");
            }
            if (code.getDiscountType() == DiscountType.PERCENTAGE
                    && code.getMaxDiscountAmount() != null
                    && code.getTotalBudget().compareTo(code.getMaxDiscountAmount()) < 0) {
                invalid("DISCOUNT_BUDGET_BELOW_MAX_CAP",
                        "Total budget must be at least the maximum discount cap.");
            }
        }
    }

    public static void validateFinancialThresholds(DiscountCodeJpaEntity code, ValidationContext ctx) {
        if (code.getDiscountType() != DiscountType.FIXED) {
            return;
        }
        if (code.getMaxDiscountAmount() != null) {
            invalid("DISCOUNT_MAX_CAP_NOT_ALLOWED_FOR_FIXED",
                    "Fixed amount discounts cannot specify a maximum discount cap.");
        }
        if (!isWholeVnd(code.getDiscountValue())) {
            invalid("INVALID_MONEY_PRECISION", "Fixed discount amount must be a whole VND amount.");
        }
        if (code.getReplacementSubOrderId() != null) {
            return;
        }
        if (code.getMinOrderAmount() == null || code.getMinOrderAmount().compareTo(code.getDiscountValue()) <= 0) {
            invalid("DISCOUNT_FIXED_EXCEEDS_MIN_ORDER",
                    "Fixed discount requires a minimum order amount strictly greater than the discount amount.");
        }
        if (code.getScope() == DiscountScope.VENDOR && ctx != null && ctx.vendorCommissionRate() != null) {
            BigDecimal netFactor = BigDecimal.ONE.subtract(ctx.vendorCommissionRate());
            if (netFactor.signum() > 0) {
                if (code.getMinOrderAmount().multiply(netFactor).compareTo(code.getDiscountValue()) <= 0) {
                    invalid("DISCOUNT_FIXED_EXCEEDS_MIN_ORDER",
                            "Minimum order amount after platform commission must exceed fixed discount value.");
                }
                if (ctx.maxActiveOptionPrice() != null
                        && ctx.maxActiveOptionPrice().signum() > 0
                        && ctx.maxActiveOptionPrice().multiply(netFactor).compareTo(code.getDiscountValue()) <= 0) {
                    invalid("DISCOUNT_EXCEEDS_VENDOR_RECEIVABLE",
                            "Fixed discount meets or exceeds net vendor receivable on active options.");
                }
            }
        }
    }

    private static void invalid(String code, String message) {
        throw new InvalidDiscountException(code, message);
    }
}
