package com.danasea.backend.modules.weather;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentCaptor.forClass;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.Collections;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.cache.concurrent.ConcurrentMapCacheManager;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import com.danasea.backend.modules.audit.application.api.AuditLogInternalApi;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.CategoryJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaCategoryRepository;
import com.danasea.backend.modules.weather.application.dtos.ApplySafetyRulePresetRequest;
import com.danasea.backend.modules.weather.application.dtos.UpdateCategorySafetyRuleRequest;
import com.danasea.backend.modules.weather.domain.exceptions.CategorySafetyRuleNotFoundException;
import com.danasea.backend.modules.weather.domain.exceptions.InvalidSafetyRuleThresholdException;
import com.danasea.backend.modules.weather.domain.models.CategorySafetyRule;
import com.danasea.backend.modules.weather.domain.services.CategorySafetyRuleService;
import com.danasea.backend.modules.weather.infrastructure.persistence.entities.CategorySafetyRuleJpaEntity;
import com.danasea.backend.modules.weather.infrastructure.persistence.repositories.JpaCategorySafetyRuleRepository;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;
import org.mockito.Mockito;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.cache.CacheManager;
import org.springframework.cache.annotation.EnableCaching;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.test.context.junit.jupiter.SpringJUnitConfig;

@ExtendWith(MockitoExtension.class)
@DisplayName("CategorySafetyRuleService Tests")
class CategorySafetyRuleServiceTest {

    @Mock
    private JpaCategorySafetyRuleRepository repository;

    private CategorySafetyRuleService service;

    private UUID categoryId;
    private CategorySafetyRuleJpaEntity sampleEntity;

    @BeforeEach
    void setUp() {
        service = new CategorySafetyRuleService(repository);
        categoryId = UUID.randomUUID();

        sampleEntity = CategorySafetyRuleJpaEntity.builder()
                .categoryId(categoryId)
                .categorySlug("cheo-sup-kayak")
                .categoryName("Chèo SUP & Kayak")
                .cautionWaveHeightM(0.50)
                .maxWaveHeightM(0.80)
                .cautionWindSpeedKmh(12.0)
                .maxWindSpeedKmh(20.0)
                .maxWindGustKmh(28.0)
                .maxOceanCurrentMs(0.30)
                .minVisibilityM(2000.0)
                .fatalThunderstormCodes("95,96,99")
                .build();
    }

    @Nested
    @DisplayName("Fallback Mechanism Tests (Zero 500 Errors)")
    class FallbackTests {

        @Test
        @DisplayName("DB trống rỗng -> Fallback về 6 quy tắc benchmark trong built-in REGISTRY")
        void getAllRules_whenDbEmpty_returnsRegistryFallback() {
            when(repository.findAll()).thenReturn(Collections.emptyList());

            List<CategorySafetyRule> rules = service.getAllRules();

            assertNotNull(rules);
            assertEquals(6, rules.size());
            assertTrue(rules.stream().anyMatch(r -> "cheo-sup-kayak".equals(r.getCategorySlug())));
            assertTrue(rules.stream().anyMatch(r -> "lan-ngam-san-ho".equals(r.getCategorySlug())));
            assertTrue(rules.stream().anyMatch(r -> "cano-du-bay".equals(r.getCategorySlug())));
        }

        @Test
        @DisplayName("DB gặp sự cố (DataAccessException) -> Fallback về REGISTRY mà không quăng lỗi")
        void getAllRules_whenDbError_returnsRegistryFallbackGracefully() {
            when(repository.findAll()).thenThrow(new DataAccessResourceFailureException("PostgreSQL connection refused"));

            List<CategorySafetyRule> rules = service.getAllRules();

            assertNotNull(rules);
            assertFalse(rules.isEmpty());
            assertEquals(6, rules.size());
        }

        @Test
        @DisplayName("Slug không có trong DB -> Fallback về quy tắc cụ thể trong REGISTRY")
        void getRuleByCategorySlug_whenNotFoundInDb_returnsRegistryRule() {
            when(repository.findByCategorySlug("cano-du-bay")).thenReturn(Optional.empty());

            CategorySafetyRule rule = service.getRuleByCategorySlug("cano-du-bay");

            assertNotNull(rule);
            assertEquals("cano-du-bay", rule.getCategorySlug());
            assertEquals(0.70, rule.getCautionWaveHeightM());
            assertEquals(1.00, rule.getMaxWaveHeightM());
        }

