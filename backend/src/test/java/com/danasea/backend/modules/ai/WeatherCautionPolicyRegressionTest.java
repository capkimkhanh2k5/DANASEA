package com.danasea.backend.modules.ai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.danasea.backend.modules.ai.application.ports.AiExtendedInsightStorePort;
import com.danasea.backend.modules.ai.application.ports.DecisionModelPort;
import com.danasea.backend.modules.ai.application.ports.ItineraryStorePort;
import com.danasea.backend.modules.ai.application.ports.TravelDataPort;
import com.danasea.backend.modules.ai.application.ports.TravelWeatherPort;
import com.danasea.backend.modules.ai.application.ports.VendorAiDataPort;
import com.danasea.backend.modules.ai.application.ports.VendorAiDataPort.VendorProfile;
import com.danasea.backend.modules.ai.application.ports.VendorAiDataPort.VendorSlotItem;
import com.danasea.backend.modules.ai.application.usecases.DiscoverServicesUseCase;
import com.danasea.backend.modules.ai.application.usecases.MarineSlotWeather;
import com.danasea.backend.modules.ai.application.usecases.PlanItineraryUseCase;
import com.danasea.backend.modules.ai.application.usecases.VendorSlotAdvisorUseCase;
import com.danasea.backend.modules.ai.application.usecases.WeatherAwareUseCase;
import com.danasea.backend.modules.ai.domain.models.DecisionResult;
import com.danasea.backend.modules.ai.domain.models.TravelContext;
import com.danasea.backend.modules.ai.infrastructure.adapters.TravelWeatherAdapter;
import com.danasea.backend.modules.service.application.api.AiCatalogReadApi;
import com.danasea.backend.modules.service.application.api.AiCatalogReadApi.Option;
import com.danasea.backend.modules.service.application.api.AiCatalogReadApi.PublishedService;
import com.danasea.backend.modules.service.application.api.AiCatalogReadApi.Slot;
import com.danasea.backend.modules.weather.application.dtos.AdvanceBookingSafetyResponse;
import com.danasea.backend.modules.weather.application.dtos.WeatherInfoDto.TimeWindowForecast;
import com.danasea.backend.modules.weather.application.usecases.CheckAdvanceBookingSafetyUseCase;
import com.danasea.backend.shared.i18n.SupportedLanguage;

import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

@DisplayName("POL-13: Weather Caution (YELLOW) Preservation Across Adapter, Advisor, Search & Itinerary")
class WeatherCautionPolicyRegressionTest {

    private CheckAdvanceBookingSafetyUseCase safetyUseCase;
    private TravelWeatherAdapter travelWeatherAdapter;
    private AiCatalogReadApi catalogReadApi;
    private MarineSlotWeather marineSlotWeather;
    private VendorAiDataPort vendorAiData;
    private AiExtendedInsightStorePort insightStore;
    private VendorSlotAdvisorUseCase slotAdvisorUseCase;

    private UUID vendorUserId;
    private UUID vendorId;
    private UUID serviceId;
    private UUID optionId;
    private LocalDate tomorrow;
    private PublishedService supService;

    @BeforeEach
    void setUp() {
        safetyUseCase = mock(CheckAdvanceBookingSafetyUseCase.class);
        travelWeatherAdapter = new TravelWeatherAdapter(safetyUseCase);
        catalogReadApi = mock(AiCatalogReadApi.class);
        marineSlotWeather = new MarineSlotWeather(catalogReadApi, travelWeatherAdapter);
        vendorAiData = mock(VendorAiDataPort.class);
        insightStore = mock(AiExtendedInsightStorePort.class);
        ObjectMapper mapper = JsonMapper.builder().build();
        slotAdvisorUseCase = new VendorSlotAdvisorUseCase(vendorAiData, marineSlotWeather, insightStore, mapper);

        vendorUserId = UUID.randomUUID();
        vendorId = UUID.randomUUID();
        serviceId = UUID.randomUUID();
        optionId = UUID.randomUUID();
        tomorrow = LocalDate.now(TravelContext.ZONE).plusDays(1);

        supService = new PublishedService(
                serviceId,
                vendorId,
                "Chèo SUP Bình Minh Mỹ Khê",
                "SUP experience",
                UUID.randomUUID(),
                "Chèo SUP & Kayak",
                "cheo-sup-kayak",
                "Mỹ Khê, Sơn Trà",
                16.06,
                108.25,
                120,
                true,
                new BigDecimal("4.8"),
                20,
                List.of()
        );

        when(vendorAiData.findProfileByUserId(vendorUserId)).thenReturn(
                Optional.of(new VendorProfile(vendorId, vendorUserId, "Danasea SUP Club",
                        new BigDecimal("4.8"), 20, "GOLD")));
        when(catalogReadApi.metadata(eq(serviceId), any())).thenReturn(supService);
    }

