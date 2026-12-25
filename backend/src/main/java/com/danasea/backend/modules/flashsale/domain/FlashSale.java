package com.danasea.backend.modules.flashsale.domain;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

public record FlashSale(UUID id, UUID serviceId, UUID optionId, String status,
        BigDecimal unitSubsidy, Instant startsAt, Instant endsAt, int quota, BigDecimal budget,
        BigDecimal originalUnitPrice, UUID policyId, UUID createdBy, UUID campaignId,
        PolicySnapshot policySnapshot, Integer maxPerUser) {
    public record PolicySnapshot(
            Integer version,
            BigDecimal commissionRate,
            BigDecimal maximumRatio,
            BigDecimal unitCost,
            BigDecimal minimumMargin,
            String provenance) {
        public static PolicySnapshot from(FlashSalePricing.Policy p) {
            if (p == null) {
                return null;
            }
            return new PolicySnapshot(
                    p.version(),
                    p.rate(),
                    p.maximumRatio(),
                    p.unitCost() != null ? p.unitCost() : BigDecimal.ZERO,
                    p.minimumMargin() != null ? p.minimumMargin() : BigDecimal.ZERO,
                    p.provenance()
            );
        }
    }

    public FlashSale(UUID id, UUID serviceId, UUID optionId, String status,
            BigDecimal unitSubsidy, Instant startsAt, Instant endsAt, int quota, BigDecimal budget,
            BigDecimal originalUnitPrice, UUID policyId, UUID createdBy, UUID campaignId,
            PolicySnapshot policySnapshot) {
        this(id, serviceId, optionId, status, unitSubsidy, startsAt, endsAt, quota, budget,
                originalUnitPrice, policyId, createdBy, campaignId, policySnapshot, null);
    }

    public FlashSale(UUID id, UUID serviceId, UUID optionId, String status,
            BigDecimal unitSubsidy, Instant startsAt, Instant endsAt, int quota, BigDecimal budget,
            BigDecimal originalUnitPrice, UUID policyId, UUID createdBy) {
        this(id, serviceId, optionId, status, unitSubsidy, startsAt, endsAt, quota, budget,
                originalUnitPrice, policyId, createdBy, null, null, null);
    }

    public FlashSale(UUID id, UUID serviceId, UUID optionId, String status,
            BigDecimal unitSubsidy, Instant startsAt, Instant endsAt, int quota, BigDecimal budget,
            BigDecimal originalUnitPrice, UUID policyId, UUID createdBy, UUID campaignId) {
        this(id, serviceId, optionId, status, unitSubsidy, startsAt, endsAt, quota, budget,
                originalUnitPrice, policyId, createdBy, campaignId, null, null);
    }

    public boolean activeAt(Instant now) {
        return "ENABLED".equals(status) && !now.isBefore(startsAt) && now.isBefore(endsAt);
    }

    public FlashSale enabled(BigDecimal originalPrice, UUID policy) {
        if (!"DRAFT".equals(status)) {
            throw new FlashSaleException("FLASH_SALE_TERMS_IMMUTABLE");
        }
        if (originalPrice == null || originalPrice.compareTo(unitSubsidy) <= 0) {
            throw new FlashSaleException("INVALID_FLASH_SALE_PRICE");
        }
        return new FlashSale(id, serviceId, optionId, "ENABLED", unitSubsidy, startsAt, endsAt, quota, budget,
                originalPrice, policy, createdBy, campaignId, policySnapshot, maxPerUser);
    }

    public FlashSale enabled(BigDecimal originalPrice, FlashSalePricing.Policy policy) {
        if (!"DRAFT".equals(status)) {
            throw new FlashSaleException("FLASH_SALE_TERMS_IMMUTABLE");
        }
        if (originalPrice == null || originalPrice.compareTo(unitSubsidy) <= 0) {
            throw new FlashSaleException("INVALID_FLASH_SALE_PRICE");
        }
        UUID resolvedPolicyId = policy != null ? policy.id() : null;
        return new FlashSale(id, serviceId, optionId, "ENABLED", unitSubsidy, startsAt, endsAt, quota, budget,
                originalPrice, resolvedPolicyId, createdBy, campaignId, PolicySnapshot.from(policy), maxPerUser);
    }

    public FlashSale cancelled() {
        if ("CANCELLED".equals(status)) {
            return this;
        }
        if (!"DRAFT".equals(status) && !"ENABLED".equals(status)) {
            throw new FlashSaleException("FLASH_SALE_TERMS_IMMUTABLE");
        }
        return new FlashSale(id, serviceId, optionId, "CANCELLED", unitSubsidy, startsAt, endsAt, quota, budget,
                originalUnitPrice, policyId, createdBy, campaignId, policySnapshot, maxPerUser);
    }
}
