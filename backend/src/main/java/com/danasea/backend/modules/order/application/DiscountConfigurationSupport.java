package com.danasea.backend.modules.order.application;

import com.danasea.backend.modules.order.domain.exceptions.InvalidDiscountException;
import com.danasea.backend.modules.order.domain.models.DiscountScope;
import com.danasea.backend.modules.order.domain.models.DiscountType;
import com.danasea.backend.modules.order.domain.ports.CommissionPolicyPort;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.DiscountCodeJpaEntity;
import com.danasea.backend.modules.service.domain.models.OptionStatus;
import com.danasea.backend.modules.service.domain.models.ServiceStatus;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.CategoryJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceOptionJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaCategoryRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceOptionRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceRepository;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

public final class DiscountConfigurationSupport {

    private DiscountConfigurationSupport() {}

    public static void validateCategory(UUID categoryId, JpaCategoryRepository categoryRepository) {
        if (categoryId == null || categoryRepository == null) {
            return;
        }
        CategoryJpaEntity category = categoryRepository.findById(categoryId)
                .orElseThrow(() -> new InvalidDiscountException(
                        "DISCOUNT_CATEGORY_INVALID", "Discount category was not found."));
        if (!Boolean.TRUE.equals(category.getIsActive())) {
            throw new InvalidDiscountException(
                    "DISCOUNT_CATEGORY_INACTIVE", "Discount codes can only target active categories.");
        }
    }

    public static void validateService(DiscountCodeJpaEntity entity, JpaServiceRepository serviceRepository) {
        if (entity.getServiceId() == null) {
            return;
        }
        if (serviceRepository == null) {
            throw new IllegalStateException("Service ownership lookup is not configured.");
        }
        ServiceJpaEntity service = serviceRepository.findById(entity.getServiceId())
                .orElseThrow(() -> new InvalidDiscountException(
                        "DISCOUNT_SERVICE_INVALID", "Discount service was not found."));
        if (entity.getScope() == DiscountScope.VENDOR && !entity.getVendorId().equals(service.getVendorId())) {
            throw new InvalidDiscountException(
                    "DISCOUNT_SERVICE_INVALID", "Discount service does not belong to the vendor.");
        }
        if (service.getStatus() != ServiceStatus.PUBLISHED) {
            throw new InvalidDiscountException(
                    "DISCOUNT_SERVICE_NOT_PUBLISHED", "Discount codes can only target published services.");
        }
    }

    public static DiscountCodeRules.ValidationContext buildContext(
            DiscountCodeJpaEntity entity,
            boolean enforceFutureValidTo,
            CommissionPolicyPort commissionPolicyPort,
            JpaServiceRepository serviceRepository,
            JpaServiceOptionRepository serviceOptionRepository) {
        BigDecimal rate = null;
        if (entity.getScope() == DiscountScope.VENDOR
                && entity.getVendorId() != null
                && commissionPolicyPort != null) {
            rate = commissionPolicyPort.resolveCommissionRate(entity.getVendorId(), entity.getServiceId(), null);
        }

        BigDecimal maxOptionPrice = null;
        if (entity.getScope() == DiscountScope.VENDOR
                && entity.getDiscountType() == DiscountType.FIXED
                && serviceOptionRepository != null) {
            maxOptionPrice = resolveMaxActiveOptionPrice(entity, serviceRepository, serviceOptionRepository);
        }

        return new DiscountCodeRules.ValidationContext(
                OffsetDateTime.now(),
                enforceFutureValidTo,
                rate,
                maxOptionPrice
        );
    }

    private static BigDecimal resolveMaxActiveOptionPrice(
            DiscountCodeJpaEntity entity,
            JpaServiceRepository serviceRepository,
            JpaServiceOptionRepository serviceOptionRepository) {
        if (entity.getServiceId() != null) {
            return maxPrice(serviceOptionRepository.findByServiceIdAndStatusOrderByCreatedAtAsc(
                    entity.getServiceId(), OptionStatus.ACTIVE));
        }
        if (entity.getVendorId() == null || serviceRepository == null) {
            return null;
        }
        return serviceRepository.findByVendorId(entity.getVendorId()).stream()
                .filter(s -> s.getStatus() == ServiceStatus.PUBLISHED)
                .map(s -> maxPrice(serviceOptionRepository.findByServiceIdAndStatusOrderByCreatedAtAsc(
                        s.getId(), OptionStatus.ACTIVE)))
                .filter(Objects::nonNull)
                .max(BigDecimal::compareTo)
                .orElse(null);
    }

    private static BigDecimal maxPrice(List<ServiceOptionJpaEntity> options) {
        if (options == null || options.isEmpty()) {
            return null;
        }
        return options.stream()
                .map(ServiceOptionJpaEntity::getPrice)
                .filter(Objects::nonNull)
                .max(BigDecimal::compareTo)
                .orElse(null);
    }
}