        @Test
        @DisplayName("Slug hoàn toàn lạ/không tồn tại -> Fallback về DEFAULT_RULE")
        void getRuleByCategorySlug_whenUnknownSlug_returnsDefaultRule() {
            when(repository.findByCategorySlug("unknown-marine-sport")).thenReturn(Optional.empty());

            CategorySafetyRule rule = service.getRuleByCategorySlug("unknown-marine-sport");

            assertNotNull(rule);
            assertEquals("default", rule.getCategorySlug());
            assertEquals(0.70, rule.getCautionWaveHeightM());
            assertEquals(1.20, rule.getMaxWaveHeightM());
        }

        @Test
        @DisplayName("DB lỗi khi tìm theo slug -> Fallback về REGISTRY mà không quăng exception")
        void getRuleByCategorySlug_whenDbError_returnsFallbackGracefully() {
            when(repository.findByCategorySlug("cheo-sup-kayak"))
                    .thenThrow(new DataAccessResourceFailureException("Timeout"));

            CategorySafetyRule rule = service.getRuleByCategorySlug("cheo-sup-kayak");

            assertNotNull(rule);
            assertEquals("cheo-sup-kayak", rule.getCategorySlug());
            assertEquals(0.80, rule.getMaxWaveHeightM());
        }
    }

    @Nested
    @DisplayName("Database Retrieval Tests")
    class DatabaseRetrievalTests {

        @Test
        @DisplayName("Lấy tất cả quy tắc từ DB thành công")
        void getAllRules_fromDb_success() {
            when(repository.findAll()).thenReturn(List.of(sampleEntity));

            List<CategorySafetyRule> rules = service.getAllRules();

            assertNotNull(rules);
            assertEquals(1, rules.size());
            assertEquals("cheo-sup-kayak", rules.get(0).getCategorySlug());
            assertEquals(0.80, rules.get(0).getMaxWaveHeightM());
        }

        @Test
        @DisplayName("Lấy quy tắc theo slug từ DB thành công")
        void getRuleByCategorySlug_fromDb_success() {
            when(repository.findByCategorySlug("cheo-sup-kayak")).thenReturn(Optional.of(sampleEntity));

            CategorySafetyRule rule = service.getRuleByCategorySlug("cheo-sup-kayak");

            assertNotNull(rule);
            assertEquals("cheo-sup-kayak", rule.getCategorySlug());
            assertEquals(0.80, rule.getMaxWaveHeightM());
            assertEquals(20.0, rule.getMaxWindSpeedKmh());
        }
    }

    @Nested
    @DisplayName("Update Safety Rule Tests & Validations")
    class UpdateSafetyRuleTests {

        @Test
        @DisplayName("Cập nhật ngưỡng an toàn thành công")
        void updateRule_success() {
            when(repository.findByCategoryId(categoryId)).thenReturn(Optional.of(sampleEntity));
            when(repository.save(any(CategorySafetyRuleJpaEntity.class))).thenAnswer(invocation -> invocation.getArgument(0));

            UpdateCategorySafetyRuleRequest request = UpdateCategorySafetyRuleRequest.builder()
                    .cautionWaveHeightM(0.60)
                    .maxWaveHeightM(0.90)
                    .cautionWindSpeedKmh(14.0)
                    .maxWindSpeedKmh(22.0)
                    .build();

            CategorySafetyRule updated = service.updateRule(categoryId, request);

            assertNotNull(updated);
            assertEquals(0.60, updated.getCautionWaveHeightM());
            assertEquals(0.90, updated.getMaxWaveHeightM());
            assertEquals(14.0, updated.getCautionWindSpeedKmh());
            assertEquals(22.0, updated.getMaxWindSpeedKmh());

            ArgumentCaptor<CategorySafetyRuleJpaEntity> captor = forClass(CategorySafetyRuleJpaEntity.class);
            verify(repository).save(captor.capture());
            assertEquals(0.60, captor.getValue().getCautionWaveHeightM());
            assertEquals(0.90, captor.getValue().getMaxWaveHeightM());
        }

