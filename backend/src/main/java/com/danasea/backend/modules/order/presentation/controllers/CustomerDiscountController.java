package com.danasea.backend.modules.order.presentation.controllers;

import com.danasea.backend.modules.order.domain.models.DiscountScope;
import com.danasea.backend.modules.order.domain.models.DiscountSponsorType;
import com.danasea.backend.modules.order.domain.models.DiscountType;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.DiscountCodeJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaDiscountCodeRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaDiscountRedemptionRepository;
import com.danasea.backend.modules.order.presentation.dtos.DiscountCodeResponse;
import com.danasea.backend.modules.order.presentation.dtos.PublicDiscountCodeResponse;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceRepository;
import com.danasea.backend.security.infrastructure.SecurityUtils;

import io.swagger.v3.oas.annotations.Operation;

import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Predicate;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.data.web.PageableDefault;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class CustomerDiscountController {
    private final JpaDiscountCodeRepository discounts;
    private final JpaDiscountRedemptionRepository redemptions;
    private final JpaServiceRepository services;

    @Autowired
    public CustomerDiscountController(
            JpaDiscountCodeRepository discounts,
            @Autowired(required = false) JpaDiscountRedemptionRepository redemptions,
            @Autowired(required = false) JpaServiceRepository services) {
        this.discounts = discounts;
        this.redemptions = redemptions;
        this.services = services;
    }

    public CustomerDiscountController(JpaDiscountCodeRepository discounts) {
        this(discounts, null, null);
    }

    @GetMapping("/api/customers/me/discount-codes")
    @PreAuthorize("hasRole('CUSTOMER')")
    @Operation(summary = "List personal replacement and compensation vouchers, including used and expired vouchers")
    public Page<DiscountCodeResponse> list(@PageableDefault(size = 20) Pageable pageable) {
        if (pageable.getPageSize() > 100) throw new IllegalArgumentException("Page size cannot exceed 100.");
        var userId = SecurityUtils.getCurrentUserId().orElseThrow(() -> new AccessDeniedException("User is not authenticated."));
        return discounts.findByRecipientCustomerId(userId, pageable).map(DiscountCodeResponse::fromEntity);
    }

    @GetMapping("/api/discount-codes/public")
    @Operation(summary = "List active public platform promotional vouchers")
    public Page<PublicDiscountCodeResponse> listPublicPlatformVouchers(
            @RequestParam(name = "categoryId", required = false) UUID categoryId,
            @RequestParam(name = "serviceId", required = false) UUID serviceId,
            @RequestParam(name = "page", defaultValue = "0") int page,
            @RequestParam(name = "size", defaultValue = "20") int size) {
        if (page < 0 || size < 1 || size > 50) {
            throw new IllegalArgumentException("Page must be non-negative and size must be between 1 and 50.");
        }
        UUID effectiveCategoryId = categoryId;
        if (effectiveCategoryId == null && serviceId != null && services != null) {
            effectiveCategoryId = services.findById(serviceId).map(ServiceJpaEntity::getCategoryId).orElse(null);
        }
        final UUID targetCategoryId = effectiveCategoryId;
        final OffsetDateTime now = OffsetDateTime.now();

        Specification<DiscountCodeJpaEntity> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            predicates.add(cb.equal(root.get("scope"), DiscountScope.PLATFORM));
            predicates.add(cb.equal(root.get("sponsorType"), DiscountSponsorType.PLATFORM));
            predicates.add(cb.isTrue(root.get("isActive")));
            predicates.add(cb.isNull(root.get("recipientCustomerId")));
            predicates.add(cb.isNull(root.get("compensationDisruptionId")));
            predicates.add(cb.isNull(root.get("replacementSubOrderId")));
            predicates.add(cb.or(cb.isNull(root.get("validFrom")), cb.lessThanOrEqualTo(root.get("validFrom"), now)));
            predicates.add(cb.or(cb.isNull(root.get("validTo")), cb.greaterThan(root.get("validTo"), now)));
            predicates.add(cb.or(
                    cb.isNull(root.get("maxUses")),
                    cb.lessThan(cb.coalesce(root.get("usedCount"), 0), root.get("maxUses"))));

            Predicate unlimitedBudget = cb.isNull(root.get("totalBudget"));
            Expression<BigDecimal> spentExpr = cb.coalesce(root.get("spentBudget"), BigDecimal.ZERO);
            Expression<BigDecimal> remainingBudgetExpr = cb.diff(root.get("totalBudget"), spentExpr);
            Predicate fixedHasBudget = cb.and(
                    cb.equal(root.get("discountType"), DiscountType.FIXED),
                    cb.greaterThanOrEqualTo(remainingBudgetExpr, root.get("discountValue")));
            Predicate nonFixedHasBudget = cb.and(
                    cb.notEqual(root.get("discountType"), DiscountType.FIXED),
                    cb.lessThan(spentExpr, root.get("totalBudget")));
            predicates.add(cb.or(unlimitedBudget, fixedHasBudget, nonFixedHasBudget));

            if (targetCategoryId != null || serviceId != null) {
                List<Predicate> scopeMatches = new ArrayList<>();
                scopeMatches.add(cb.and(cb.isNull(root.get("categoryId")), cb.isNull(root.get("serviceId"))));
                if (targetCategoryId != null) {
                    scopeMatches.add(cb.equal(root.get("categoryId"), targetCategoryId));
                }
                if (serviceId != null) {
                    scopeMatches.add(cb.equal(root.get("serviceId"), serviceId));
                }
                predicates.add(cb.or(scopeMatches.toArray(new Predicate[0])));
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };

        Pageable pageable = PageRequest.of(page, size, Sort.by(
                Sort.Order.desc("discountValue"),
                Sort.Order.desc("createdAt")));
        Page<DiscountCodeJpaEntity> entities = discounts.findAll(spec, pageable);

        UUID customerId = SecurityUtils.getCurrentUserId().orElse(null);
        Map<UUID, Long> usageCounts = new HashMap<>();
        if (customerId != null && redemptions != null && !entities.isEmpty()) {
            List<UUID> codeIds = entities.getContent().stream().map(DiscountCodeJpaEntity::getId).toList();
            for (Object[] row : redemptions.countByCustomerAndDiscountCodeIds(customerId, codeIds)) {
                usageCounts.put((UUID) row[0], ((Number) row[1]).longValue());
            }
        }

        return entities.map(entity -> PublicDiscountCodeResponse.fromEntity(
                entity,
                customerId != null ? usageCounts.getOrDefault(entity.getId(), 0L) : null));
    }
}
