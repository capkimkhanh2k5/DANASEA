package com.danasea.backend.modules.weather.domain.services;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.danasea.backend.modules.audit.application.api.AuditLogInternalApi;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.CategoryJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaCategoryRepository;
import com.danasea.backend.modules.weather.application.dtos.ApplySafetyRulePresetRequest;
import com.danasea.backend.modules.weather.application.dtos.CategorySafetyRuleResponse;
import com.danasea.backend.modules.weather.application.dtos.UpdateCategorySafetyRuleRequest;
import com.danasea.backend.modules.weather.domain.exceptions.CategorySafetyRuleNotFoundException;
import com.danasea.backend.modules.weather.domain.exceptions.InvalidSafetyRuleThresholdException;
import com.danasea.backend.modules.weather.domain.models.CategorySafetyRule;
import com.danasea.backend.modules.weather.infrastructure.persistence.entities.CategorySafetyRuleJpaEntity;
import com.danasea.backend.modules.weather.infrastructure.persistence.repositories.JpaCategorySafetyRuleRepository;
import com.danasea.backend.security.infrastructure.SecurityUtils;

import lombok.extern.slf4j.Slf4j;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

@Slf4j
@Service
public class CategorySafetyRuleService {

    private final JpaCategorySafetyRuleRepository repository;
    private final JpaCategoryRepository categoryRepository;
    private final AuditLogInternalApi auditLogInternalApi;
    private final ObjectMapper objectMapper = JsonMapper.builder().build();

    @Autowired
    public CategorySafetyRuleService(
            JpaCategorySafetyRuleRepository repository,
            @Autowired(required = false) JpaCategoryRepository categoryRepository,
            @Autowired(required = false) AuditLogInternalApi auditLogInternalApi) {
        this.repository = repository;
        this.categoryRepository = categoryRepository;
        this.auditLogInternalApi = auditLogInternalApi;
    }

    public CategorySafetyRuleService(JpaCategorySafetyRuleRepository repository) {
        this(repository, null, null);
    }

    @Cacheable(value = "categorySafetyRules", key = "'all'")
    public List<CategorySafetyRule> getAllRules() {
        try {
            List<CategorySafetyRuleJpaEntity> entities = repository.findAll();
            if (entities != null && !entities.isEmpty()) {
                return entities.stream().map(this::mapToDomain).collect(Collectors.toList());
            }
            log.warn("Category safety rules table is empty in database. Falling back to built-in registry.");
        } catch (DataAccessException ex) {
            log.error("Database access error querying category safety rules. Falling back to built-in registry. Error: {}", ex.getMessage());
        } catch (Exception ex) {
            log.error("Unexpected error querying category safety rules. Falling back to built-in registry. Error: {}", ex.getMessage());
        }

        return new ArrayList<>(CategorySafetyRule.REGISTRY.values());
    }

    @Cacheable(value = "categorySafetyRules", key = "#slug")
    public CategorySafetyRule getRuleByCategorySlug(String slug) {
        if (slug == null || slug.isBlank()) {
            return CategorySafetyRule.DEFAULT_RULE;
        }

        try {
            var entityOpt = repository.findByCategorySlug(slug.toLowerCase().trim());
            if (entityOpt.isPresent()) {
                return mapToDomain(entityOpt.get());
            }
            log.warn("Rule for category slug '{}' not found in database. Falling back to registry.", slug);
        } catch (DataAccessException ex) {
            log.error("Database error retrieving category safety rule for slug '{}'. Falling back to registry. Error: {}", slug, ex.getMessage());
        } catch (Exception ex) {
            log.error("Unexpected error retrieving category safety rule for slug '{}'. Falling back to registry. Error: {}", slug, ex.getMessage());
        }

        return CategorySafetyRule.getBySlug(slug);
    }

    public CategorySafetyRule getRuleByCategoryId(UUID categoryId) {
        if (categoryId == null) {
            return CategorySafetyRule.DEFAULT_RULE;
        }

        try {
            var entityOpt = repository.findByCategoryId(categoryId)
                    .or(() -> repository.findById(categoryId));
            if (entityOpt.isPresent()) {
                return mapToDomain(entityOpt.get());
            }
        } catch (DataAccessException ex) {
            log.error("Database error retrieving category safety rule for categoryId '{}'. Error: {}", categoryId, ex.getMessage());
        }

        throw new CategorySafetyRuleNotFoundException("Category safety rule not found for ID: " + categoryId);
    }

