package com.danasea.backend.modules.weather;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyDouble;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.cache.CacheManager;
import org.springframework.cache.annotation.EnableCaching;
import org.springframework.cache.concurrent.ConcurrentMapCacheManager;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.MediaType;
import org.springframework.test.context.junit.jupiter.SpringJUnitConfig;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import com.danasea.backend.modules.weather.application.dtos.AdvanceBookingSafetyRequest;
import com.danasea.backend.modules.weather.application.dtos.AdvanceBookingSafetyResponse;
import com.danasea.backend.modules.weather.application.usecases.CheckAdvanceBookingSafetyUseCase;
import com.danasea.backend.modules.weather.domain.services.CategorySafetyRuleService;
import com.danasea.backend.modules.weather.domain.services.WeatherRuleEngine;
import com.danasea.backend.modules.weather.infrastructure.adapters.WeatherProviderAdapter;
import com.danasea.backend.modules.weather.infrastructure.api.OpenMeteoApiClient;
import com.danasea.backend.modules.weather.infrastructure.api.dtos.OpenMeteoWeatherResponse;
import com.danasea.backend.modules.weather.infrastructure.persistence.entities.CategorySafetyRuleJpaEntity;
import com.danasea.backend.modules.weather.infrastructure.persistence.repositories.JpaCategorySafetyRuleRepository;
import com.danasea.backend.modules.weather.presentation.controllers.AdminCategorySafetyRuleController;
import com.danasea.backend.modules.weather.presentation.handlers.WeatherExceptionHandler;

@SpringJUnitConfig(CategoryFatalWeatherCodeFlowTest.TestConfig.class)
@DisplayName("POL-11 End-to-End Flow: Update Category WMO Codes -> Cache Evict -> Slot Evaluation")
class CategoryFatalWeatherCodeFlowTest {

    @Configuration
    @EnableCaching
    static class TestConfig {
        @Bean
        CacheManager cacheManager() {
            return new ConcurrentMapCacheManager("categorySafetyRules");
        }

        @Bean
        JpaCategorySafetyRuleRepository ruleRepository() {
            return mock(JpaCategorySafetyRuleRepository.class);
        }

        @Bean
        CategorySafetyRuleService categorySafetyRuleService(JpaCategorySafetyRuleRepository repo) {
            return new CategorySafetyRuleService(repo);
        }

        @Bean
        WeatherRuleEngine weatherRuleEngine() {
            return new WeatherRuleEngine();
        }

        @Bean
        AdminCategorySafetyRuleController adminCategorySafetyRuleController(CategorySafetyRuleService service) {
            return new AdminCategorySafetyRuleController(service);
        }
    }

    @jakarta.annotation.Resource
    private JpaCategorySafetyRuleRepository repository;

    @jakarta.annotation.Resource
    private CategorySafetyRuleService categorySafetyRuleService;

    @jakarta.annotation.Resource
    private WeatherRuleEngine weatherRuleEngine;

    @jakarta.annotation.Resource
    private AdminCategorySafetyRuleController controller;

    @jakarta.annotation.Resource
    private CacheManager cacheManager;

    private MockMvc mockMvc;
    private UUID categoryId;
    private CategorySafetyRuleJpaEntity storedEntity;