    @Test
    @DisplayName("Valid non-provisional YELLOW at exact 85% occupancy -> Adapter CAUTION, Advisor MODERATE + WEATHER_WATCH")
    void validYellowAt85PercentOccupancyRemainsCautionAndBlocksExpansion() {
        UUID slotId = UUID.randomUUID();
        Slot slot = new Slot(slotId, tomorrow, LocalTime.of(8, 0), LocalTime.of(10, 0), 3);
        VendorSlotItem slotItem = new VendorSlotItem(
                slotId, serviceId, supService.name(), tomorrow,
                LocalTime.of(8, 0), LocalTime.of(10, 0), 20, 17, "OPEN"); // 17/20 = 85.0%
        when(vendorAiData.listUpcomingSlots(eq(vendorId), any(), eq(7))).thenReturn(List.of(slotItem));

        Instant now = Instant.now();
        when(safetyUseCase.checkBySlotId(slotId)).thenReturn(
                AdvanceBookingSafetyResponse.builder()
                        .isSafe(true)
                        .alertLevel("YELLOW")
                        .isProvisional(false)
                        .estimatedMarine(false)
                        .warningMessage("CAUTION ALERT: Wave height 0.6m exceeds the caution threshold (0.5m).")
                        .dataCoverage("FULL_MARINE_AND_METEOROLOGY")
                        .maxWaveHeightM(0.8)
                        .maxWindSpeedKmh(20.0)
                        .maxWindGustKmh(28.0)
                        .ruleMinVisibilityM(2000.0)
                        .forecast(TimeWindowForecast.builder()
                                .provider("open-meteo")
                                .sourceFetchedAt(now.minusSeconds(120))
                                .validUntil(now.plusSeconds(3600))
                                .peakWaveHeight(0.6)
                                .peakWindSpeed(14.0)
                                .peakWindGust(18.0)
                                .minVisibility(5000.0)
                                .build())
                        .build()
        );

        var assessment = travelWeatherAdapter.assess(supService, slot);
        assertThat(assessment.status()).isEqualTo("CAUTION");
        assertThat(assessment.acceptable()).isTrue();
        assertThat(assessment.provisional()).isFalse();
        assertThat(assessment.alertLevel()).isEqualTo("YELLOW");
        assertThat(assessment.requiresRevalidation()).isTrue();

        assertThat(marineSlotWeather.assess(serviceId, slot, SupportedLanguage.VI))
                .isEqualTo(MarineSlotWeather.Status.CAUTION);

        var advisorResult = slotAdvisorUseCase.execute(vendorUserId, serviceId, 7, SupportedLanguage.VI);
        assertThat(advisorResult.totalSlotsEvaluated()).isEqualTo(1);
        assertThat(advisorResult.highDemandSlotsCount()).isEqualTo(1);
        assertThat(advisorResult.weatherRiskSlotsCount()).isEqualTo(1);

        var rec = advisorResult.recommendations().getFirst();
        assertThat(rec.occupancyRate()).isEqualTo(85.0);
        assertThat(rec.weatherRiskLevel()).isEqualTo("MODERATE");
        assertThat(rec.recommendationType()).isEqualTo("WEATHER_WATCH");
    }