    @Transactional
    @CacheEvict(value = "categorySafetyRules", allEntries = true)
    public CategorySafetyRule updateRule(UUID categoryId, UpdateCategorySafetyRuleRequest request) {
        if (categoryId == null) {
            throw new CategorySafetyRuleNotFoundException("Category ID is required");
        }

        Optional<CategorySafetyRuleJpaEntity> existingOpt = repository.findByCategoryId(categoryId)
                .or(() -> repository.findById(categoryId));

        boolean isNewRule = false;
        CategorySafetyRuleJpaEntity entity;
        if (existingOpt.isPresent()) {
            entity = existingOpt.get();
        } else if (categoryRepository != null) {
            CategoryJpaEntity category = categoryRepository.findById(categoryId)
                    .orElseThrow(() -> new CategorySafetyRuleNotFoundException("Category safety rule not found for ID: " + categoryId));
            String normalizedSlug = category.getSlug() != null && !category.getSlug().isBlank()
                    ? category.getSlug().toLowerCase().trim()
                    : "category-" + category.getId();
            Optional<CategorySafetyRuleJpaEntity> bySlugOpt = repository.findByCategorySlug(normalizedSlug);
            if (bySlugOpt.isPresent()) {
                entity = bySlugOpt.get();
                if (entity.getCategoryId() == null) {
                    entity.setCategoryId(category.getId());
                }
            } else {
                isNewRule = true;
                entity = buildBaselineEntity(category, normalizedSlug);
            }
        } else {
            throw new CategorySafetyRuleNotFoundException("Category safety rule not found for ID: " + categoryId);
        }

        Map<String, Object> previousSnapshot = isNewRule ? null : buildRuleSnapshot(entity);

        validateThresholds(entity, request);

        if (request != null) {
            if (request.getCautionWaveHeightM() != null) {
                entity.setCautionWaveHeightM(request.getCautionWaveHeightM());
            }
            if (request.getMaxWaveHeightM() != null) {
                entity.setMaxWaveHeightM(request.getMaxWaveHeightM());
            }
            if (request.getCautionWindSpeedKmh() != null) {
                entity.setCautionWindSpeedKmh(request.getCautionWindSpeedKmh());
            }
            if (request.getMaxWindSpeedKmh() != null) {
                entity.setMaxWindSpeedKmh(request.getMaxWindSpeedKmh());
            }
            if (request.getMaxWindGustKmh() != null) {
                entity.setMaxWindGustKmh(request.getMaxWindGustKmh());
            }
            if (request.getMaxOceanCurrentMs() != null) {
                entity.setMaxOceanCurrentMs(request.getMaxOceanCurrentMs());
            }
            if (request.getMinVisibilityM() != null) {
                entity.setMinVisibilityM(request.getMinVisibilityM());
            }
            if (request.getFatalThunderstormCodes() != null) {
                entity.setFatalThunderstormCodes(
                        validateAndNormalizeFatalThunderstormCodes(request.getFatalThunderstormCodes()));
            }
        }

        CategorySafetyRuleJpaEntity saved = repository.save(entity);
        recordAuditLog(saved, previousSnapshot, isNewRule);
        log.info("Successfully {} safety rules for category '{}' (id: {}). Evicted cache.",
                isNewRule ? "created" : "updated", saved.getCategorySlug(), categoryId);

        return mapToDomain(saved);
    }

