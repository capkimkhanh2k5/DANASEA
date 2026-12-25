package com.danasea.backend.modules.order.presentation.dtos;

import com.danasea.backend.modules.order.domain.models.DiscountScope;
import com.danasea.backend.modules.order.domain.models.DiscountSponsorType;
import com.danasea.backend.modules.order.domain.models.DiscountType;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.DiscountCodeJpaEntity;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.UUID;

public record PublicDiscountCodeResponse(
        UUID id,
        String code,
        DiscountScope scope,
        DiscountSponsorType sponsorType,
        UUID categoryId,
        UUID serviceId,
        DiscountType discountType,
        BigDecimal discountValue,
        BigDecimal minOrderAmount,
        BigDecimal maxDiscountAmount,
        Integer maxUses,
        Integer usedCount,
        Integer maxUsesPerUser,
        Long userUsedCount,
        Long remainingUserUses,
        OffsetDateTime validFrom,
        OffsetDateTime validTo
) {
    public static PublicDiscountCodeResponse fromEntity(
            DiscountCodeJpaEntity entity,
            Long userUsedCount) {
        Long remainingUserUses = null;
        if (userUsedCount != null && entity.getMaxUsesPerUser() != null) {
            remainingUserUses = Math.max(0L, entity.getMaxUsesPerUser().longValue() - userUsedCount);
        }
        return new PublicDiscountCodeResponse(
                entity.getId(),
                entity.getCode(),
                entity.getScope(),
                entity.getSponsorType(),
                entity.getCategoryId(),
                entity.getServiceId(),
                entity.getDiscountType(),
                entity.getDiscountValue(),
                entity.getMinOrderAmount(),
                entity.getMaxDiscountAmount(),
                entity.getMaxUses(),
                entity.getUsedCount(),
                entity.getMaxUsesPerUser(),
                userUsedCount,
                remainingUserUses,
                entity.getValidFrom(),
                entity.getValidTo()
        );
    }
}