        @Test
        @DisplayName("Lỗi xác thực: cautionWaveHeightM > maxWaveHeightM -> Ném InvalidSafetyRuleThresholdException")
        void updateRule_whenCautionWaveExceedsMaxWave_throwsException() {
            when(repository.findByCategoryId(categoryId)).thenReturn(Optional.of(sampleEntity));

            UpdateCategorySafetyRuleRequest request = UpdateCategorySafetyRuleRequest.builder()
                    .cautionWaveHeightM(1.20)
                    .maxWaveHeightM(0.80)
                    .build();

            InvalidSafetyRuleThresholdException ex = assertThrows(
                    InvalidSafetyRuleThresholdException.class,
                    () -> service.updateRule(categoryId, request)
            );
            assertTrue(ex.getMessage().contains("caution wave threshold"));
            verify(repository, never()).save(any());
        }

        @Test
        @DisplayName("Lỗi xác thực: Cập nhật cautionWaveHeightM đơn lẻ vượt quá max hiện có -> Bị chặn")
        void updateRule_whenSingleCautionWaveExceedsExistingMax_throwsException() {
            // sampleEntity maxWaveHeightM = 0.80
            when(repository.findByCategoryId(categoryId)).thenReturn(Optional.of(sampleEntity));

            UpdateCategorySafetyRuleRequest request = UpdateCategorySafetyRuleRequest.builder()
                    .cautionWaveHeightM(0.95)
                    .build();

            InvalidSafetyRuleThresholdException ex = assertThrows(
                    InvalidSafetyRuleThresholdException.class,
                    () -> service.updateRule(categoryId, request)
            );
            assertTrue(ex.getMessage().contains("caution wave threshold"));
        }

        @Test
        @DisplayName("Lỗi xác thực: cautionWindSpeedKmh > maxWindSpeedKmh -> Ném InvalidSafetyRuleThresholdException")
        void updateRule_whenCautionWindExceedsMaxWind_throwsException() {
            when(repository.findByCategoryId(categoryId)).thenReturn(Optional.of(sampleEntity));

            UpdateCategorySafetyRuleRequest request = UpdateCategorySafetyRuleRequest.builder()
                    .cautionWindSpeedKmh(30.0)
                    .maxWindSpeedKmh(20.0)
                    .build();

            InvalidSafetyRuleThresholdException ex = assertThrows(
                    InvalidSafetyRuleThresholdException.class,
                    () -> service.updateRule(categoryId, request)
            );
            assertTrue(ex.getMessage().contains("caution sustained-wind threshold"));
            verify(repository, never()).save(any());
        }

        @Test
        @DisplayName("Lỗi xác thực: Giá trị âm -> Ném InvalidSafetyRuleThresholdException")
        void updateRule_whenNegativeValue_throwsException() {
            when(repository.findByCategoryId(categoryId)).thenReturn(Optional.of(sampleEntity));

            UpdateCategorySafetyRuleRequest request = UpdateCategorySafetyRuleRequest.builder()
                    .maxWaveHeightM(-1.0)
                    .build();

            InvalidSafetyRuleThresholdException ex = assertThrows(
                    InvalidSafetyRuleThresholdException.class,
                    () -> service.updateRule(categoryId, request)
            );
            assertTrue(ex.getMessage().contains("must not be negative"));
            verify(repository, never()).save(any());
        }

        @Test
        @DisplayName("CategoryId không tồn tại trong DB -> Ném CategorySafetyRuleNotFoundException")
        void updateRule_whenNotFound_throwsNotFoundException() {
            UUID unknownId = UUID.randomUUID();
            when(repository.findByCategoryId(unknownId)).thenReturn(Optional.empty());
            when(repository.findById(unknownId)).thenReturn(Optional.empty());

            UpdateCategorySafetyRuleRequest request = UpdateCategorySafetyRuleRequest.builder()
                    .maxWaveHeightM(1.0)
                    .build();

            assertThrows(
                    CategorySafetyRuleNotFoundException.class,
                    () -> service.updateRule(unknownId, request)
            );
            verify(repository, never()).save(any());
        }