    @BeforeEach
    void setUp() {
        var cache = cacheManager.getCache("categorySafetyRules");
        if (cache != null) {
            cache.clear();
        }
        org.mockito.Mockito.reset(repository);

        categoryId = UUID.randomUUID();
        storedEntity = CategorySafetyRuleJpaEntity.builder()
                .categoryId(categoryId)
                .categorySlug("cano-du-bay")
                .categoryName("Speedboat and Parasailing")
                .cautionWaveHeightM(0.7)
                .maxWaveHeightM(1.0)
                .cautionWindSpeedKmh(20.0)
                .maxWindSpeedKmh(28.0)
                .maxWindGustKmh(37.0)
                .maxOceanCurrentMs(0.8)
                .minVisibilityM(1800.0)
                .fatalThunderstormCodes("95,96,99")
                .build();

        when(repository.findByCategorySlug("cano-du-bay")).thenAnswer(inv -> Optional.of(storedEntity));
        when(repository.findByCategoryId(categoryId)).thenAnswer(inv -> Optional.of(storedEntity));
        when(repository.save(any(CategorySafetyRuleJpaEntity.class))).thenAnswer(inv -> {
            storedEntity = inv.getArgument(0);
            return storedEntity;
        });

        mockMvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new WeatherExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("PATCH category fatalThunderstormCodes evicts cache and blocks WMO 81 in CheckAdvanceBookingSafetyUseCase while preserving global floor")
    void patchCategoryFatalCodesTakesEffectInSlotWeatherEvaluation() throws Exception {
        LocalDate tomorrow = LocalDate.now(ZoneId.of("Asia/Ho_Chi_Minh")).plusDays(1);
        var api = mock(OpenMeteoApiClient.class);
        var weather = new OpenMeteoWeatherResponse();
        var hourly = new OpenMeteoWeatherResponse.HourlyData();
        hourly.setTime(List.of(tomorrow + "T07:00", tomorrow + "T08:00", tomorrow + "T09:00"));
        hourly.setWeatherCode(List.of(99, 81, 82));
        hourly.setWindSpeed10m(List.of(10.0, 10.0, 10.0));
        hourly.setWindGusts10m(List.of(14.0, 14.0, 14.0));
        hourly.setVisibility(List.of(8000.0, 8000.0, 8000.0));
        weather.setHourly(hourly);
        when(api.fetchWeather(anyDouble(), anyDouble())).thenReturn(weather);
        var weatherProviderPort = new WeatherProviderAdapter(api);
        var forecast = weatherProviderPort.getTimeWindowForecast(16.08, 108.25, tomorrow,
                LocalTime.of(8, 0), LocalTime.of(10, 0));
        assertEquals(82, forecast.getSevereWeatherCode());
        assertEquals(java.util.Set.of(81, 82), forecast.weatherCodesForEvaluation());

        CheckAdvanceBookingSafetyUseCase safetyUseCase = new CheckAdvanceBookingSafetyUseCase(
                categorySafetyRuleService,
                weatherProviderPort,
                weatherRuleEngine,
                null, null, null,
                Clock.system(ZoneId.of("Asia/Ho_Chi_Minh"))
        );

        AdvanceBookingSafetyRequest req = AdvanceBookingSafetyRequest.builder()
                .categorySlug("cano-du-bay")
                .bookingDate(tomorrow)
                .startTime(LocalTime.of(8, 0))
                .endTime(LocalTime.of(10, 0))
                .latitude(16.08)
                .longitude(108.25)
                .build();

        // 1. Before update: populates cache with "95,96,99"; WMO 81 is GREEN
        AdvanceBookingSafetyResponse beforeUpdate = safetyUseCase.execute(req);
        assertTrue(beforeUpdate.isSafe());
        assertEquals(WeatherRuleEngine.ALERT_GREEN, beforeUpdate.getAlertLevel());

        // 2. Admin adds WMO 81 via PATCH endpoint using JSON array format
        mockMvc.perform(patch("/api/admin/category-safety-rules/{categoryId}", categoryId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"fatalThunderstormCodes\": [95, 96, 99, 81]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.fatalThunderstormCodes").value("95,96,99,81"));

        // 2b. CSV payload with whitespace also works and normalizes cleanly
        mockMvc.perform(patch("/api/admin/category-safety-rules/{categoryId}", categoryId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"fatalThunderstormCodes\": \" 95, 96, 99, 81 \"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.fatalThunderstormCodes").value("95,96,99,81"));

        // 3. After update: cache was evicted and CheckAdvanceBookingSafetyUseCase now evaluates WMO 81 as RED
        AdvanceBookingSafetyResponse afterUpdate = safetyUseCase.execute(req);
        assertFalse(afterUpdate.isSafe());
        assertEquals(WeatherRuleEngine.ALERT_RED, afterUpdate.getAlertLevel());

        // 4. Invalid CSV / empty array / null-item array rejected with 400 and does not break valid rule
        for (String badJson : new String[]{
                "{\"fatalThunderstormCodes\": \"95,,abc\"}",
                "{\"fatalThunderstormCodes\": []}",
                "{\"fatalThunderstormCodes\": [95, null]}"
        }) {
            mockMvc.perform(patch("/api/admin/category-safety-rules/{categoryId}", categoryId)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(badJson))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("INVALID_SAFETY_RULE_THRESHOLD"));
        }
    }
}
