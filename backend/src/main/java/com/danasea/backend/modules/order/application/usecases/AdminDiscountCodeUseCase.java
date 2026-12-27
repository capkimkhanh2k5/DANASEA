package com.danasea.backend.modules.order.application.usecases;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

import jakarta.persistence.criteria.Predicate;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.danasea.backend.modules.audit.application.api.AuditLogInternalApi;
import com.danasea.backend.modules.order.application.DiscountCodeRules;
import com.danasea.backend.modules.order.application.DiscountConfigurationSupport;
import com.danasea.backend.modules.order.domain.exceptions.InvalidDiscountException;
import com.danasea.backend.modules.order.domain.models.DiscountScope;
import com.danasea.backend.modules.order.domain.models.DiscountSponsorType;
import com.danasea.backend.modules.order.domain.models.DiscountType;
import com.danasea.backend.modules.order.domain.ports.CommissionPolicyPort;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.DiscountCodeJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaDiscountCodeRepository;
import com.danasea.backend.modules.order.presentation.dtos.CreateDiscountCodeRequest;
import com.danasea.backend.modules.order.presentation.dtos.DiscountCodeResponse;
import com.danasea.backend.modules.order.presentation.dtos.UpdateDiscountCodeRequest;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaCategoryRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceOptionRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceRepository;
import com.danasea.backend.security.infrastructure.SecurityUtils;

@Service
public class AdminDiscountCodeUseCase {

    private static final ObjectMapper AUDIT_JSON_MAPPER = JsonMapper.builder().build();

    private final JpaDiscountCodeRepository discountCodeRepository;
    private final JpaServiceRepository serviceRepository;
    private final JpaCategoryRepository categoryRepository;
    private CommissionPolicyPort commissionPolicyPort;
    private JpaServiceOptionRepository serviceOptionRepository;
    private AuditLogInternalApi auditLogInternalApi;

    @Autowired
    public AdminDiscountCodeUseCase(
            JpaDiscountCodeRepository discountCodeRepository,
            JpaServiceRepository serviceRepository,
            JpaCategoryRepository categoryRepository) {
        this.discountCodeRepository = discountCodeRepository;
        this.serviceRepository = serviceRepository;
        this.categoryRepository = categoryRepository;
    }

    @Autowired(required = false)
    public void setCommissionPolicyPort(CommissionPolicyPort commissionPolicyPort) {
        this.commissionPolicyPort = commissionPolicyPort;
    }

    @Autowired(required = false)
    public void setServiceOptionRepository(JpaServiceOptionRepository serviceOptionRepository) {
        this.serviceOptionRepository = serviceOptionRepository;
    }

    @Autowired(required = false)
    public void setAuditLogInternalApi(AuditLogInternalApi auditLogInternalApi) {
        this.auditLogInternalApi = auditLogInternalApi;
    }

    public AdminDiscountCodeUseCase(JpaDiscountCodeRepository discountCodeRepository, JpaServiceRepository serviceRepository) {
        this(discountCodeRepository, serviceRepository, null);
    }

    public AdminDiscountCodeUseCase(JpaDiscountCodeRepository discountCodeRepository) {
        this(discountCodeRepository, null, null);
    }

    @Transactional(readOnly = true)
    public Page<DiscountCodeResponse> getDiscountCodes(
            String code,
            DiscountScope scope,
            UUID vendorId,
            Boolean isActive,
            Pageable pageable
    ) {
        return getDiscountCodes(code, scope, vendorId, null, isActive, pageable);
    }

    @Transactional(readOnly = true)
    public Page<DiscountCodeResponse> getDiscountCodes(
            String code,
            DiscountScope scope,
            UUID vendorId,
            UUID categoryId,
            Boolean isActive,
            Pageable pageable
    ) {
        Specification<DiscountCodeJpaEntity> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();

            if (code != null && !code.isBlank()) {
                predicates.add(cb.like(cb.upper(root.get("code")), "%" + code.trim().toUpperCase(Locale.ROOT) + "%"));
            }
            if (scope != null) {
                predicates.add(cb.equal(root.get("scope"), scope));
            }
            if (vendorId != null) {
                predicates.add(cb.equal(root.get("vendorId"), vendorId));
            }
            if (categoryId != null) {
                predicates.add(cb.equal(root.get("categoryId"), categoryId));
            }
            if (isActive != null) {
                predicates.add(cb.equal(root.get("isActive"), isActive));
            }

            return cb.and(predicates.toArray(new Predicate[0]));
        };