        @Test
        @DisplayName("Chuẩn hóa chuỗi fatalThunderstormCodes hợp lệ (loại khoảng trắng và trùng lặp)")
        void updateRule_normalizesValidFatalThunderstormCodes() {
            when(repository.findByCategoryId(categoryId)).thenReturn(Optional.of(sampleEntity));
            when(repository.save(any(CategorySafetyRuleJpaEntity.class))).thenAnswer(invocation -> invocation.getArgument(0));

            UpdateCategorySafetyRuleRequest request = UpdateCategorySafetyRuleRequest.builder()
                    .fatalThunderstormCodes(" 95, 96, 99, 82, 82 ")
                    .build();

            CategorySafetyRule updated = service.updateRule(categoryId, request);
            assertEquals("95,96,99,82", updated.getFatalThunderstormCodes());
        }

        @Test
        @DisplayName("Từ chối các chuỗi fatalThunderstormCodes rỗng, có dấu phẩy thừa, ngoài phạm vi 0..99 hoặc không phải số")
        void updateRule_rejectsInvalidFatalThunderstormCodes() {
            when(repository.findByCategoryId(categoryId)).thenReturn(Optional.of(sampleEntity));

            for (String badCodes : List.of("", "   ", "95,,96", ",95", "95,", "95,abc", "95.5", "-1,95", "+95", "95,100")) {
                UpdateCategorySafetyRuleRequest request = UpdateCategorySafetyRuleRequest.builder()
                        .fatalThunderstormCodes(badCodes)
                        .build();

                assertThrows(
                        InvalidSafetyRuleThresholdException.class,
                        () -> service.updateRule(categoryId, request),
                        "Expected rejection for fatalThunderstormCodes: '" + badCodes + "'"
                );
            }
            verify(repository, never()).save(any());
        }

        @Test
        @DisplayName("Lỗi xác thực: maxWindGustKmh < maxWindSpeedKmh -> Ném InvalidSafetyRuleThresholdException")
        void updateRule_whenMaxWindGustLowerThanMaxWindSpeed_throwsException() {
            when(repository.findByCategoryId(categoryId)).thenReturn(Optional.of(sampleEntity));

            // 1. Cập nhật đồng thời gió giật thấp hơn gió duy trì
            UpdateCategorySafetyRuleRequest bothRequest = UpdateCategorySafetyRuleRequest.builder()
                    .maxWindSpeedKmh(30.0)
                    .maxWindGustKmh(25.0)
                    .build();

            InvalidSafetyRuleThresholdException ex1 = assertThrows(
                    InvalidSafetyRuleThresholdException.class,
                    () -> service.updateRule(categoryId, bothRequest)
            );
            assertTrue(ex1.getMessage().contains("wind-gust threshold"));

            // 2. Chỉ nâng gió duy trì vượt quá gió giật hiện có (28.0 km/h)
            UpdateCategorySafetyRuleRequest windOnlyRequest = UpdateCategorySafetyRuleRequest.builder()
                    .maxWindSpeedKmh(29.0)
                    .build();

            InvalidSafetyRuleThresholdException ex2 = assertThrows(
                    InvalidSafetyRuleThresholdException.class,
                    () -> service.updateRule(categoryId, windOnlyRequest)
            );
            assertTrue(ex2.getMessage().contains("wind-gust threshold"));

            // 3. Chỉ hạ gió giật thấp hơn gió duy trì hiện có (20.0 km/h)
            UpdateCategorySafetyRuleRequest gustOnlyRequest = UpdateCategorySafetyRuleRequest.builder()
                    .maxWindGustKmh(18.0)
                    .build();

            InvalidSafetyRuleThresholdException ex3 = assertThrows(
                    InvalidSafetyRuleThresholdException.class,
                    () -> service.updateRule(categoryId, gustOnlyRequest)
            );
            assertTrue(ex3.getMessage().contains("wind-gust threshold"));
            verify(repository, never()).save(any());
        }

