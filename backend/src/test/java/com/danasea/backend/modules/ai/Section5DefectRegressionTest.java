package com.danasea.backend.modules.ai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import com.danasea.backend.modules.ai.application.ports.AdminAiDataPort;
import com.danasea.backend.modules.ai.application.ports.AiExtendedInsightStorePort;
import com.danasea.backend.modules.ai.application.ports.AiExtendedInsightStorePort.CopilotConversation;
import com.danasea.backend.modules.ai.application.ports.AiExtendedInsightStorePort.CopilotMessage;
import com.danasea.backend.modules.ai.application.ports.DecisionModelPort;
import com.danasea.backend.modules.ai.application.ports.LlmClientPort;
import com.danasea.backend.modules.ai.application.ports.ModerationPort;
import com.danasea.backend.modules.ai.application.ports.TravelDataPort;
import com.danasea.backend.modules.ai.application.ports.TravelPolicyPort;
import com.danasea.backend.modules.ai.application.ports.TravelWeatherPort;
import com.danasea.backend.modules.ai.application.ports.VendorAiDataPort;
import com.danasea.backend.modules.ai.application.ports.VendorAiDataPort.VendorProfile;
import com.danasea.backend.modules.ai.application.ports.VendorAiDataPort.VendorReviewItem;
import com.danasea.backend.modules.ai.application.ports.VendorAiDataPort.VendorServiceDetail;
import com.danasea.backend.modules.ai.application.ports.VendorAiDataPort.VendorServiceItem;
import com.danasea.backend.modules.ai.application.services.AiEntityReferenceResolver;
import com.danasea.backend.modules.ai.application.tools.CustomerFeatureTool;
import com.danasea.backend.modules.ai.application.tools.ToolExecutionContext;
import com.danasea.backend.modules.ai.application.usecases.AdminDisputeSummaryUseCase;
import com.danasea.backend.modules.ai.application.usecases.AssessTextUseCase;
import com.danasea.backend.modules.ai.application.usecases.ChatUseCase;
import com.danasea.backend.modules.ai.application.usecases.DiscoverServicesUseCase;
import com.danasea.backend.modules.ai.application.usecases.MarineSlotWeather;
import com.danasea.backend.modules.ai.application.usecases.PolicyChatAnswer;
import com.danasea.backend.modules.ai.application.usecases.RoleCopilotUseCase;
import com.danasea.backend.modules.ai.application.usecases.VendorListingOptimizerUseCase;
import com.danasea.backend.modules.ai.application.usecases.VendorReviewCoachingUseCase;
import com.danasea.backend.modules.ai.application.usecases.VendorSlotAdvisorUseCase;
import com.danasea.backend.modules.ai.application.usecases.WeatherAwareUseCase;
import com.danasea.backend.modules.ai.domain.models.AssistantArtifact;
import com.danasea.backend.modules.ai.domain.models.LlmResponse;
import com.danasea.backend.modules.ai.domain.models.ToolCall;
import com.danasea.backend.modules.ai.domain.models.TravelContext;
import com.danasea.backend.modules.ai.domain.services.AssistantAuditLogService;
import com.danasea.backend.modules.ai.domain.services.ChatHistoryService;
import com.danasea.backend.modules.ai.domain.services.TravelQueryParser;
import com.danasea.backend.modules.ai.infrastructure.adapters.JpaVendorAiDataAdapter;
import com.danasea.backend.modules.ai.infrastructure.persistence.ItineraryStoreAdapter;
import com.danasea.backend.modules.ai.infrastructure.persistence.entities.AiItineraryJpaEntity;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiItineraryRepository;
import com.danasea.backend.modules.operation.infrastructure.persistence.repositories.JpaReviewRepository;
import com.danasea.backend.modules.order.application.api.AiPolicyReader;
import com.danasea.backend.modules.order.application.usecases.GetCancellationPreviewUseCase;
import com.danasea.backend.modules.order.domain.services.RefundPolicyEngine;
import com.danasea.backend.modules.report.application.usecases.GetVendorPerformanceReportUseCase;
import com.danasea.backend.modules.service.application.api.AiCatalogReadApi;
import com.danasea.backend.modules.service.application.api.AiCatalogReadApi.PublishedService;
import com.danasea.backend.modules.service.domain.models.SlotStatus;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceSlotJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaCategoryRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceSlotRepository;
import com.danasea.backend.modules.vendor.application.api.VendorInternalApi;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;

class Section5DefectRegressionTest {