        return discountCodeRepository.findAll(spec, pageable).map(DiscountCodeResponse::fromEntity);
    }

    @Transactional(readOnly = true)
    public DiscountCodeResponse getDiscountCodeById(UUID id) {
        DiscountCodeJpaEntity entity = discountCodeRepository.findById(id)
                .orElseThrow(() -> new InvalidDiscountException("DISCOUNT_NOT_FOUND", "Discount code was not found: " + id));
        return DiscountCodeResponse.fromEntity(entity);
    }

    @Transactional
    public DiscountCodeResponse createDiscountCode(CreateDiscountCodeRequest request) {
        String cleanCode = request.code().trim().toUpperCase(Locale.ROOT);
        if (discountCodeRepository.existsByCodeIgnoreCase(cleanCode)) {
            throw new InvalidDiscountException("CODE_ALREADY_EXISTS", "Discount code already exists: " + cleanCode);
        }

        if (request.scope() == DiscountScope.VENDOR && request.vendorId() == null) {
            throw new InvalidDiscountException("VENDOR_ID_REQUIRED", "Vendor-scoped discounts require a vendor ID.");
        }

        DiscountSponsorType sponsor = request.sponsorType();
        if (sponsor == null) {
            sponsor = request.scope() == DiscountScope.VENDOR ? DiscountSponsorType.VENDOR : DiscountSponsorType.PLATFORM;
        }

        DiscountCodeJpaEntity entity = new DiscountCodeJpaEntity();
        entity.setCode(cleanCode);
        entity.setScope(request.scope());
        entity.setSponsorType(sponsor);
        entity.setVendorId(request.vendorId());
        entity.setServiceId(request.serviceId());
        entity.setCategoryId(request.categoryId());
        entity.setDiscountType(request.discountType());
        entity.setDiscountValue(request.discountValue());
        entity.setMinOrderAmount(request.minOrderAmount());
        entity.setMaxDiscountAmount(request.maxDiscountAmount());
        entity.setMaxUses(request.maxUses());
        entity.setUsedCount(0);
        entity.setMaxUsesPerUser(request.maxUsesPerUser());
        entity.setTotalBudget(request.totalBudget());
        entity.setSpentBudget(BigDecimal.ZERO);
        entity.setValidFrom(request.validFrom());
        entity.setValidTo(request.validTo());
        entity.setIsActive(request.isActive() != null ? request.isActive() : true);

        validateConfiguration(entity, true);
        DiscountCodeJpaEntity saved = discountCodeRepository.save(entity);
        recordAudit("DISCOUNT_CODE_CREATED", saved);
        return DiscountCodeResponse.fromEntity(saved);
    }

    @Transactional
    public DiscountCodeResponse updateDiscountCode(UUID id, UpdateDiscountCodeRequest request) {
        DiscountCodeJpaEntity entity = discountCodeRepository.findByIdForUpdate(id)
                .orElseThrow(() -> new InvalidDiscountException("DISCOUNT_NOT_FOUND", "Discount code was not found: " + id));

        if (entity.getCompensationDisruptionId() != null
                || entity.getReplacementSubOrderId() != null
                || entity.getRecipientCustomerId() != null) {
            throw new InvalidDiscountException("INVALID_DISCOUNT",
                    "Personal and compensation vouchers cannot be edited.");
        }

        if (entity.getScope() == DiscountScope.VENDOR && hasVendorForbiddenFieldEdits(request)) {
            throw new InvalidDiscountException("VENDOR_DISCOUNT_MODIFICATION_FORBIDDEN",
                    "Admin can only toggle active status on vendor-sponsored vouchers.");
        }

        DiscountCodeRules.applyUpdates(entity, request);
        if (entity.getDiscountType() == DiscountType.FIXED && request.maxDiscountAmount() == null) {
            entity.setMaxDiscountAmount(null);
        }

        validateConfiguration(entity, false);
        DiscountCodeJpaEntity saved = discountCodeRepository.save(entity);
        recordAudit("DISCOUNT_CODE_UPDATED", saved);
        return DiscountCodeResponse.fromEntity(saved);
    }

    private static boolean hasVendorForbiddenFieldEdits(UpdateDiscountCodeRequest request) {
        return request.discountValue() != null
                || request.minOrderAmount() != null
                || request.maxDiscountAmount() != null
                || request.maxUses() != null
                || request.maxUsesPerUser() != null
                || request.validFrom() != null
                || request.validTo() != null
                || request.totalBudget() != null
                || Boolean.TRUE.equals(request.clearMinOrderAmount())
                || Boolean.TRUE.equals(request.clearMaxDiscountAmount())
                || Boolean.TRUE.equals(request.clearMaxUsesPerUser())
                || Boolean.TRUE.equals(request.clearTotalBudget());
    }

    private void recordAudit(String action, DiscountCodeJpaEntity entity) {
        if (auditLogInternalApi == null || entity == null || entity.getId() == null) {
            return;
        }
        SecurityUtils.getCurrentUserId().ifPresent(actorId -> {
            String metadata = buildAuditMetadata(entity);
            auditLogInternalApi.recordAuditLog(actorId, action, "DISCOUNT_CODE", entity.getId(), metadata);
        });
    }

    private static String buildAuditMetadata(DiscountCodeJpaEntity entity) {
        try {
            Map<String, Object> meta = new LinkedHashMap<>();
            meta.put("code", entity.getCode());
            meta.put("scope", entity.getScope() != null ? entity.getScope().name() : null);
            meta.put("sponsorType", entity.getSponsorType() != null ? entity.getSponsorType().name() : null);
            meta.put("discountType", entity.getDiscountType() != null ? entity.getDiscountType().name() : null);
            meta.put("discountValue", entity.getDiscountValue());
            meta.put("totalBudget", entity.getTotalBudget() != null ? entity.getTotalBudget() : "UNLIMITED");
            meta.put("spentBudget", entity.getSpentBudget() != null ? entity.getSpentBudget() : BigDecimal.ZERO);
            meta.put("isActive", entity.getIsActive());
            return AUDIT_JSON_MAPPER.writeValueAsString(meta);
        } catch (Exception ex) {
            String budgetMeta = entity.getTotalBudget() != null
                    ? entity.getTotalBudget().toPlainString()
                    : "UNLIMITED";
            return String.format("code=%s;scope=%s;budget=%s",
                    entity.getCode(), entity.getScope(), budgetMeta);
        }
    }

    private void validateConfiguration(DiscountCodeJpaEntity entity, boolean isCreate) {
        boolean enforceFutureValidTo = isCreate || Boolean.TRUE.equals(entity.getIsActive());
        DiscountCodeRules.validate(entity, DiscountConfigurationSupport.buildContext(
                entity, enforceFutureValidTo, commissionPolicyPort, serviceRepository, serviceOptionRepository));
        DiscountConfigurationSupport.validateCategory(entity.getCategoryId(), categoryRepository);
        DiscountConfigurationSupport.validateService(entity, serviceRepository);
    }

}