        @Test
        @DisplayName("Biên hợp lệ: maxWindGustKmh == maxWindSpeedKmh -> Lưu thành công")
        void updateRule_whenMaxWindGustEqualsMaxWindSpeed_succeeds() {
            when(repository.findByCategoryId(categoryId)).thenReturn(Optional.of(sampleEntity));
            when(repository.save(any(CategorySafetyRuleJpaEntity.class))).thenAnswer(invocation -> invocation.getArgument(0));

            UpdateCategorySafetyRuleRequest request = UpdateCategorySafetyRuleRequest.builder()
                    .maxWindSpeedKmh(28.0)
                    .maxWindGustKmh(28.0)
                    .build();

            CategorySafetyRule updated = service.updateRule(categoryId, request);
            assertEquals(28.0, updated.getMaxWindSpeedKmh());
            assertEquals(28.0, updated.getMaxWindGustKmh());
            verify(repository).save(any());
        }

        @Test
        @DisplayName("UPSERT: Danh mục chưa có rule trong DB nhưng có trong categories -> Tạo rule mới từ baseline")
        void updateRule_whenRuleMissingButCategoryExists_createsNewRuleFromDefaultBaseline() {
            JpaCategoryRepository categoryRepository = mock(JpaCategoryRepository.class);
            AuditLogInternalApi auditLogApi = mock(AuditLogInternalApi.class);
            CategorySafetyRuleService serviceWithDeps = new CategorySafetyRuleService(repository, categoryRepository, auditLogApi);

            UUID newCatId = UUID.randomUUID();
            CategoryJpaEntity categoryEntity = CategoryJpaEntity.builder()
                    .name("Câu cá biển")
                    .slug("cau-ca-bien")
                    .isActive(true)
                    .requiresSafetyCert(true)
                    .build();
            categoryEntity.setId(newCatId);

            when(repository.findByCategoryId(newCatId)).thenReturn(Optional.empty());
            when(repository.findById(newCatId)).thenReturn(Optional.empty());
            when(repository.findByCategorySlug("cau-ca-bien")).thenReturn(Optional.empty());
            when(categoryRepository.findById(newCatId)).thenReturn(Optional.of(categoryEntity));
            when(repository.save(any(CategorySafetyRuleJpaEntity.class))).thenAnswer(invocation -> invocation.getArgument(0));

            UpdateCategorySafetyRuleRequest request = UpdateCategorySafetyRuleRequest.builder()
                    .maxWaveHeightM(1.4)
                    .fatalThunderstormCodes("95, 96, 99, 82")
                    .build();

            UUID adminId = UUID.randomUUID();
            SecurityContextHolder.getContext().setAuthentication(
                    new UsernamePasswordAuthenticationToken(adminId.toString(), null, Collections.emptyList()));
            try {
                CategorySafetyRule created = serviceWithDeps.updateRule(newCatId, request);

                assertNotNull(created);
                assertNotNull(created.getId());
                assertEquals(newCatId, created.getCategoryId());
                assertEquals("cau-ca-bien", created.getCategorySlug());
                assertEquals("Câu cá biển", created.getCategoryName());
                assertEquals(1.4, created.getMaxWaveHeightM());
                // Kế thừa các trường chưa ghi đè từ DEFAULT_RULE
                assertEquals(0.7, created.getCautionWaveHeightM());
                assertEquals(28.0, created.getMaxWindSpeedKmh());
                assertEquals("95,96,99,82", created.getFatalThunderstormCodes());

                ArgumentCaptor<String> metaCaptor = forClass(String.class);
                verify(auditLogApi).recordTransactionalAuditLog(
                        eq(adminId),
                        eq("CATEGORY_SAFETY_RULE_CREATED"),
                        eq("CATEGORY_SAFETY_RULE"),
                        eq(created.getId()),
                        metaCaptor.capture()
                );
                assertTrue(metaCaptor.getValue().contains("cau-ca-bien"));
            } finally {
                SecurityContextHolder.clearContext();
            }
        }