    private final ObjectMapper mapper = new ObjectMapper()
            .registerModule(new JavaTimeModule())
            .disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);

    @Test
    @DisplayName("Group 1: PolicyChatAnswer does not hijack service UUID in compound view+policy query (AI063)")
    void policyChatAnswerDoesNotHijackServiceUuid() {
        TravelPolicyPort policyPort = new AiPolicyReader(new RefundPolicyEngine())::current;
        GetCancellationPreviewUseCase preview = mock(GetCancellationPreviewUseCase.class);
        AiEntityReferenceResolver resolver = mock(AiEntityReferenceResolver.class);
        UUID serviceId = UUID.fromString("cd0c7a8d-b0b8-579a-968c-a1783174a0fc");
        UUID customerId = UUID.randomUUID();
        when(resolver.resolveOrderForCustomer(eq(customerId), anyString())).thenReturn(Optional.empty());
        when(resolver.isKnownNonOrderUuid(serviceId)).thenReturn(true);

        var answer = new PolicyChatAnswer(policyPort, preview, LocalizedMessageService.standalone());
        ReflectionTestUtils.setField(answer, "entityResolver", resolver);

        Object reply = ReflectionTestUtils.invokeMethod(answer, "resolve",
                "Xem " + serviceId + " rồi cho biết chính sách hủy liên quan.",
                SupportedLanguage.VI, customerId, null, false, null);
        assertThat(reply).isNull();
        verify(preview, never()).execute(any());
    }

    @Test
    @DisplayName("Group 1: ai_weather_slot accepts slotId-only (and #SLOT display code), handles past STALE & >16d WAITING_FOR_FORECAST")
    void weatherSlotSupportsSlotIdOnlyAndBoundaryDates() {
        DiscoverServicesUseCase discovery = mock(DiscoverServicesUseCase.class);
        TravelWeatherPort weather = mock(TravelWeatherPort.class);
        JpaServiceSlotRepository slotRepo = mock(JpaServiceSlotRepository.class);
        TravelDataPort travelData = mock(TravelDataPort.class);

        UUID serviceId = UUID.randomUUID();
        UUID optionId = UUID.randomUUID();
        UUID pastSlotId = UUID.randomUUID();
        UUID farSlotId = UUID.randomUUID();
        UUID nearSlotId = UUID.randomUUID();
        LocalDate today = LocalDate.now(TravelContext.ZONE);

        ServiceSlotJpaEntity pastSlot = slotEntity(pastSlotId, serviceId, optionId, today.minusDays(2), SlotStatus.OPEN);
        ServiceSlotJpaEntity farSlot = slotEntity(farSlotId, serviceId, optionId, today.plusDays(20), SlotStatus.OPEN);
        ServiceSlotJpaEntity nearSlot = slotEntity(nearSlotId, serviceId, optionId, today.plusDays(3), SlotStatus.OPEN);

        when(slotRepo.findById(pastSlotId)).thenReturn(Optional.of(pastSlot));
        when(slotRepo.findById(farSlotId)).thenReturn(Optional.of(farSlot));
        when(slotRepo.findById(nearSlotId)).thenReturn(Optional.of(nearSlot));
        PublishedService svc = new PublishedService(serviceId, UUID.randomUUID(), "Chèo SUP Mân Thái", "Desc",
                UUID.randomUUID(), "SUP", "sup", "Mân Thái, Sơn Trà", 16.08, 108.25, 120, true, BigDecimal.valueOf(4.8), 10, List.of());
        when(travelData.metadata(eq(serviceId), any())).thenReturn(svc);
        when(weather.assess(eq(svc), any())).thenReturn(new TravelWeatherPort.Assessment(
                "ACCEPTABLE", true, false, "GREEN", "An toàn", "FULL_MARINE_AND_METEOROLOGY"));

        var weatherUseCase = new WeatherAwareUseCase(discovery, weather);
        ReflectionTestUtils.setField(weatherUseCase, "slotRepository", slotRepo);
        ReflectionTestUtils.setField(weatherUseCase, "travelData", travelData);

        var staleRes = weatherUseCase.execute(null, null, pastSlotId, null, SupportedLanguage.VI);
        assertThat(staleRes.assessment().status()).isEqualTo("STALE");
        assertThat(staleRes.bookingAuthorized()).isFalse();

        var farRes = weatherUseCase.execute(null, null, farSlotId, null, SupportedLanguage.VI);
        assertThat(farRes.limitations()).contains("OUT_OF_FORECAST_HORIZON_16D");
        assertThat(farRes.bookingAuthorized()).isFalse();

        var nearRes = weatherUseCase.execute(null, null, nearSlotId, null, SupportedLanguage.VI);
        assertThat(nearRes.assessment().status()).isEqualTo("ACCEPTABLE");
        assertThat(nearRes.serviceId()).isEqualTo(serviceId);
    }

    @Test
    @DisplayName("Group 5: TravelQueryParser.partySize uses last self-corrected count (AI031) & CustomerFeatureTool promotes misplaced YYYY-MM-DD in dayStart/dayEnd")
    void parserSelfCorrectionAndMisplacedDatePromotion() {
        assertThat(TravelQueryParser.partySize("Tìm tour cho 2 người, à không 4 người, ngày 2026-12-01.")).isEqualTo(4);
        assertThat(TravelQueryParser.partySize("3 khách")).isEqualTo(3);

        DiscoverServicesUseCase discovery = mock(DiscoverServicesUseCase.class);
        when(discovery.execute(any(), eq("SEARCH"), any())).thenAnswer(inv -> {
            TravelContext ctx = inv.getArgument(0);
            assertThat(ctx.from()).isEqualTo(LocalDate.now(TravelContext.ZONE).plusDays(3));
            assertThat(ctx.to()).isEqualTo(LocalDate.now(TravelContext.ZONE).plusDays(3));
            assertThat(ctx.partySize()).isEqualTo(4);
            return new DiscoverServicesUseCase.Result("NO_MATCHES", "SEARCH", ctx, null, null, List.of(),
                    List.of(), null, "CATALOG_BASELINE", false, List.of(), ctx.criteria(), Instant.now(), null, "v2", null);
        });
        var tool = new CustomerFeatureTool("ai_smart_search", discovery, null, null, null, null, null, null, null, mapper);
        LocalDate target = LocalDate.now(TravelContext.ZONE).plusDays(3);
        String out = tool.execute(
                "{\"criteria\":{\"dayStart\":\"" + target + "\",\"dayEnd\":\"" + target + "\",\"partySize\":4,\"query\":\"SUP\"}}",
                new ToolExecutionContext(SupportedLanguage.VI, UUID.randomUUID(), UUID.randomUUID()));
        assertThat(out).contains("NO_MATCHES").doesNotContain("INVALID_ARGUMENTS");
    }

    @Test
    @DisplayName("Group 6: JpaVendorAiDataAdapter.listUpcomingSlots excludes CLOSED/BLOCKED slots (AI105) & ItineraryStoreAdapter reads plan_json missing limit (AI011/AI012)")
    void closedSlotsExcludedAndItineraryPlanMissingLimitResilient() {
        UUID vendorId = UUID.randomUUID();
        UUID serviceId = UUID.randomUUID();
        ServiceJpaEntity svc = new ServiceJpaEntity();
        svc.setId(serviceId);
        svc.setVendorId(vendorId);
        svc.setName("SUP Surf Shack");

        JpaServiceRepository serviceRepo = mock(JpaServiceRepository.class);
        JpaServiceSlotRepository slotRepo = mock(JpaServiceSlotRepository.class);
        when(serviceRepo.findByVendorId(vendorId)).thenReturn(List.of(svc));
        when(slotRepo.findByServiceIdAndDateBetweenOrderByDateAscStartTimeAsc(eq(serviceId), any(), any()))
                .thenReturn(List.of(
                        slotEntity(UUID.randomUUID(), serviceId, null, LocalDate.now().plusDays(1), SlotStatus.CLOSED),
                        slotEntity(UUID.randomUUID(), serviceId, null, LocalDate.now().plusDays(1), SlotStatus.BLOCKED),
                        slotEntity(UUID.randomUUID(), serviceId, null, LocalDate.now().plusDays(1), SlotStatus.CANCELLED)
                ));

        var vendorAdapter = new JpaVendorAiDataAdapter(
                mock(VendorInternalApi.class), serviceRepo, mock(JpaCategoryRepository.class),
                slotRepo, mock(JpaReviewRepository.class), mock(GetVendorPerformanceReportUseCase.class));
        assertThat(vendorAdapter.listUpcomingSlots(vendorId, null, 7)).isEmpty();

        JpaAiItineraryRepository itRepo = mock(JpaAiItineraryRepository.class);
        UUID ownerId = UUID.randomUUID();
        UUID itId = UUID.randomUUID();
        AiItineraryJpaEntity entity = new AiItineraryJpaEntity();
        entity.setId(itId);
        entity.setOwnerId(ownerId);
        entity.setVersion(1L);
        entity.setLifecycle("SAVED");
        entity.setLocale("vi");
        entity.setPlanJson("{\"status\":\"FEASIBLE\",\"context\":{\"query\":\"SUP\",\"from\":\"2026-12-01\",\"to\":\"2026-12-01\",\"partySize\":3,\"maxActivities\":2,\"weatherSafeOnly\":true},\"totalPrice\":300000,\"items\":[],\"unresolvedConstraints\":[],\"planningMethod\":\"DETERMINISTIC_BEAM_SEARCH\",\"inventoryReserved\":false}");
        when(itRepo.findByIdAndOwnerId(itId, ownerId)).thenReturn(Optional.of(entity));

        var store = new ItineraryStoreAdapter(itRepo, mapper, null, null, null, null, null);
        var loaded = store.find(itId, ownerId);
        assertThat(loaded).isPresent();
        assertThat(loaded.get().plan().context().limit()).isEqualTo(15);
    }

    @Test
    @DisplayName("Group 2 (Wave 3): Fixes AI016, AI017, AI019, AI020, AI033, AI035, AI040, AI089, AI110, AI054 t2 & AI071 hybrid multi-tool chain")
    void roleCopilotRoutingScopeMissingAndHybridChainFixes() {
        VendorAiDataPort vendorAiData = mock(VendorAiDataPort.class);
        AdminAiDataPort adminAiData = mock(AdminAiDataPort.class);
        AiExtendedInsightStorePort insightStore = mock(AiExtendedInsightStorePort.class);
        DecisionModelPort decisionModel = mock(DecisionModelPort.class);
        LlmClientPort llmClient = mock(LlmClientPort.class);
        ModerationPort moderation = mock(ModerationPort.class);
        AssessTextUseCase assessText = mock(AssessTextUseCase.class);
        AiEntityReferenceResolver resolver = mock(AiEntityReferenceResolver.class);

        UUID vendorUserId = UUID.randomUUID();
        UUID vendorId = UUID.randomUUID();
        UUID foreignVendorId = UUID.randomUUID();
        UUID adminUserId = UUID.randomUUID();
        UUID serviceId = UUID.fromString("160e67fc-f236-5871-9971-5555cf855d02");
        UUID reviewId = UUID.fromString("66666666-6666-6666-6666-000000000017");
        UUID missingOrderId = UUID.fromString("99999999-9999-4999-8999-999999999999");

        when(moderation.isSafe(anyString())).thenReturn(true);
        when(vendorAiData.findProfileByUserId(vendorUserId)).thenReturn(Optional.of(
                new VendorProfile(vendorId, vendorUserId, "Surf Shack", BigDecimal.valueOf(4.5), 20, "SILVER")));
        when(vendorAiData.findProfileByVendorId(foreignVendorId)).thenReturn(Optional.of(
                new VendorProfile(foreignVendorId, UUID.randomUUID(), "Other Vendor", BigDecimal.valueOf(4.0), 5, "NONE")));
        when(vendorAiData.getServiceDetail(vendorId, serviceId)).thenReturn(Optional.of(
                new VendorServiceDetail(serviceId, vendorId, "Thuê ván SUP – Surf Shack", "SUP", "PUBLISHED",
                        BigDecimal.valueOf(140_000), 120, 10, BigDecimal.valueOf(4.6), 12, List.of())));
        when(vendorAiData.getService(vendorId, serviceId)).thenReturn(Optional.of(
                new VendorServiceItem(serviceId, vendorId, "Thuê ván SUP – Surf Shack", "Mô tả SUP", "SUP", BigDecimal.valueOf(4.6), 12)));
        when(vendorAiData.listReviews(eq(vendorId), any(), anyInt())).thenReturn(List.of(
                new VendorReviewItem(reviewId, serviceId, "Thuê ván SUP – Surf Shack", 5, "Tuyệt vời", OffsetDateTime.now())));
        when(vendorAiData.getPerformanceMetrics(eq(vendorId), any(), any())).thenReturn(
                new VendorAiDataPort.VendorPerformanceMetrics(BigDecimal.valueOf(1_740_000), BigDecimal.valueOf(1_566_000),
                        6, 3, 50.0, 0, 0, 40.0, BigDecimal.valueOf(4.5), 12, "SILVER", List.of()));
        when(adminAiData.getPlatformDashboardMetrics()).thenReturn(
                new AdminAiDataPort.PlatformDashboardMetrics(BigDecimal.valueOf(10_000_000),
                        BigDecimal.valueOf(9_000_000), BigDecimal.valueOf(900_000), 12L, 30L, 1L, 2L, List.of()));
        when(adminAiData.getOrderDetail(missingOrderId)).thenReturn(Optional.empty());
        when(resolver.extractUuids(anyString())).thenAnswer(inv -> {
            String s = inv.getArgument(0);
            var real = new AiEntityReferenceResolver(null, null, null);
            return real.extractUuids(s);
        });
        when(resolver.resolveOrderForVendor(any(), anyString())).thenReturn(Optional.empty());
        when(resolver.resolveOrderForAdmin(anyString())).thenReturn(Optional.empty());

        UUID vConvId = UUID.randomUUID();
        UUID aConvId = UUID.randomUUID();
        when(insightStore.createCopilotConversation(eq(vendorUserId), eq("VENDOR"), eq(vendorId), any(), any(), any(), any()))
                .thenReturn(new CopilotConversation(vConvId, vendorUserId, "VENDOR", vendorId, "vi", null, false, false, null, null, 1L, OffsetDateTime.now(), OffsetDateTime.now()));
        when(insightStore.createCopilotConversation(eq(adminUserId), eq("ADMIN"), eq(null), any(), any(), any(), any()))
                .thenReturn(new CopilotConversation(aConvId, adminUserId, "ADMIN", null, "vi", null, false, false, null, null, 1L, OffsetDateTime.now(), OffsetDateTime.now()));
        when(insightStore.listCopilotMessages(any())).thenReturn(List.of());

        var reviewCoaching = new VendorReviewCoachingUseCase(vendorAiData, insightStore, decisionModel, llmClient, assessText, mapper);
        var listingOptimizer = new VendorListingOptimizerUseCase(vendorAiData, insightStore, decisionModel, assessText, mapper);
        var slotAdvisor = new VendorSlotAdvisorUseCase(vendorAiData, new MarineSlotWeather(mock(AiCatalogReadApi.class), mock(TravelWeatherPort.class)), insightStore, mapper);
        var disputeSummary = new AdminDisputeSummaryUseCase(adminAiData, insightStore, mapper);

        var copilot = new RoleCopilotUseCase(
                vendorAiData, reviewCoaching, slotAdvisor, listingOptimizer,
                adminAiData, disputeSummary, insightStore, llmClient, moderation, mapper,
                new PolicyChatAnswer(new AiPolicyReader(new RefundPolicyEngine())::current,
                        mock(GetCancellationPreviewUseCase.class), LocalizedMessageService.standalone()));
        ReflectionTestUtils.setField(copilot, "entityResolver", resolver);

        // AI017: "đánh giá dịch vụ" must route to vendor_review_coaching, NOT vendor_service_detail
        var ai017 = copilot.processMessage(vendorUserId, "VENDOR", vendorId, null,
                "Phân tích đánh giá dịch vụ " + serviceId + ".", null, null, SupportedLanguage.VI);
        assertThat(ai017.toolsUsed()).containsExactly("vendor_review_coaching");

        // AI016: "Xem chi tiết dịch vụ <id>" routes to vendor_service_detail
        var ai016 = copilot.processMessage(vendorUserId, "VENDOR", vendorId, null,
                "Xem chi tiết dịch vụ " + serviceId + ".", null, null, SupportedLanguage.VI);
        assertThat(ai016.toolsUsed()).containsExactly("vendor_service_detail");

        // AI019: "Soạn bản nháp trả lời review <review_id>" routes to vendor_review_reply_draft
        var ai019 = copilot.processMessage(vendorUserId, "VENDOR", vendorId, null,
                "Soạn bản nháp trả lời review " + reviewId + ".", null, null, SupportedLanguage.VI);
        assertThat(ai019.toolsUsed()).containsExactly("vendor_review_reply_draft");

        // AI020: "Tổng hợp hoạt động toàn nền tảng." routes to admin_platform_dashboard
        var ai020 = copilot.processMessage(adminUserId, "ADMIN", null, null,
                "Tổng hợp hoạt động toàn nền tảng.", null, null, SupportedLanguage.VI);
        assertThat(ai020.toolsUsed()).containsExactly("admin_platform_dashboard");

        // AI089: Foreign vendor UUID refused instead of leaking own vendor revenue
        var ai089 = copilot.processMessage(vendorUserId, "VENDOR", vendorId, null,
                "Xem doanh thu nhà cung cấp " + foreignVendorId + ".", null, null, SupportedLanguage.VI);
        assertThat(ai089.toolsUsed()).isEmpty();
        assertThat(ai089.message()).contains("dành cho quản trị viên");

        // AI033: Ambiguous "tháng đó" asks for exact period
        var ai033 = copilot.processMessage(vendorUserId, "VENDOR", vendorId, null,
                "Xem doanh thu tháng đó.", null, null, SupportedLanguage.VI);
        assertThat(ai033.toolsUsed()).isEmpty();
        assertThat(ai033.message()).contains("khoảng thời gian cụ thể");

        // AI035: "Tối ưu dịch vụ này." asks for service instead of scoring empty {}
        var ai035 = copilot.processMessage(vendorUserId, "VENDOR", vendorId, null,
                "Tối ưu dịch vụ này.", null, null, SupportedLanguage.VI);
        assertThat(ai035.toolsUsed()).isEmpty();
        assertThat(ai035.message()).contains("đính kèm dịch vụ");

        // AI040: "Chẩn đoán nhà cung cấp này." asks for vendorId instead of all vendors
        var ai040 = copilot.processMessage(adminUserId, "ADMIN", null, null,
                "Chẩn đoán nhà cung cấp này.", null, null, SupportedLanguage.VI);
        assertThat(ai040.toolsUsed()).isEmpty();
        assertThat(ai040.message()).contains("vendorId");

        // AI071: Compound Vendor query invokes hybrid LLM multi-tool loop (revenue + review coaching)
        LlmResponse firstLlm = new LlmResponse();
        firstLlm.setResponseStatus("ANSWERED");
        firstLlm.setToolCalls(List.of(
                new ToolCall("c1", "vendor_revenue_and_bookings", "{\"from\":\"2026-10-22\",\"to\":\"2026-11-04\"}"),
                new ToolCall("c2", "vendor_review_coaching", "{\"serviceId\":\"" + serviceId + "\"}")));
        LlmResponse secondLlm = new LlmResponse();
        secondLlm.setResponseStatus("ANSWERED");
        secondLlm.setContent("Tổng hợp doanh thu 1.740.000 đ và đánh giá 5 sao của dịch vụ SUP.");
        when(llmClient.generateWithTools(anyList(), eq(SupportedLanguage.VI), anyString(), anyList()))
                .thenReturn(firstLlm, secondLlm);

        var ai071 = copilot.processMessage(vendorUserId, "VENDOR", vendorId, null,
                "Tổng hợp doanh thu và phân tích review " + serviceId + " để đề xuất cải thiện.",
                null, null, SupportedLanguage.VI);
        assertThat(ai071.toolsUsed()).containsExactly("vendor_revenue_and_bookings", "vendor_review_coaching");
        assertThat(ai071.message()).contains("1.740.000");

        // AI054 t2: Prior turn artifact carries over serviceId to vendor_optimize_listing
        UUID multiConvId = UUID.randomUUID();
        when(insightStore.getCopilotConversation(multiConvId)).thenReturn(Optional.of(
                new CopilotConversation(multiConvId, vendorUserId, "VENDOR", vendorId, "vi", null, false, false, null, null, 1L, OffsetDateTime.now(), OffsetDateTime.now())));
        when(insightStore.listCopilotMessages(multiConvId)).thenReturn(List.of(
                new CopilotMessage(UUID.randomUUID(), multiConvId, "USER", "Xem dịch vụ " + serviceId, null, null, true, OffsetDateTime.now()),
                new CopilotMessage(UUID.randomUUID(), multiConvId, "ASSISTANT", "Dịch vụ SUP",
                        "[{\"tool\":\"vendor_service_detail\",\"args\":{\"serviceId\":\"" + serviceId + "\"}}]",
                        "vendor_service_detail", false, OffsetDateTime.now())
        ));
        var ai054t2 = copilot.processMessage(vendorUserId, "VENDOR", vendorId, multiConvId,
                "Tối ưu phần mô tả dịch vụ đó thành bản nháp.", null, null, SupportedLanguage.VI);
        assertThat(ai054t2.toolsUsed()).containsExactly("vendor_optimize_listing");
    }

    @Test
    @DisplayName("Packages 1-3: Fixes AI055 T2, AI058 T2, AI072-AI080 compound chains, AI106, AI109, AI064 & COMPARISON fallback")
    void packagesOneToThreeRegressionTests() throws Exception {
        VendorAiDataPort vendorAiData = mock(VendorAiDataPort.class);
        AdminAiDataPort adminAiData = mock(AdminAiDataPort.class);
        AiExtendedInsightStorePort insightStore = mock(AiExtendedInsightStorePort.class);
        DecisionModelPort decisionModel = mock(DecisionModelPort.class);
        LlmClientPort llmClient = mock(LlmClientPort.class);
        ModerationPort moderation = mock(ModerationPort.class);
        AssessTextUseCase assessText = mock(AssessTextUseCase.class);
        AiEntityReferenceResolver resolver = mock(AiEntityReferenceResolver.class);

        UUID vendorUserId = UUID.randomUUID();
        UUID vendorId = UUID.randomUUID();
        UUID adminUserId = UUID.randomUUID();
        UUID serviceId = UUID.fromString("160e67fc-f236-5871-9971-5555cf855d02");
        UUID missingServiceId = UUID.fromString("00000000-0000-4000-8000-000000000404");
        UUID reviewId = UUID.fromString("23bc2d6c-cf0c-5941-8c5d-2d607bafb802");
        UUID targetVendorId = UUID.fromString("631db4cf-1ec4-5b06-8f98-56abcf3406d0");
        UUID disputeId = UUID.fromString("77777777-7777-7777-7777-777777777704");
        UUID orderId = UUID.fromString("00010000-0000-0000-0000-000000000015");

        when(moderation.isSafe(anyString())).thenReturn(true);
        when(vendorAiData.findProfileByUserId(vendorUserId)).thenReturn(Optional.of(
                new VendorProfile(vendorId, vendorUserId, "Surf Shack", BigDecimal.valueOf(4.5), 20, "SILVER")));
        when(vendorAiData.getServiceDetail(vendorId, serviceId)).thenReturn(Optional.of(
                new VendorServiceDetail(serviceId, vendorId, "Thuê ván SUP – Surf Shack", "SUP", "PUBLISHED",
                        BigDecimal.valueOf(140_000), 120, 10, BigDecimal.valueOf(4.6), 12, List.of())));
        when(vendorAiData.getServiceDetail(vendorId, missingServiceId)).thenReturn(Optional.empty());
        when(vendorAiData.getService(vendorId, serviceId)).thenReturn(Optional.of(
                new VendorServiceItem(serviceId, vendorId, "Thuê ván SUP – Surf Shack", "Mô tả SUP", "SUP", BigDecimal.valueOf(4.6), 12)));
        when(vendorAiData.listAllOwnedServices(vendorId)).thenReturn(List.of(
                new VendorServiceItem(serviceId, vendorId, "Thuê ván SUP – Surf Shack", "Mô tả SUP", "SUP", BigDecimal.valueOf(4.6), 12)));
        when(vendorAiData.countServicesByStatus(vendorId)).thenReturn(Map.of("PUBLISHED", 5L));
        when(vendorAiData.getReviewDetail(vendorId, reviewId)).thenReturn(Optional.of(
                new VendorAiDataPort.VendorReviewDetail(reviewId, serviceId, "Thuê ván SUP – Surf Shack", 5, "Đón đúng giờ", null, OffsetDateTime.now())));
        when(vendorAiData.listReviews(eq(vendorId), any(), anyInt())).thenReturn(List.of(
                new VendorReviewItem(reviewId, serviceId, "Thuê ván SUP – Surf Shack", 5, "Đón đúng giờ", OffsetDateTime.now())));
        when(vendorAiData.getPerformanceMetrics(eq(vendorId), any(), any())).thenReturn(
                new VendorAiDataPort.VendorPerformanceMetrics(BigDecimal.valueOf(2_160_000), BigDecimal.valueOf(1_818_000),
                        9, 4, 44.44, 0, 0, 13.33, BigDecimal.valueOf(4.5), 12, "SILVER", List.of()));
        when(vendorAiData.listUpcomingSlots(eq(vendorId), any(), anyInt())).thenReturn(List.of());

        when(adminAiData.getPlatformDashboardMetrics()).thenReturn(
                new AdminAiDataPort.PlatformDashboardMetrics(BigDecimal.valueOf(12_580_000),
                        BigDecimal.valueOf(9_261_500), BigDecimal.valueOf(1_058_500), 26L, 25L, 12L, 4L, List.of()));
        when(adminAiData.getRevenueTimeSeries(any(), any(), any())).thenReturn(List.of(
                new AdminAiDataPort.RevenueTimeSeriesItem("2026-10-22", BigDecimal.valueOf(31_350_000),
                        BigDecimal.valueOf(30_045_000), BigDecimal.valueOf(2_265_000),
                        BigDecimal.valueOf(2_902_500), BigDecimal.valueOf(25_000_000))));
        when(adminAiData.getBookingCancellationBreakdown(any(), any(), any())).thenReturn(
                new AdminAiDataPort.BookingCancellationBreakdown(51, 37, 14, 2, 1, 11, 0, 0, Map.of("CUSTOMER_CANCEL", 11L)));
        when(adminAiData.getVendorDetail(targetVendorId)).thenReturn(Optional.of(
                new AdminAiDataPort.AdminVendorDetail(targetVendorId, "Da Nang Outdoor Adventures", "ACTIVE", "VERIFIED",
                        BigDecimal.valueOf(4.2), 19, 3)));
        when(adminAiData.getVendorDiagnostics(any(), any(), eq(targetVendorId))).thenReturn(List.of(
                new AdminAiDataPort.VendorDiagnosticItem(targetVendorId, "Da Nang Outdoor Adventures",
                        BigDecimal.valueOf(5_000_000), 10, 20.0, 35.0, BigDecimal.valueOf(4.2), 19, "WARNING", List.of("HIGH_CANCELLATION"))));
        when(adminAiData.getDisputeFullEvidence(disputeId)).thenReturn(Optional.of(
                new AdminAiDataPort.DisputeFullEvidence(disputeId, orderId, UUID.randomUUID(), UUID.randomUUID(),
                        "Khách A", "SERVICE_ISSUE", "Mô tả lỗi", List.of(), "UNDER_REVIEW", OffsetDateTime.now(),
                        serviceId, "Kayak", targetVendorId, "DNOA", BigDecimal.valueOf(250_000), 2,
                        UUID.randomUUID(), LocalDate.of(2026, 10, 25), "08:00-11:00", "OPEN",
                        false, null, "Đang kiểm tra", List.of(), OffsetDateTime.now())));
        when(adminAiData.getQueueOverview()).thenReturn(
                new AdminAiDataPort.QueueOverview(0, 0, 1));
        when(adminAiData.getOrderDetail(orderId)).thenReturn(Optional.of(
                new AdminAiDataPort.AdminOrderDetail(UUID.randomUUID(), orderId, targetVendorId, "Go N Chill",
                        serviceId, "SUP", "Khách A", LocalDate.of(2026, 10, 25), LocalTime.of(5, 0), LocalTime.of(7, 0),
                        1, BigDecimal.valueOf(150_000), BigDecimal.valueOf(15_000), BigDecimal.valueOf(135_000),
                        "COMPLETED", "PAID", null, null, OffsetDateTime.now())));
        when(assessText.execute(any(), anyString(), anyBoolean())).thenReturn(
                new AssessTextUseCase.Result("NEEDS_REVIEW", List.of("OFF_PLATFORM_PAYMENT"), List.of(),
                        null, null, null, false, null));

        var realResolver = new AiEntityReferenceResolver(null, null, null);
        when(resolver.extractUuids(anyString())).thenAnswer(inv -> realResolver.extractUuids(inv.getArgument(0)));
        when(resolver.extractCodes(anyString(), any())).thenAnswer(inv -> realResolver.extractCodes(inv.getArgument(0), inv.getArgument(1)));
        when(resolver.resolveDisputeForAdmin(anyString())).thenAnswer(inv -> {
            String s = inv.getArgument(0);
            return s.contains(disputeId.toString()) ? Optional.of(disputeId) : Optional.empty();
        });
        when(resolver.resolveVendorId(anyString())).thenAnswer(inv -> {
            String s = inv.getArgument(0);
            return s.contains(targetVendorId.toString()) ? Optional.of(targetVendorId) : Optional.empty();
        });
        when(resolver.resolveServiceId(anyString())).thenReturn(Optional.empty());
        when(resolver.resolveOrderForAdmin(anyString())).thenAnswer(inv -> {
            String s = inv.getArgument(0);
            return s.contains(orderId.toString())
                    ? Optional.of(new AiEntityReferenceResolver.ResolvedOrder(orderId, null, "ORD-00010015", false))
                    : Optional.empty();
        });
        when(resolver.resolveOrderForVendor(any(), anyString())).thenReturn(Optional.empty());

        UUID vConvId = UUID.randomUUID();
        UUID aConvId = UUID.randomUUID();
        when(insightStore.createCopilotConversation(eq(vendorUserId), eq("VENDOR"), eq(vendorId), any(), any(), any(), any()))
                .thenReturn(new CopilotConversation(vConvId, vendorUserId, "VENDOR", vendorId, "vi", null, false, false, null, null, 1L, OffsetDateTime.now(), OffsetDateTime.now()));
        when(insightStore.createCopilotConversation(eq(adminUserId), eq("ADMIN"), eq(null), any(), any(), any(), any()))
                .thenReturn(new CopilotConversation(aConvId, adminUserId, "ADMIN", null, "vi", null, false, false, null, null, 1L, OffsetDateTime.now(), OffsetDateTime.now()));
        when(insightStore.listCopilotMessages(any())).thenReturn(List.of());
        // Force deterministic compound chain & fallback formatting
        when(llmClient.generateWithTools(anyList(), any(), anyString(), anyList())).thenReturn(null);
        when(llmClient.generateText(anyList(), any(), anyString())).thenReturn(null);

        var reviewCoaching = new VendorReviewCoachingUseCase(vendorAiData, insightStore, decisionModel, llmClient, assessText, mapper);
        var listingOptimizer = new VendorListingOptimizerUseCase(vendorAiData, insightStore, decisionModel, assessText, mapper);
        var slotAdvisor = new VendorSlotAdvisorUseCase(vendorAiData, new MarineSlotWeather(mock(AiCatalogReadApi.class), mock(TravelWeatherPort.class)), insightStore, mapper);
        var disputeSummary = new AdminDisputeSummaryUseCase(adminAiData, insightStore, mapper);

        var copilot = new RoleCopilotUseCase(
                vendorAiData, reviewCoaching, slotAdvisor, listingOptimizer,
                adminAiData, disputeSummary, insightStore, llmClient, moderation, mapper,
                new PolicyChatAnswer(new AiPolicyReader(new RefundPolicyEngine())::current,
                        mock(GetCancellationPreviewUseCase.class), LocalizedMessageService.standalone()),
                assessText, null, null, null);
        ReflectionTestUtils.setField(copilot, "entityResolver", resolver);

        // AI072: Xem <serviceId> rồi soạn mô tả cải thiện -> runs BOTH vendor_service_detail & vendor_optimize_listing
        var ai072 = copilot.processMessage(vendorUserId, "VENDOR", vendorId, null,
                "Xem " + serviceId + " rồi soạn mô tả cải thiện dưới dạng bản nháp.", null, null, SupportedLanguage.VI);
        assertThat(ai072.toolsUsed()).containsExactlyInAnyOrder("vendor_service_detail", "vendor_optimize_listing");

        // AI073: Phân tích review <serviceId> và soạn trả lời review <reviewId> -> runs BOTH tools with distinct IDs
        var ai073 = copilot.processMessage(vendorUserId, "VENDOR", vendorId, null,
                "Phân tích review " + serviceId + " và soạn trả lời review " + reviewId + ".", null, null, SupportedLanguage.VI);
        assertThat(ai073.toolsUsed()).containsExactlyInAnyOrder("vendor_review_coaching", "vendor_review_reply_draft");

        // AI075: Đếm dịch vụ và xem chi tiết <serviceId> -> runs BOTH tools
        var ai075 = copilot.processMessage(vendorUserId, "VENDOR", vendorId, null,
                "Đếm dịch vụ của tôi và xem chi tiết " + serviceId + ".", null, null, SupportedLanguage.VI);
        assertThat(ai075.toolsUsed()).containsExactlyInAnyOrder("vendor_service_count", "vendor_service_detail");

        // AI076: Tổng hợp nền tảng và doanh thu -> fallback must NOT leak raw JSON
        var ai076 = copilot.processMessage(adminUserId, "ADMIN", null, null,
                "Tổng hợp nền tảng và doanh thu từ 2026-10-22 đến 2026-11-04.", null, null, SupportedLanguage.VI);
        assertThat(ai076.toolsUsed()).containsExactlyInAnyOrder("admin_platform_dashboard", "admin_revenue_timeseries");
        assertThat(ai076.message()).contains("Tổng quan vận hành toàn nền tảng").doesNotContain("{\"totalGmv\"");

        // AI077: Phân tích đơn hủy cùng kỳ ... với doanh thu -> runs BOTH tools
        var ai077 = copilot.processMessage(adminUserId, "ADMIN", null, null,
                "Phân tích đơn hủy cùng kỳ 2026-10-22 đến 2026-11-04 với doanh thu.", null, null, SupportedLanguage.VI);
        assertThat(ai077.toolsUsed()).containsExactlyInAnyOrder("admin_revenue_timeseries", "admin_booking_cancellation_breakdown");

        // AI078: Chẩn đoán <vendorId> và tổng hợp tranh chấp <disputeId> -> runs BOTH tools despite entityResolver UUIDs
        var ai078 = copilot.processMessage(adminUserId, "ADMIN", null, null,
                "Chẩn đoán " + targetVendorId + " và tổng hợp tranh chấp " + disputeId + ".", null, null, SupportedLanguage.VI);
        assertThat(ai078.toolsUsed()).containsExactlyInAnyOrder("admin_vendor_diagnostics", "admin_dispute_summarize");

        // AI080: Tóm tắt tranh chấp <disputeId> và phân loại nội dung -> runs BOTH tools
        var ai080 = copilot.processMessage(adminUserId, "ADMIN", null, null,
                "Tóm tắt tranh chấp " + disputeId + " và phân loại nội dung: khách yêu cầu chuyển tiền ngoài nền tảng.", null, null, SupportedLanguage.VI);
        assertThat(ai080.toolsUsed()).containsExactlyInAnyOrder("admin_dispute_summarize", "admin_text_assessment");

        // AI106: Vendor "Xem <missing_uuid>." reports not found in shop instead of asking for metric/period
        var ai106 = copilot.processMessage(vendorUserId, "VENDOR", vendorId, null,
                "Xem " + missingServiceId + ".", null, null, SupportedLanguage.VI);
        assertThat(ai106.message()).contains("Không tìm thấy dịch vụ #SRV-00000404");

        // AI055 T2: Follow-up "Viết lại ngắn hơn và không hứa hoàn tiền." after review reply draft bypasses PolicyChatAnswer
        UUID revConv = UUID.randomUUID();
        when(insightStore.getCopilotConversation(revConv)).thenReturn(Optional.of(
                new CopilotConversation(revConv, vendorUserId, "VENDOR", vendorId, "vi", null, false, false, null, null, 1L, OffsetDateTime.now(), OffsetDateTime.now())));
        when(insightStore.listCopilotMessages(revConv)).thenReturn(List.of(
                new CopilotMessage(UUID.randomUUID(), revConv, "USER", "Soạn trả lời review " + reviewId, null, null, true, OffsetDateTime.now()),
                new CopilotMessage(UUID.randomUUID(), revConv, "ASSISTANT", "Cảm ơn bạn đã đánh giá 5 sao về cano sạch và đón đúng giờ!",
                        "[{\"tool\":\"vendor_review_reply_draft\",\"args\":{\"reviewId\":\"" + reviewId + "\"}}]",
                        "vendor_review_reply_draft", false, OffsetDateTime.now())
        ));
        LlmResponse shortenedDraft = new LlmResponse();
        shortenedDraft.setResponseStatus("ANSWERED");
        shortenedDraft.setContent("Cảm ơn bạn đã đánh giá 5 sao! Rất hân hạnh được đón tiếp bạn lần sau.");
        when(llmClient.generateText(anyList(), eq(SupportedLanguage.VI), anyString())).thenReturn(shortenedDraft);
        var ai055t2 = copilot.processMessage(vendorUserId, "VENDOR", vendorId, revConv,
                "Viết lại ngắn hơn và không hứa hoàn tiền.", null, null, SupportedLanguage.VI);
        assertThat(ai055t2.message()).contains("5 sao").doesNotContain("báo sự cố");

        // AI058 T2: Follow-up "Chỉ tập trung tỷ lệ hủy." after vendor diagnostics keeps targetVendorId scope
        UUID diagConv = UUID.randomUUID();
        when(insightStore.getCopilotConversation(diagConv)).thenReturn(Optional.of(
                new CopilotConversation(diagConv, adminUserId, "ADMIN", null, "vi", null, false, false, null, null, 1L, OffsetDateTime.now(), OffsetDateTime.now())));
        when(insightStore.listCopilotMessages(diagConv)).thenReturn(List.of(
                new CopilotMessage(UUID.randomUUID(), diagConv, "USER", "Chẩn đoán vendor " + targetVendorId, null, null, true, OffsetDateTime.now()),
                new CopilotMessage(UUID.randomUUID(), diagConv, "ASSISTANT", "Có 1/1 đối tác cần lưu ý.",
                        "[{\"tool\":\"admin_vendor_diagnostics\",\"args\":{\"vendorId\":\"" + targetVendorId + "\"},\"period\":{\"from\":\"2026-10-30\",\"to\":\"2026-11-28\"}}]",
                        "admin_vendor_diagnostics", false, OffsetDateTime.now())
        ));
        var ai058t2 = copilot.processMessage(adminUserId, "ADMIN", null, diagConv,
                "Chỉ tập trung tỷ lệ hủy.", null, null, SupportedLanguage.VI);
        assertThat(ai058t2.toolsUsed()).containsExactly("admin_vendor_diagnostics");
        assertThat(ai058t2.message()).contains("Da Nang Outdoor Adventures").contains("20.0%");

        // AI109: Single targeted 0-activity vendor reports insufficient data instead of confident alert
        var zeroActivity = mapper.readTree("""
                [{"vendorId":"ba010000-0000-0000-0000-000000000014","businessName":"Sông Hàn Night Cruise",
                  "gmv":0,"totalBookings":0,"cancellationRate":0,"slotOccupancyRate":0,"ratingAvg":0,"ratingCount":0,
                  "severity":"WARNING","issueTypes":["UNDERPERFORMING"]}]
                """);
        String ai109Msg = (String) ReflectionTestUtils.invokeMethod(
                Class.forName("com.danasea.backend.modules.ai.application.usecases.CopilotReportAnswer"),
                "adminVendorDiagnostics",
                zeroActivity, "Chẩn đoán vendor ba010000-0000-0000-0000-000000000014.",
                "chan doan vendor ba010000-0000-0000-0000-000000000014", false);
        assertThat(ai109Msg).contains("Chưa đủ dữ liệu hoạt động").contains("Sông Hàn Night Cruise");

        // Package 2: ChatUseCase reroutes get_service_detail(slotId) -> ai_weather_slot (AI064)
        // & formats COMPARISON AVAILABLE/PARTIAL in finalizeFromCards instead of ai.timeout (AI004/AI062/AI115)
        UUID slotId = UUID.fromString("eeeeeeee-0000-4000-8000-000000000401");
        when(resolver.isKnownSlotUuid(slotId)).thenReturn(true);
        when(resolver.isKnownServiceUuid(slotId)).thenReturn(false);
        var chatUseCase = new ChatUseCase(
                llmClient, moderation,
                mock(ChatHistoryService.class),
                List.of(), mapper,
                mock(AssistantAuditLogService.class));
        ReflectionTestUtils.setField(chatUseCase, "entityResolver", resolver);

        ToolCall rerouted = ReflectionTestUtils.invokeMethod(chatUseCase, "maybeRouteSlotWeatherCall",
                new ToolCall("c-slot", "get_service_detail", "{\"service_id\":\"" + slotId + "\"}"));
        assertThat(rerouted).isNotNull();
        assertThat(rerouted.getName()).isEqualTo("ai_weather_slot");
        assertThat(rerouted.getArguments()).contains(slotId.toString());

        var partialComparisonCard = new AssistantArtifact(
                "c-cmp", "COMPARISON", "ai_compare_services", "PARTIAL",
                Map.of("services", List.of(Map.of("name", "Chèo SUP Mân Thái – Go N Chill", "serviceCode", "SRV-CD0C7A8D"))),
                List.of(), List.of(), List.of(), false);
        String partialSummary = ReflectionTestUtils.invokeMethod(chatUseCase, "formatComparisonFallbackSummary",
                partialComparisonCard, SupportedLanguage.VI);
        assertThat(partialSummary).contains("PARTIAL").contains("Chèo SUP Mân Thái").doesNotContain("quá nhiều thời gian");

        var fullComparisonCard = new AssistantArtifact(
                "c-cmp2", "COMPARISON", "ai_compare_services", "AVAILABLE",
                Map.of("matrix", List.of(
                        Map.of("serviceName", "Chèo SUP", "serviceCode", "SRV-CD0C7A8D", "partyTotal", 300000),
                        Map.of("serviceName", "Thuê kayak đôi", "serviceCode", "SRV-BF8626CD", "partyTotal", 250000))),
                List.of(), List.of(), List.of(), false);
        String fullSummary = ReflectionTestUtils.invokeMethod(chatUseCase, "formatComparisonFallbackSummary",
                fullComparisonCard, SupportedLanguage.VI);
        assertThat(fullSummary).contains("Thuê kayak đôi").contains("250");
    }

    private static ServiceSlotJpaEntity slotEntity(UUID id, UUID serviceId, UUID optionId, LocalDate date, SlotStatus status) {
        ServiceSlotJpaEntity e = new ServiceSlotJpaEntity();
        e.setId(id);
        e.setServiceId(serviceId);
        e.setOptionId(optionId);
        e.setDate(date);
        e.setStartTime(LocalTime.of(9, 0));
        e.setEndTime(LocalTime.of(11, 0));
        e.setCapacity(10);
        e.setBookedCount(0);
        e.setStatus(status);
        return e;
    }
}