    @Transactional
    @CacheEvict(value = "categorySafetyRules", allEntries = true)
    public List<CategorySafetyRule> applyPresetToAllCategories(ApplySafetyRulePresetRequest.PresetMode mode) {
        if (mode == null) {
            throw new InvalidSafetyRuleThresholdException("Safety rule preset mode is required");
        }

        List<CategorySafetyRuleJpaEntity> existingEntities = Optional.ofNullable(repository.findAll()).orElse(List.of());
        Map<UUID, CategorySafetyRuleJpaEntity> byCategoryId = new LinkedHashMap<>();
        Map<String, CategorySafetyRuleJpaEntity> bySlug = new LinkedHashMap<>();
        for (CategorySafetyRuleJpaEntity entity : existingEntities) {
            if (entity.getCategoryId() != null) {
                byCategoryId.put(entity.getCategoryId(), entity);
            }
            if (entity.getCategorySlug() != null && !entity.getCategorySlug().isBlank()) {
                bySlug.put(entity.getCategorySlug().toLowerCase().trim(), entity);
            }
        }

        List<CategorySafetyRuleJpaEntity> targets = new ArrayList<>();
        Set<CategorySafetyRuleJpaEntity> seenTargets = new LinkedHashSet<>();

        if (categoryRepository != null) {
            List<CategoryJpaEntity> categories = Optional.ofNullable(categoryRepository.findAll()).orElse(List.of());
            for (CategoryJpaEntity category : categories) {
                String normalizedSlug = category.getSlug() != null && !category.getSlug().isBlank()
                        ? category.getSlug().toLowerCase().trim()
                        : "category-" + category.getId();
                CategorySafetyRuleJpaEntity entity = byCategoryId.get(category.getId());
                if (entity == null) {
                    entity = bySlug.get(normalizedSlug);
                    if (entity != null && entity.getCategoryId() == null) {
                        entity.setCategoryId(category.getId());
                    }
                }
                if (entity == null) {
                    entity = buildBaselineEntity(category, normalizedSlug);
                }
                if (seenTargets.add(entity)) {
                    targets.add(entity);
                }
            }
        }

        for (CategorySafetyRuleJpaEntity existing : existingEntities) {
            if (seenTargets.add(existing)) {
                targets.add(existing);
            }
        }

        for (CategorySafetyRuleJpaEntity target : targets) {
            applyPresetValues(target, mode);
        }

        List<CategorySafetyRuleJpaEntity> saved = targets.isEmpty()
                ? List.of()
                : Optional.ofNullable(repository.saveAll(targets)).orElse(targets);

        recordBulkPresetAuditLog(mode, saved);
        log.info("Applied safety rule preset {} to {} categories. Evicted cache.", mode, saved.size());
        return saved.stream().map(this::mapToDomain).collect(Collectors.toList());
    }

    private void applyPresetValues(CategorySafetyRuleJpaEntity entity, ApplySafetyRulePresetRequest.PresetMode mode) {
        switch (mode) {
            case MAX_OPEN_BOOKING -> {
                entity.setCautionWaveHeightM(99.0);
                entity.setMaxWaveHeightM(99.0);
                entity.setCautionWindSpeedKmh(300.0);
                entity.setMaxWindSpeedKmh(300.0);
                entity.setMaxWindGustKmh(350.0);
                entity.setMaxOceanCurrentMs(20.0);
                entity.setMinVisibilityM(0.0);
                entity.setFatalThunderstormCodes("95,96,99");
            }
            case MIN_STRICT -> {
                entity.setCautionWaveHeightM(0.0);
                entity.setMaxWaveHeightM(0.0);
                entity.setCautionWindSpeedKmh(0.0);
                entity.setMaxWindSpeedKmh(0.0);
                entity.setMaxWindGustKmh(0.0);
                entity.setMaxOceanCurrentMs(0.0);
                entity.setMinVisibilityM(50000.0);
                entity.setFatalThunderstormCodes("95,96,99");
            }
            case DEFAULT_BENCHMARK -> {
                CategorySafetyRule baseline = CategorySafetyRule.getBySlug(entity.getCategorySlug());
                entity.setCautionWaveHeightM(baseline.getCautionWaveHeightM());
                entity.setMaxWaveHeightM(baseline.getMaxWaveHeightM());
                entity.setCautionWindSpeedKmh(baseline.getCautionWindSpeedKmh());
                entity.setMaxWindSpeedKmh(baseline.getMaxWindSpeedKmh());
                entity.setMaxWindGustKmh(baseline.getMaxWindGustKmh());
                entity.setMaxOceanCurrentMs(baseline.getMaxOceanCurrentMs());
                entity.setMinVisibilityM(baseline.getMinVisibilityM());
                entity.setFatalThunderstormCodes("95,96,99");
            }
        }
    }