        @Test
        @DisplayName("Cả rule và category đều không tồn tại -> Ném CategorySafetyRuleNotFoundException (404)")
        void updateRule_whenRuleAndCategoryBothMissing_throwsNotFoundException() {
            JpaCategoryRepository categoryRepository = mock(JpaCategoryRepository.class);
            CategorySafetyRuleService serviceWithDeps = new CategorySafetyRuleService(repository, categoryRepository, null);

            UUID missingId = UUID.randomUUID();
            when(repository.findByCategoryId(missingId)).thenReturn(Optional.empty());
            when(repository.findById(missingId)).thenReturn(Optional.empty());
            when(categoryRepository.findById(missingId)).thenReturn(Optional.empty());

            UpdateCategorySafetyRuleRequest request = UpdateCategorySafetyRuleRequest.builder()
                    .maxWaveHeightM(1.2)
                    .build();

            assertThrows(
                    CategorySafetyRuleNotFoundException.class,
                    () -> serviceWithDeps.updateRule(missingId, request)
            );
            verify(repository, never()).save(any());
        }

        @Test
        @DisplayName("Ghi Audit Log CATEGORY_SAFETY_RULE_UPDATED khi Admin đã xác thực cập nhật ngưỡng")
        void updateRule_recordsAuditLogWhenAdminAuthenticated() throws Exception {
            JpaCategoryRepository categoryRepository = mock(JpaCategoryRepository.class);
            AuditLogInternalApi auditLogApi = mock(AuditLogInternalApi.class);
            CategorySafetyRuleService serviceWithDeps = new CategorySafetyRuleService(repository, categoryRepository, auditLogApi);

            sampleEntity.setId(UUID.randomUUID());
            when(repository.findByCategoryId(categoryId)).thenReturn(Optional.of(sampleEntity));
            when(repository.save(any(CategorySafetyRuleJpaEntity.class))).thenAnswer(invocation -> invocation.getArgument(0));

            UUID adminId = UUID.randomUUID();
            SecurityContextHolder.getContext().setAuthentication(
                    new UsernamePasswordAuthenticationToken(adminId.toString(), null, Collections.emptyList()));
            try {
                UpdateCategorySafetyRuleRequest request = UpdateCategorySafetyRuleRequest.builder()
                        .cautionWaveHeightM(0.55)
                        .maxWaveHeightM(0.85)
                        .build();

                serviceWithDeps.updateRule(categoryId, request);

                ArgumentCaptor<String> metaCaptor = forClass(String.class);
                verify(auditLogApi).recordTransactionalAuditLog(
                        eq(adminId),
                        eq("CATEGORY_SAFETY_RULE_UPDATED"),
                        eq("CATEGORY_SAFETY_RULE"),
                        eq(sampleEntity.getId()),
                        metaCaptor.capture()
                );

                ObjectMapper mapper = JsonMapper.builder().build();
                JsonNode meta = mapper.readTree(metaCaptor.getValue());
                assertEquals("cheo-sup-kayak", meta.path("categorySlug").asText());
                assertEquals(0.50, meta.path("previous").path("cautionWaveHeightM").asDouble());
                assertEquals(0.55, meta.path("current").path("cautionWaveHeightM").asDouble());
                assertEquals(0.85, meta.path("current").path("maxWaveHeightM").asDouble());
                assertEquals(adminId.toString(), meta.path("updatedBy").asText());
            } finally {
                SecurityContextHolder.clearContext();
            }
        }
    }

    @Nested
    @DisplayName("Bulk Preset Apply Tests (MAX_OPEN_BOOKING / MIN_STRICT / DEFAULT_BENCHMARK)")
    class BulkPresetTests {