    @Test
    @DisplayName("Valid non-provisional GREEN at exact 85% occupancy -> Adapter ACCEPTABLE, Advisor SAFE + EXPAND_CAPACITY")
    void validGreenAt85PercentOccupancyAllowsCapacityExpansion() {
        UUID slotId = UUID.randomUUID();
        Slot slot = new Slot(slotId, tomorrow, LocalTime.of(8, 0), LocalTime.of(10, 0), 3);
        VendorSlotItem slotItem = new VendorSlotItem(
                slotId, serviceId, supService.name(), tomorrow,
                LocalTime.of(8, 0), LocalTime.of(10, 0), 20, 17, "OPEN"); // 17/20 = 85.0%
        when(vendorAiData.listUpcomingSlots(eq(vendorId), any(), eq(7))).thenReturn(List.of(slotItem));

        Instant now = Instant.now();
        when(safetyUseCase.checkBySlotId(slotId)).thenReturn(
                AdvanceBookingSafetyResponse.builder()
                        .isSafe(true)
                        .alertLevel("GREEN")
                        .isProvisional(false)
                        .estimatedMarine(false)
                        .warningMessage("Conditions are suitable.")
                        .dataCoverage("FULL_MARINE_AND_METEOROLOGY")
                        .forecast(TimeWindowForecast.builder()
                                .provider("open-meteo")
                                .sourceFetchedAt(now.minusSeconds(120))
                                .validUntil(now.plusSeconds(3600))
                                .peakWaveHeight(0.3)
                                .peakWindSpeed(8.0)
                                .build())
                        .build()
        );

        var assessment = travelWeatherAdapter.assess(supService, slot);
        assertThat(assessment.status()).isEqualTo("ACCEPTABLE");
        assertThat(assessment.acceptable()).isTrue();
        assertThat(assessment.provisional()).isFalse();
        assertThat(assessment.alertLevel()).isEqualTo("GREEN");
        assertThat(assessment.requiresRevalidation()).isFalse();

        assertThat(marineSlotWeather.assess(serviceId, slot, SupportedLanguage.VI))
                .isEqualTo(MarineSlotWeather.Status.ACCEPTABLE);

        var advisorResult = slotAdvisorUseCase.execute(vendorUserId, serviceId, 7, SupportedLanguage.VI);
        assertThat(advisorResult.weatherRiskSlotsCount()).isZero();
        var rec = advisorResult.recommendations().getFirst();
        assertThat(rec.occupancyRate()).isEqualTo(85.0);
        assertThat(rec.weatherRiskLevel()).isEqualTo("SAFE");
        assertThat(rec.recommendationType()).isEqualTo("EXPAND_CAPACITY");
    }

    @Test
    @DisplayName("Expired/STALE forecast at 85% occupancy -> Adapter STALE, Advisor UNKNOWN + WEATHER_WATCH")
    void expiredForecastAt85PercentRemainsUnknownAndWatch() {
        UUID slotId = UUID.randomUUID();
        Slot slot = new Slot(slotId, tomorrow, LocalTime.of(8, 0), LocalTime.of(10, 0), 3);
        VendorSlotItem slotItem = new VendorSlotItem(
                slotId, serviceId, supService.name(), tomorrow,
                LocalTime.of(8, 0), LocalTime.of(10, 0), 20, 17, "OPEN");
        when(vendorAiData.listUpcomingSlots(eq(vendorId), any(), eq(7))).thenReturn(List.of(slotItem));

        Instant now = Instant.now();
        when(safetyUseCase.checkBySlotId(slotId)).thenReturn(
                AdvanceBookingSafetyResponse.builder()
                        .isSafe(true)
                        .alertLevel("YELLOW")
                        .isProvisional(false)
                        .estimatedMarine(false)
                        .forecast(TimeWindowForecast.builder()
                                .provider("open-meteo")
                                .sourceFetchedAt(now.minusSeconds(7200))
                                .validUntil(now.minusSeconds(60))
                                .peakWaveHeight(0.6)
                                .peakWindSpeed(14.0)
                                .build())
                        .build()
        );

        var assessment = travelWeatherAdapter.assess(supService, slot);
        assertThat(assessment.status()).isEqualTo("STALE");
        assertThat(assessment.acceptable()).isFalse();
        assertThat(assessment.requiresRevalidation()).isTrue();

        assertThat(marineSlotWeather.assess(serviceId, slot, SupportedLanguage.VI))
                .isEqualTo(MarineSlotWeather.Status.UNKNOWN);

        var advisorResult = slotAdvisorUseCase.execute(vendorUserId, serviceId, 7, SupportedLanguage.VI);
        var rec = advisorResult.recommendations().getFirst();
        assertThat(rec.weatherRiskLevel()).isEqualTo("UNKNOWN");
        assertThat(rec.recommendationType()).isEqualTo("WEATHER_WATCH");
    }