    private void recordBulkPresetAuditLog(
            ApplySafetyRulePresetRequest.PresetMode mode,
            List<CategorySafetyRuleJpaEntity> saved) {
        if (auditLogInternalApi == null) {
            return;
        }
        UUID actorId = SecurityUtils.getCurrentUserId().orElse(null);
        if (actorId == null) {
            return;
        }
        UUID entityId = saved.isEmpty() ? null : saved.get(0).getId();
        String metadata = buildBulkPresetAuditMetadata(mode, saved, actorId);
        auditLogInternalApi.recordTransactionalAuditLog(
                actorId,
                "CATEGORY_SAFETY_RULE_BULK_UPDATED",
                "CATEGORY_SAFETY_RULE",
                entityId,
                metadata
        );
    }

    private String buildBulkPresetAuditMetadata(
            ApplySafetyRulePresetRequest.PresetMode mode,
            List<CategorySafetyRuleJpaEntity> saved,
            UUID actorId) {
        try {
            Map<String, Object> meta = new LinkedHashMap<>();
            meta.put("mode", mode.name());
            meta.put("affectedCount", saved.size());
            meta.put("categorySlugs", saved.stream()
                    .map(CategorySafetyRuleJpaEntity::getCategorySlug)
                    .toList());
            if (mode == ApplySafetyRulePresetRequest.PresetMode.DEFAULT_BENCHMARK) {
                meta.put("appliedThresholds", "BENCHMARK_BY_CATEGORY");
            } else if (!saved.isEmpty()) {
                meta.put("appliedThresholds", buildRuleSnapshot(saved.get(0)));
            }
            meta.put("updatedBy", actorId.toString());
            return objectMapper.writeValueAsString(meta);
        } catch (JacksonException ex) {
            log.warn("Could not serialize bulk safety rule preset audit metadata: {}", ex.getMessage());
            return String.format("mode=%s,affectedCount=%d,updatedBy=%s", mode.name(), saved.size(), actorId);
        }
    }

    private CategorySafetyRuleJpaEntity buildBaselineEntity(CategoryJpaEntity category, String normalizedSlug) {
        CategorySafetyRule baseline = CategorySafetyRule.getBySlug(normalizedSlug);
        String resolvedName = category.getName() != null && !category.getName().isBlank()
                ? category.getName().trim()
                : baseline.getCategoryName();
        String baselineCodes = baseline.getFatalThunderstormCodes() != null && !baseline.getFatalThunderstormCodes().isBlank()
                ? baseline.getFatalThunderstormCodes()
                : "95,96,99";

        CategorySafetyRuleJpaEntity created = CategorySafetyRuleJpaEntity.builder()
                .categoryId(category.getId())
                .categorySlug(normalizedSlug)
                .categoryName(resolvedName)
                .cautionWaveHeightM(baseline.getCautionWaveHeightM())
                .maxWaveHeightM(baseline.getMaxWaveHeightM())
                .cautionWindSpeedKmh(baseline.getCautionWindSpeedKmh())
                .maxWindSpeedKmh(baseline.getMaxWindSpeedKmh())
                .maxWindGustKmh(baseline.getMaxWindGustKmh())
                .maxOceanCurrentMs(baseline.getMaxOceanCurrentMs())
                .minVisibilityM(baseline.getMinVisibilityM())
                .fatalThunderstormCodes(baselineCodes)
                .build();
        created.setId(UUID.randomUUID());
        created.markNew();
        return created;
    }

    private void recordAuditLog(CategorySafetyRuleJpaEntity saved, Map<String, Object> previousSnapshot, boolean isNewRule) {
        if (auditLogInternalApi == null) {
            return;
        }
        UUID actorId = SecurityUtils.getCurrentUserId().orElse(null);
        if (actorId == null) {
            return;
        }
        String action = isNewRule ? "CATEGORY_SAFETY_RULE_CREATED" : "CATEGORY_SAFETY_RULE_UPDATED";
        String metadata = buildAuditMetadata(saved, previousSnapshot, actorId);
        auditLogInternalApi.recordTransactionalAuditLog(
                actorId,
                action,
                "CATEGORY_SAFETY_RULE",
                saved.getId(),
                metadata
        );
    }