        @Test
        @DisplayName("Áp dụng MAX_OPEN_BOOKING -> UPSERT tất cả danh mục, đặt ngưỡng cao nhất và ghi Audit Log")
        void applyPreset_maxOpenBooking_upsertsAndAudits() throws Exception {
            JpaCategoryRepository categoryRepository = mock(JpaCategoryRepository.class);
            AuditLogInternalApi auditLogApi = mock(AuditLogInternalApi.class);
            CategorySafetyRuleService serviceWithDeps = new CategorySafetyRuleService(repository, categoryRepository, auditLogApi);

            sampleEntity.setId(UUID.randomUUID());
            CategoryJpaEntity existingCat = CategoryJpaEntity.builder()
                    .name("Chèo SUP & Kayak")
                    .slug("cheo-sup-kayak")
                    .isActive(true)
                    .requiresSafetyCert(true)
                    .build();
            existingCat.setId(categoryId);

            UUID newCatId = UUID.randomUUID();
            CategoryJpaEntity missingCat = CategoryJpaEntity.builder()
                    .name("Câu cá biển")
                    .slug("cau-ca-bien")
                    .isActive(true)
                    .requiresSafetyCert(true)
                    .build();
            missingCat.setId(newCatId);

            when(repository.findAll()).thenReturn(List.of(sampleEntity));
            when(categoryRepository.findAll()).thenReturn(List.of(existingCat, missingCat));
            when(repository.saveAll(any())).thenAnswer(invocation -> invocation.getArgument(0));

            UUID adminId = UUID.randomUUID();
            SecurityContextHolder.getContext().setAuthentication(
                    new UsernamePasswordAuthenticationToken(adminId.toString(), null, Collections.emptyList()));
            try {
                List<CategorySafetyRule> results = serviceWithDeps.applyPresetToAllCategories(
                        ApplySafetyRulePresetRequest.PresetMode.MAX_OPEN_BOOKING);

                assertEquals(2, results.size());
                for (CategorySafetyRule r : results) {
                    assertEquals(99.0, r.getCautionWaveHeightM());
                    assertEquals(99.0, r.getMaxWaveHeightM());
                    assertEquals(300.0, r.getCautionWindSpeedKmh());
                    assertEquals(300.0, r.getMaxWindSpeedKmh());
                    assertEquals(350.0, r.getMaxWindGustKmh());
                    assertEquals(20.0, r.getMaxOceanCurrentMs());
                    assertEquals(0.0, r.getMinVisibilityM());
                    assertEquals("95,96,99", r.getFatalThunderstormCodes());
                }

                ArgumentCaptor<String> metaCaptor = forClass(String.class);
                verify(auditLogApi).recordTransactionalAuditLog(
                        eq(adminId),
                        eq("CATEGORY_SAFETY_RULE_BULK_UPDATED"),
                        eq("CATEGORY_SAFETY_RULE"),
                        eq(sampleEntity.getId()),
                        metaCaptor.capture()
                );
                ObjectMapper mapper = JsonMapper.builder().build();
                JsonNode meta = mapper.readTree(metaCaptor.getValue());
                assertEquals("MAX_OPEN_BOOKING", meta.path("mode").asText());
                assertEquals(2, meta.path("affectedCount").asInt());
                assertEquals(99.0, meta.path("appliedThresholds").path("maxWaveHeightM").asDouble());
            } finally {
                SecurityContextHolder.clearContext();
            }
        }

        @Test
        @DisplayName("Áp dụng MIN_STRICT -> Đặt toàn bộ ngưỡng về mức thấp nhất (chặn tối đa)")
        void applyPreset_minStrict_setsMinimumThresholds() {
            when(repository.findAll()).thenReturn(List.of(sampleEntity));
            when(repository.saveAll(any())).thenAnswer(invocation -> invocation.getArgument(0));

            List<CategorySafetyRule> results = service.applyPresetToAllCategories(
                    ApplySafetyRulePresetRequest.PresetMode.MIN_STRICT);

            assertEquals(1, results.size());
            CategorySafetyRule strict = results.get(0);
            assertEquals(0.0, strict.getCautionWaveHeightM());
            assertEquals(0.0, strict.getMaxWaveHeightM());
            assertEquals(0.0, strict.getCautionWindSpeedKmh());
            assertEquals(0.0, strict.getMaxWindSpeedKmh());
            assertEquals(0.0, strict.getMaxWindGustKmh());
            assertEquals(0.0, strict.getMaxOceanCurrentMs());
            assertEquals(50000.0, strict.getMinVisibilityM());
            assertEquals("95,96,99", strict.getFatalThunderstormCodes());
        }