    @Test
    @DisplayName("MarineSlotWeather defense-in-depth maps ACCEPTABLE + YELLOW directly to CAUTION")
    void marineSlotWeatherMapsLegacyAcceptableYellowAssessmentToCaution() {
        TravelWeatherPort weatherPort = mock(TravelWeatherPort.class);
        MarineSlotWeather guarded = new MarineSlotWeather(catalogReadApi, weatherPort);
        Slot slot = new Slot(UUID.randomUUID(), tomorrow, LocalTime.of(9, 0), LocalTime.of(11, 0), 5);
        when(weatherPort.assess(supService, slot)).thenReturn(
                new TravelWeatherPort.Assessment("ACCEPTABLE", true, false, "YELLOW", "Caution", "FULL",
                        "open-meteo", Instant.now(), Instant.now(), Instant.now().plusSeconds(600),
                        "Asia/Ho_Chi_Minh", Map.of(), Map.of(), false));

        assertThat(guarded.assess(serviceId, slot, SupportedLanguage.EN))
                .isEqualTo(MarineSlotWeather.Status.CAUTION);
    }

    @Test
    @DisplayName("Customer Search, Itinerary Planner & WeatherAwareUseCase preserve CAUTION while blocking STALE/UNSAFE")
    void customerSearchItineraryAndWeatherAwarePreserveCaution() {
        UUID yellowSlotId = UUID.randomUUID();
        UUID greenSlotId = UUID.randomUUID();
        UUID staleSlotId = UUID.randomUUID();
        UUID unsafeSlotId = UUID.randomUUID();

        Slot yellowSlot = new Slot(yellowSlotId, tomorrow, LocalTime.of(8, 0), LocalTime.of(9, 0), 5);
        Slot greenSlot = new Slot(greenSlotId, tomorrow, LocalTime.of(10, 0), LocalTime.of(11, 0), 5);
        Slot staleSlot = new Slot(staleSlotId, tomorrow, LocalTime.of(13, 0), LocalTime.of(14, 0), 5);
        Slot unsafeSlot = new Slot(unsafeSlotId, tomorrow, LocalTime.of(15, 0), LocalTime.of(16, 0), 5);

        Option option = new Option(optionId, "Standard", "PER_PERSON", new BigDecimal("250000"),
                2, new BigDecimal("500000"), "Gear", List.of(yellowSlot, greenSlot, staleSlot, unsafeSlot));
        PublishedService serviceWithSlots = new PublishedService(
                serviceId, vendorId, supService.name(), supService.description(),
                supService.categoryId(), supService.categoryName(), supService.categorySlug(),
                supService.address(), supService.latitude(), supService.longitude(), 60, true,
                supService.averageRating(), supService.reviewCount(), List.of(option));

        TravelDataPort travelData = mock(TravelDataPort.class);
        DecisionModelPort decisionModel = mock(DecisionModelPort.class);
        ItineraryStorePort itineraryStore = mock(ItineraryStorePort.class);
        when(decisionModel.decide(any(), any())).thenAnswer(inv ->
                DecisionResult.unavailable(inv.getArgument(0), "TEST_UNAVAILABLE"));
        when(travelData.search(any())).thenReturn(List.of(serviceWithSlots));
        when(travelData.find(eq(serviceId), any())).thenReturn(serviceWithSlots);

        Instant now = Instant.now();
        when(safetyUseCase.checkBySlotId(yellowSlotId)).thenReturn(
                AdvanceBookingSafetyResponse.builder()
                        .isSafe(true).alertLevel("YELLOW").isProvisional(false).estimatedMarine(false)
                        .warningMessage("Caution wave height")
                        .dataCoverage("FULL_MARINE_AND_METEOROLOGY")
                        .forecast(TimeWindowForecast.builder()
                                .sourceFetchedAt(now.minusSeconds(60)).validUntil(now.plusSeconds(3600))
                                .peakWaveHeight(0.6).peakWindSpeed(14.0).build())
                        .build());
        when(safetyUseCase.checkBySlotId(greenSlotId)).thenReturn(
                AdvanceBookingSafetyResponse.builder()
                        .isSafe(true).alertLevel("GREEN").isProvisional(false).estimatedMarine(false)
                        .warningMessage("Suitable")
                        .dataCoverage("FULL_MARINE_AND_METEOROLOGY")
                        .forecast(TimeWindowForecast.builder()
                                .sourceFetchedAt(now.minusSeconds(60)).validUntil(now.plusSeconds(3600))
                                .peakWaveHeight(0.3).peakWindSpeed(8.0).build())
                        .build());
        when(safetyUseCase.checkBySlotId(staleSlotId)).thenReturn(
                AdvanceBookingSafetyResponse.builder()
                        .isSafe(true).alertLevel("GREEN").isProvisional(false).estimatedMarine(false)
                        .forecast(TimeWindowForecast.builder()
                                .sourceFetchedAt(now.minusSeconds(7200)).validUntil(now.minusSeconds(30))
                                .peakWaveHeight(0.3).peakWindSpeed(8.0).build())
                        .build());
        when(safetyUseCase.checkBySlotId(unsafeSlotId)).thenReturn(
                AdvanceBookingSafetyResponse.builder()
                        .isSafe(false).alertLevel("RED").isProvisional(false).estimatedMarine(false)
                        .warningMessage("Unsafe wave height")
                        .dataCoverage("FULL_MARINE_AND_METEOROLOGY")
                        .forecast(TimeWindowForecast.builder()
                                .sourceFetchedAt(now.minusSeconds(60)).validUntil(now.plusSeconds(3600))
                                .peakWaveHeight(1.2).peakWindSpeed(25.0).build())
                        .build());

        DiscoverServicesUseCase discovery = new DiscoverServicesUseCase(travelData, decisionModel, travelWeatherAdapter);
        TravelContext searchCtx = new TravelContext("", null, null, 2, tomorrow, tomorrow,
                LocalTime.of(7, 0), LocalTime.of(18, 0), null, null, null, List.of(), 10, 3, true);

        var searchRes = discovery.execute(searchCtx, "SEARCH", SupportedLanguage.VI);
        assertThat(searchRes.candidates()).hasSize(1);
        List<UUID> returnedSlotIds = searchRes.candidates().getFirst().service().options().getFirst().slots()
                .stream().map(Slot::id).toList();
        assertThat(returnedSlotIds).containsExactly(yellowSlotId, greenSlotId);
        assertThat(returnedSlotIds).doesNotContain(staleSlotId, unsafeSlotId);

        // WeatherAwareUseCase must evaluate alternatives when slot is CAUTION
        WeatherAwareUseCase weatherAware = new WeatherAwareUseCase(discovery, travelWeatherAdapter);
        var slotCheck = weatherAware.execute(serviceId, optionId, yellowSlotId, searchCtx, SupportedLanguage.VI);
        assertThat(slotCheck.assessment().status()).isEqualTo("CAUTION");
        assertThat(slotCheck.alternatives()).extracting(alt -> alt.slot().id()).contains(greenSlotId);

        // Itinerary planner on a window containing ONLY the valid YELLOW slot
        PublishedService cautionOnlyService = new PublishedService(
                serviceId, vendorId, supService.name(), supService.description(),
                supService.categoryId(), supService.categoryName(), supService.categorySlug(),
                supService.address(), supService.latitude(), supService.longitude(), 60, true,
                supService.averageRating(), supService.reviewCount(),
                List.of(new Option(optionId, "Standard", "PER_PERSON", new BigDecimal("250000"),
                        2, new BigDecimal("500000"), "Gear", List.of(yellowSlot))));
        when(travelData.search(any())).thenReturn(List.of(cautionOnlyService));

        PlanItineraryUseCase planner = new PlanItineraryUseCase(discovery, travelWeatherAdapter, itineraryStore);
        TravelContext planCtx = new TravelContext("", null, null, 2, tomorrow, tomorrow,
                LocalTime.of(7, 0), LocalTime.of(10, 0), null, null, null, List.of(), 10, 3, true);
        var plan = planner.propose(planCtx, Set.of(), Set.of(), SupportedLanguage.VI);
        assertThat(plan.status()).isEqualTo("PROPOSED");
        assertThat(plan.items()).hasSize(1);
        assertThat(plan.items().getFirst().weatherStatus()).isEqualTo("CAUTION");
        assertThat(plan.items().getFirst().provisionalWeather()).isFalse();
        assertThat(plan.unresolvedConstraints()).contains("WEATHER_CAUTION_RECHECK_REQUIRED");
    }
}