    private String buildAuditMetadata(CategorySafetyRuleJpaEntity saved, Map<String, Object> previousSnapshot, UUID actorId) {
        try {
            Map<String, Object> meta = new LinkedHashMap<>();
            if (saved.getCategoryId() != null) {
                meta.put("categoryId", saved.getCategoryId().toString());
            }
            meta.put("categorySlug", saved.getCategorySlug());
            meta.put("categoryName", saved.getCategoryName());
            if (previousSnapshot != null) {
                meta.put("previous", previousSnapshot);
            }
            meta.put("current", buildRuleSnapshot(saved));
            meta.put("updatedBy", actorId.toString());
            return objectMapper.writeValueAsString(meta);
        } catch (JacksonException ex) {
            log.warn("Could not serialize safety rule audit metadata as JSON: {}", ex.getMessage());
            return String.format("categorySlug=%s,updatedBy=%s", saved.getCategorySlug(), actorId);
        }
    }

    private Map<String, Object> buildRuleSnapshot(CategorySafetyRuleJpaEntity entity) {
        Map<String, Object> snapshot = new LinkedHashMap<>();
        snapshot.put("cautionWaveHeightM", entity.getCautionWaveHeightM());
        snapshot.put("maxWaveHeightM", entity.getMaxWaveHeightM());
        snapshot.put("cautionWindSpeedKmh", entity.getCautionWindSpeedKmh());
        snapshot.put("maxWindSpeedKmh", entity.getMaxWindSpeedKmh());
        snapshot.put("maxWindGustKmh", entity.getMaxWindGustKmh());
        snapshot.put("maxOceanCurrentMs", entity.getMaxOceanCurrentMs());
        snapshot.put("minVisibilityM", entity.getMinVisibilityM());
        snapshot.put("fatalThunderstormCodes", entity.getFatalThunderstormCodes());
        return snapshot;
    }

    public void validateThresholds(CategorySafetyRuleJpaEntity entity, UpdateCategorySafetyRuleRequest request) {
        if (request == null) {
            return;
        }

        // 1. Kiểm tra không âm
        if ((request.getCautionWaveHeightM() != null && request.getCautionWaveHeightM() < 0) ||
            (request.getMaxWaveHeightM() != null && request.getMaxWaveHeightM() < 0) ||
            (request.getCautionWindSpeedKmh() != null && request.getCautionWindSpeedKmh() < 0) ||
            (request.getMaxWindSpeedKmh() != null && request.getMaxWindSpeedKmh() < 0) ||
            (request.getMaxWindGustKmh() != null && request.getMaxWindGustKmh() < 0) ||
            (request.getMaxOceanCurrentMs() != null && request.getMaxOceanCurrentMs() < 0) ||
            (request.getMinVisibilityM() != null && request.getMinVisibilityM() < 0)) {
            throw new InvalidSafetyRuleThresholdException("Safety thresholds must not be negative");
        }

        // 2. Kiểm tra ngưỡng sóng: caution <= max
        Double mergedCautionWave = request.getCautionWaveHeightM() != null ? request.getCautionWaveHeightM() : entity.getCautionWaveHeightM();
        Double mergedMaxWave = request.getMaxWaveHeightM() != null ? request.getMaxWaveHeightM() : entity.getMaxWaveHeightM();
        if (mergedCautionWave != null && mergedMaxWave != null && mergedCautionWave > mergedMaxWave) {
            throw new InvalidSafetyRuleThresholdException(String.format(
                    "The caution wave threshold (%.2fm) must not exceed the danger threshold (%.2fm)", mergedCautionWave, mergedMaxWave));
        }

        // 3. Kiểm tra ngưỡng gió: caution <= max
        Double mergedCautionWind = request.getCautionWindSpeedKmh() != null ? request.getCautionWindSpeedKmh() : entity.getCautionWindSpeedKmh();
        Double mergedMaxWind = request.getMaxWindSpeedKmh() != null ? request.getMaxWindSpeedKmh() : entity.getMaxWindSpeedKmh();
        if (mergedCautionWind != null && mergedMaxWind != null && mergedCautionWind > mergedMaxWind) {
            throw new InvalidSafetyRuleThresholdException(String.format(
                    "The caution sustained-wind threshold (%.2f km/h) must not exceed the danger threshold (%.2f km/h)", mergedCautionWind, mergedMaxWind));
        }

        // 3b. Kiểm tra gió giật >= gió duy trì tối đa
        Double mergedMaxGust = request.getMaxWindGustKmh() != null ? request.getMaxWindGustKmh() : entity.getMaxWindGustKmh();
        if (mergedMaxWind != null && mergedMaxGust != null && mergedMaxGust < mergedMaxWind) {
            throw new InvalidSafetyRuleThresholdException(String.format(
                    "The danger wind-gust threshold (%.2f km/h) must not be lower than the danger sustained-wind threshold (%.2f km/h)",
                    mergedMaxGust, mergedMaxWind));
        }

        // 4. Kiểm tra định dạng danh sách mã WMO giông bão
        if (request.getFatalThunderstormCodes() != null) {
            validateAndNormalizeFatalThunderstormCodes(request.getFatalThunderstormCodes());
        }
    }