        @Test
        @DisplayName("Áp dụng DEFAULT_BENCHMARK -> Khôi phục chuẩn ASTM/PADI theo slug danh mục")
        void applyPreset_defaultBenchmark_restoresRegistryBaseline() {
            sampleEntity.setCautionWaveHeightM(99.0);
            sampleEntity.setMaxWaveHeightM(99.0);
            sampleEntity.setMaxWindGustKmh(350.0);
            when(repository.findAll()).thenReturn(List.of(sampleEntity));
            when(repository.saveAll(any())).thenAnswer(invocation -> invocation.getArgument(0));

            List<CategorySafetyRule> results = service.applyPresetToAllCategories(
                    ApplySafetyRulePresetRequest.PresetMode.DEFAULT_BENCHMARK);

            assertEquals(1, results.size());
            CategorySafetyRule restored = results.get(0);
            assertEquals(0.50, restored.getCautionWaveHeightM());
            assertEquals(0.80, restored.getMaxWaveHeightM());
            assertEquals(12.0, restored.getCautionWindSpeedKmh());
            assertEquals(20.0, restored.getMaxWindSpeedKmh());
            assertEquals(28.0, restored.getMaxWindGustKmh());
            assertEquals(0.30, restored.getMaxOceanCurrentMs());
            assertEquals(2000.0, restored.getMinVisibilityM());
            assertEquals("95,96,99", restored.getFatalThunderstormCodes());
        }

        @Test
        @DisplayName("Áp dụng Preset với mode null -> Ném InvalidSafetyRuleThresholdException")
        void applyPreset_nullMode_throwsException() {
            assertThrows(
                    InvalidSafetyRuleThresholdException.class,
                    () -> service.applyPresetToAllCategories(null)
            );
            verify(repository, never()).saveAll(any());
        }
    }

    @Configuration
    @EnableCaching
    static class CacheTestConfig {
        @Bean
        public CacheManager cacheManager() {
            return new ConcurrentMapCacheManager("categorySafetyRules");
        }

        @Bean
        public CategorySafetyRuleService cachedCategoryService(JpaCategorySafetyRuleRepository repo) {
            return new CategorySafetyRuleService(repo);
        }

        @Bean
        public JpaCategorySafetyRuleRepository mockRepository() {
            return Mockito.mock(JpaCategorySafetyRuleRepository.class);
        }
    }

    @SpringJUnitConfig(CacheTestConfig.class)
    @Nested
    @DisplayName("Spring Cache Caching & Eviction Tests")
    class SpringCacheTests {

        @Autowired
        private CategorySafetyRuleService cachedCategoryService;

        @Autowired
        private JpaCategorySafetyRuleRepository mockRepository;

        @Autowired
        private CacheManager testCacheManager;

        @BeforeEach
        void clearCache() {
            var cache = testCacheManager.getCache("categorySafetyRules");
            if (cache != null) {
                cache.clear();
            }
            Mockito.reset(mockRepository);
        }

        @Test
        @DisplayName("Gọi getAllRules 2 lần liên tiếp -> Chỉ truy vấn DB 1 lần (Lần 2 ăn Cache)")
        void getAllRules_isCached() {
            when(mockRepository.findAll()).thenReturn(List.of(sampleEntity));

            var rules1 = cachedCategoryService.getAllRules();
            var rules2 = cachedCategoryService.getAllRules();

            assertEquals(1, rules1.size());
            assertEquals(1, rules2.size());
            verify(mockRepository, times(1)).findAll();
        }

        @Test
        @DisplayName("Khi updateRule -> Toàn bộ Cache 'categorySafetyRules' bị xóa (Evicted)")
        void updateRule_evictsCache() {
            when(mockRepository.findAll()).thenReturn(List.of(sampleEntity));
            when(mockRepository.findByCategoryId(categoryId)).thenReturn(Optional.of(sampleEntity));
            when(mockRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));

            // Populate cache
            cachedCategoryService.getAllRules();
            verify(mockRepository, times(1)).findAll();

            // Calling updateRule must evict cache
            UpdateCategorySafetyRuleRequest request = UpdateCategorySafetyRuleRequest.builder()
                    .maxWaveHeightM(1.0)
                    .build();
            cachedCategoryService.updateRule(categoryId, request);

            // Subsequent call must query DB again
            cachedCategoryService.getAllRules();
            verify(mockRepository, times(2)).findAll();
        }
    }
}