    /**
     * Validates comma-separated WMO thunderstorm weather codes (0..99) and normalizes whitespace and duplicates.
     */
    private String validateAndNormalizeFatalThunderstormCodes(String raw) {
        if (raw == null) {
            return null;
        }
        if (raw.isBlank()) {
            throw new InvalidSafetyRuleThresholdException("Fatal thunderstorm codes must not be blank");
        }
        String[] tokens = raw.split(",", -1);
        Set<Integer> codes = new LinkedHashSet<>();
        for (String rawToken : tokens) {
            String trimmed = rawToken.trim();
            if (trimmed.isEmpty()) {
                throw new InvalidSafetyRuleThresholdException("Fatal thunderstorm codes must not contain empty entries");
            }
            if (!trimmed.matches("\\d+")) {
                throw new InvalidSafetyRuleThresholdException("Invalid WMO weather code: " + trimmed);
            }
            final int code;
            try {
                code = Integer.parseInt(trimmed);
            } catch (NumberFormatException ex) {
                throw new InvalidSafetyRuleThresholdException("Invalid WMO weather code: " + trimmed);
            }
            if (code < 0 || code > 99) {
                throw new InvalidSafetyRuleThresholdException("WMO weather code must be between 0 and 99: " + code);
            }
            codes.add(code);
        }
        return codes.stream().map(String::valueOf).collect(Collectors.joining(","));
    }

    public CategorySafetyRule mapToDomain(CategorySafetyRuleJpaEntity entity) {
        if (entity == null) {
            return null;
        }
        return CategorySafetyRule.builder()
                .id(entity.getId())
                .categoryId(entity.getCategoryId())
                .categorySlug(entity.getCategorySlug())
                .categoryName(entity.getCategoryName())
                .cautionWaveHeightM(entity.getCautionWaveHeightM())
                .maxWaveHeightM(entity.getMaxWaveHeightM())
                .cautionWindSpeedKmh(entity.getCautionWindSpeedKmh())
                .maxWindSpeedKmh(entity.getMaxWindSpeedKmh())
                .maxWindGustKmh(entity.getMaxWindGustKmh())
                .maxOceanCurrentMs(entity.getMaxOceanCurrentMs())
                .minVisibilityM(entity.getMinVisibilityM())
                .fatalThunderstormCodes(entity.getFatalThunderstormCodes())
                .createdAt(entity.getCreatedAt())
                .updatedAt(entity.getUpdatedAt())
                .build();
    }

    public CategorySafetyRuleResponse mapToResponse(CategorySafetyRule rule) {
        if (rule == null) {
            return null;
        }
        return CategorySafetyRuleResponse.builder()
                .id(rule.getId())
                .categoryId(rule.getCategoryId())
                .categorySlug(rule.getCategorySlug())
                .categoryName(rule.getCategoryName())
                .cautionWaveHeightM(rule.getCautionWaveHeightM())
                .maxWaveHeightM(rule.getMaxWaveHeightM())
                .cautionWindSpeedKmh(rule.getCautionWindSpeedKmh())
                .maxWindSpeedKmh(rule.getMaxWindSpeedKmh())
                .maxWindGustKmh(rule.getMaxWindGustKmh())
                .maxOceanCurrentMs(rule.getMaxOceanCurrentMs())
                .minVisibilityM(rule.getMinVisibilityM())
                .fatalThunderstormCodes(rule.getFatalThunderstormCodes())
                .createdAt(rule.getCreatedAt())
                .updatedAt(rule.getUpdatedAt())
                .build();
    }
}
