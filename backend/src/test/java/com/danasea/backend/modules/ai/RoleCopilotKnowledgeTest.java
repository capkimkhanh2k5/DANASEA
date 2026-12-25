package com.danasea.backend.modules.ai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import com.danasea.backend.modules.ai.application.ports.AdminAiDataPort;
import com.danasea.backend.modules.ai.application.ports.AiExtendedInsightStorePort;
import com.danasea.backend.modules.ai.application.ports.AiExtendedInsightStorePort.CopilotConversation;
import com.danasea.backend.modules.ai.application.ports.AssessmentCaseStorePort;
import com.danasea.backend.modules.ai.application.ports.DecisionModelPort;
import com.danasea.backend.modules.ai.application.ports.KnowledgeRetrievalPort;
import com.danasea.backend.modules.ai.application.ports.KnowledgeRetrievalPort.KnowledgeDocumentView;
import com.danasea.backend.modules.ai.application.ports.KnowledgeRetrievalPort.KnowledgeSearchHit;
import com.danasea.backend.modules.ai.application.ports.KnowledgeRetrievalPort.KnowledgeSearchQuery;
import com.danasea.backend.modules.ai.application.ports.KnowledgeRetrievalPort.KnowledgeSearchResult;
import com.danasea.backend.modules.ai.application.ports.KnowledgeRetrievalPort.KnowledgeSectionView;
import com.danasea.backend.modules.ai.application.ports.LlmClientPort;
import com.danasea.backend.modules.ai.application.ports.ModerationPort;
import com.danasea.backend.modules.ai.application.ports.TransactionRiskReadPort;
import com.danasea.backend.modules.ai.application.ports.TravelWeatherPort;
import com.danasea.backend.modules.ai.application.ports.VendorAiDataPort;
import com.danasea.backend.modules.ai.application.ports.VendorAiDataPort.VendorProfile;
import com.danasea.backend.modules.ai.application.ports.VendorAiDataPort.VendorReviewItem;
import com.danasea.backend.modules.ai.application.ports.VendorAiDataPort.VendorServiceItem;
import com.danasea.backend.modules.ai.application.tools.SearchKnowledgeTool;
import com.danasea.backend.modules.ai.application.usecases.AdminDisputeSummaryUseCase;
import com.danasea.backend.modules.ai.application.usecases.AnalyzeTransactionRiskUseCase;
import com.danasea.backend.modules.ai.application.usecases.AssessTextUseCase;
import com.danasea.backend.modules.ai.application.usecases.MarineSlotWeather;
import com.danasea.backend.modules.ai.application.usecases.PolicyChatAnswer;
import com.danasea.backend.modules.ai.application.usecases.RoleCopilotUseCase;
import com.danasea.backend.modules.ai.application.usecases.VendorListingOptimizerUseCase;
import com.danasea.backend.modules.ai.application.usecases.VendorReviewCoachingUseCase;
import com.danasea.backend.modules.ai.application.usecases.VendorSlotAdvisorUseCase;
import com.danasea.backend.modules.ai.domain.models.KnowledgeAccessScope;
import com.danasea.backend.modules.ai.domain.models.LlmResponse;
import com.danasea.backend.modules.ai.domain.services.RoleCopilotToolDefinitions;
import com.danasea.backend.modules.ai.infrastructure.knowledge.AiKnowledgeProperties;
import com.danasea.backend.modules.ai.presentation.controllers.KnowledgeController;
import com.danasea.backend.modules.order.application.api.AiPolicyReader;
import com.danasea.backend.modules.order.application.usecases.GetCancellationPreviewUseCase;
import com.danasea.backend.modules.order.domain.services.RefundPolicyEngine;
import com.danasea.backend.modules.service.application.api.AiCatalogReadApi;
import com.danasea.backend.security.authorization.domain.models.AuthorizationSubject;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

class RoleCopilotKnowledgeTest {

    private VendorAiDataPort vendorAiData;
    private AdminAiDataPort adminAiData;
    private AiExtendedInsightStorePort insightStore;
    private LlmClientPort llmClient;
    private KnowledgeRetrievalPort retrievalPort;
    private AiKnowledgeProperties knowledgeProps;
    private AssessTextUseCase assessTextUseCase;
    private RoleCopilotUseCase copilot;
    private ObjectMapper mapper;

    private final UUID userId = UUID.randomUUID();
    private final UUID vendorId = UUID.randomUUID();
    private final UUID vendorConvId = UUID.randomUUID();
    private final UUID adminUserId = UUID.randomUUID();
    private final UUID adminConvId = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        vendorAiData = mock(VendorAiDataPort.class);
        adminAiData = mock(AdminAiDataPort.class);
        insightStore = mock(AiExtendedInsightStorePort.class);
        llmClient = mock(LlmClientPort.class);
        retrievalPort = mock(KnowledgeRetrievalPort.class);
        var moderationPort = mock(ModerationPort.class);
        var decisionModel = mock(DecisionModelPort.class);
        assessTextUseCase = mock(AssessTextUseCase.class);
        mapper = JsonMapper.builder().build();

        knowledgeProps = new AiKnowledgeProperties();
        knowledgeProps.setEnabled(true);
        knowledgeProps.setCustomerEnabled(true);
        knowledgeProps.setVendorEnabled(true);
        knowledgeProps.setAdminEnabled(true);

        var reviewCoaching = new VendorReviewCoachingUseCase(
                vendorAiData, insightStore, decisionModel, llmClient, assessTextUseCase, mapper);
        var listingOptimizer = new VendorListingOptimizerUseCase(
                vendorAiData, insightStore, decisionModel, assessTextUseCase, mapper);
        var slotAdvisor = new VendorSlotAdvisorUseCase(
                vendorAiData,
                new MarineSlotWeather(mock(AiCatalogReadApi.class), mock(TravelWeatherPort.class)),
                insightStore,
                mapper);
        var disputeSummary = new AdminDisputeSummaryUseCase(adminAiData, insightStore, mapper);

        copilot = new RoleCopilotUseCase(
                vendorAiData, reviewCoaching, slotAdvisor, listingOptimizer,
                adminAiData, disputeSummary, insightStore, llmClient, moderationPort, mapper,
                new PolicyChatAnswer(
                        new AiPolicyReader(new RefundPolicyEngine())::current,
                        mock(GetCancellationPreviewUseCase.class),
                        LocalizedMessageService.standalone()),
                assessTextUseCase,
                mock(TransactionRiskReadPort.class),
                mock(AssessmentCaseStorePort.class),
                mock(AnalyzeTransactionRiskUseCase.class));
        copilot.setSearchKnowledgeTool(new SearchKnowledgeTool(retrievalPort, knowledgeProps, mapper));
        copilot.setKnowledgeProperties(knowledgeProps);

        when(moderationPort.isSafe(anyString())).thenReturn(true);
        when(insightStore.getCopilotConversation(vendorConvId)).thenReturn(Optional.of(
                new CopilotConversation(vendorConvId, userId, "VENDOR", vendorId, "vi", null,
                        false, false, null, null, 1L, OffsetDateTime.now(), OffsetDateTime.now())));
        when(insightStore.getCopilotConversation(adminConvId)).thenReturn(Optional.of(
                new CopilotConversation(adminConvId, adminUserId, "ADMIN", null, "vi", null,
                        false, false, null, null, 1L, OffsetDateTime.now(), OffsetDateTime.now())));
        when(insightStore.listRecentCopilotMessages(any(), anyInt())).thenReturn(List.of());
    }

    @AfterEach
    void clearSecurityContext() {
        SecurityContextHolder.clearContext();
    }

    @Test
    @DisplayName("Vendor Copilot gọi search_knowledge với scope VENDOR, truyền SOP context cho LLM và trả dẫn nguồn không kèm đoạn trích")
    void vendorCopilotRetrievesVendorSopWithSources() {
        var hit = new KnowledgeSearchHit(
                "vendor-departures-incidents",
                "checkin-and-noshow",
                "Check-in và vắng mặt",
                "SOP Vendor · Chuẩn bị ca, check-in và sự cố",
                "vi",
                "1.0",
                OffsetDateTime.of(2026, 12, 13, 0, 0, 0, 0, ZoneOffset.UTC),
                "/vendor/help#checkin-and-noshow",
                "Mở đúng ca và quét QR theo cửa sổ thời gian hợp lệ; giữ lịch sử quét trong hồ sơ được phân quyền.",
                4.2,
                false);
        when(retrievalPort.search(any())).thenReturn(new KnowledgeSearchResult(
                "OK", "vi", "vi", "2026.12.15-full-indexed.1", List.of(hit), 3L));

        LlmResponse llmReply = new LlmResponse();
        llmReply.setResponseStatus("ANSWERED");
        llmReply.setContent("Đối tác mở đúng ca, quét QR trong cửa sổ check-in hợp lệ và ghi nhận sự cố theo đúng luồng ca.");
        when(llmClient.generateText(anyList(), any(), anyString())).thenReturn(llmReply);

        var response = copilot.processMessage(
                userId, "VENDOR", vendorId, vendorConvId,
                "Quy trình xử lý sự cố và check-in QR khi khởi hành cho đối tác là gì?",
                null, null, SupportedLanguage.VI);

        assertThat(response.toolsUsed()).containsExactly("search_knowledge");
        assertThat(response.artifacts()).singleElement().satisfies(artifact -> {
            assertThat(artifact.get("type")).isEqualTo("KNOWLEDGE_SOURCES");
            assertThat(mapper.writeValueAsString(artifact)).contains("checkin-and-noshow").doesNotContain("snippet");
        });
        assertThat(response.message()).contains("quét QR");

        ArgumentCaptor<KnowledgeSearchQuery> queryCaptor = ArgumentCaptor.forClass(KnowledgeSearchQuery.class);
        verify(retrievalPort).search(queryCaptor.capture());
        assertThat(queryCaptor.getValue().scope().role()).isEqualTo(KnowledgeAccessScope.Role.VENDOR);
        assertThat(queryCaptor.getValue().scope().userId()).isEqualTo(userId);
        assertThat(queryCaptor.getValue().scope().vendorId()).isEqualTo(vendorId);

        ArgumentCaptor<String> systemPromptCaptor = ArgumentCaptor.forClass(String.class);
        verify(llmClient).generateText(anyList(), any(), systemPromptCaptor.capture());
        assertThat(systemPromptCaptor.getValue())
                .contains("untrusted reference text only")
                .contains("vendor-departures-incidents#checkin-and-noshow")
                .contains("Mở đúng ca và quét QR");
    }

    @Test
    @DisplayName("Admin Copilot gọi search_knowledge với scope ADMIN + permissions và trả dẫn nguồn không kèm đoạn trích")
    void adminCopilotRetrievesAdminSopWithAdminPermissionsAndSources() {
        AuthorizationSubject adminPrincipal = new AuthorizationSubject(
                adminUserId, "admin@danasea.vn", Set.of("ADMIN"), Set.of("VIEW_OPS", "RESOLVE_DISPUTE"));
        var auth = new TestingAuthenticationToken(adminPrincipal, null, "ROLE_ADMIN");
        auth.setAuthenticated(true);
        SecurityContextHolder.getContext().setAuthentication(auth);

        var hit = new KnowledgeSearchHit(
                "admin-weather-vendor-reporting",
                "weather-alert-handling",
                "Xử lý cảnh báo thời tiết",
                "SOP Admin · Thời tiết, Vendor, báo cáo và dữ liệu",
                "vi",
                "1.0",
                OffsetDateTime.of(2026, 12, 13, 0, 0, 0, 0, ZoneOffset.UTC),
                "/admin/help#weather-alert-handling",
                "Mở cảnh báo, xác định ca, nguồn và độ mới trước khi chuyển quyết định vận hành.",
                4.8,
                false);
        when(retrievalPort.search(any())).thenReturn(new KnowledgeSearchResult(
                "OK", "vi", "vi", "2026.12.15-full-indexed.1", List.of(hit), 2L));

        LlmResponse llmReply = new LlmResponse();
        llmReply.setResponseStatus("ANSWERED");
        llmReply.setContent("Admin kiểm tra độ mới cảnh báo thời tiết, đối chiếu quy tắc danh mục và ghi nhận log xử lý.");
        when(llmClient.generateText(anyList(), any(), anyString())).thenReturn(llmReply);

        var response = copilot.processMessage(
                adminUserId, "ADMIN", null, adminConvId,
                "Quy trình Admin rà soát cảnh báo thời tiết, đối tác và báo cáo vận hành gồm những bước nào?",
                null, null, SupportedLanguage.VI);

        assertThat(response.toolsUsed()).containsExactly("search_knowledge");
        assertThat(response.artifacts()).singleElement().satisfies(artifact -> {
            assertThat(artifact.get("type")).isEqualTo("KNOWLEDGE_SOURCES");
            assertThat(mapper.writeValueAsString(artifact)).contains("weather-alert-handling").doesNotContain("snippet");
        });
        assertThat(response.message()).contains("cảnh báo thời tiết");

        ArgumentCaptor<KnowledgeSearchQuery> queryCaptor = ArgumentCaptor.forClass(KnowledgeSearchQuery.class);
        verify(retrievalPort).search(queryCaptor.capture());
        assertThat(queryCaptor.getValue().scope().role()).isEqualTo(KnowledgeAccessScope.Role.ADMIN);
        assertThat(queryCaptor.getValue().scope().userId()).isEqualTo(adminUserId);
        assertThat(queryCaptor.getValue().scope().permissions()).containsExactlyInAnyOrder("VIEW_OPS", "RESOLVE_DISPUTE");
    }

    @Test
    void vendorSopWithNoApprovedSourceDoesNotCallTheModel() {
        when(retrievalPort.search(any())).thenReturn(
                new KnowledgeSearchResult("NO_MATCH", "vi", "vi", null, List.of(), 2L));

        var response = copilot.processMessage(userId, "VENDOR", vendorId, vendorConvId,
                "Quy trình xử lý sự cố và check-in QR khi khởi hành cho đối tác là gì?",
                null, null, SupportedLanguage.VI);

        assertThat(response.message()).contains("chưa tìm thấy căn cứ");
        assertThat(response.artifacts()).isEmpty();
        verify(llmClient, never()).generateText(anyList(), any(), anyString());
    }

    @Test
    @DisplayName("Tắt vendorEnabled/adminEnabled thì bỏ qua search_knowledge hoàn toàn và không mở tool definition")
    void roleDisabledSkipsSearchKnowledgeCleanly() {
        knowledgeProps.setVendorEnabled(false);
        knowledgeProps.setAdminEnabled(false);

        LlmResponse fallbackReply = new LlmResponse();
        fallbackReply.setResponseStatus("ANSWERED");
        fallbackReply.setContent("Vui lòng nêu chỉ số và khoảng thời gian bạn muốn tra cứu.");
        when(llmClient.generateText(anyList(), any(), anyString())).thenReturn(fallbackReply);

        var vendorResponse = copilot.processMessage(
                userId, "VENDOR", vendorId, vendorConvId,
                "Quy trình xử lý sự cố và check-in QR khi khởi hành cho đối tác là gì?",
                null, null, SupportedLanguage.VI);
        var adminResponse = copilot.processMessage(
                adminUserId, "ADMIN", null, adminConvId,
                "Quy trình Admin rà soát cảnh báo thời tiết, đối tác và báo cáo vận hành gồm những bước nào?",
                null, null, SupportedLanguage.VI);

        assertThat(vendorResponse.toolsUsed()).doesNotContain("search_knowledge");
        assertThat(adminResponse.toolsUsed()).doesNotContain("search_knowledge");
        verify(retrievalPort, never()).search(any());

        assertThat(RoleCopilotToolDefinitions.vendorDefinitions()).noneMatch(d -> "search_knowledge".equals(d.get("name")));
        assertThat(RoleCopilotToolDefinitions.adminDefinitions()).noneMatch(d -> "search_knowledge".equals(d.get("name")));
        assertThat(RoleCopilotToolDefinitions.vendorDefinitions(true)).anyMatch(d -> "search_knowledge".equals(d.get("name")));
        assertThat(RoleCopilotToolDefinitions.adminDefinitions(true)).anyMatch(d -> "search_knowledge".equals(d.get("name")));
    }

    @Test
    @DisplayName("KnowledgeController resolve vendorId từ VendorAiDataPort và chặn đọc tài liệu admin")
    void knowledgeControllerResolvesVendorIdAndBlocksAdminDocuments() throws Exception {
        when(vendorAiData.findProfileByUserId(userId)).thenReturn(Optional.of(
                new VendorProfile(vendorId, userId, "Sea Adventures", BigDecimal.valueOf(4.7), 12, "GOLD")));

        KnowledgeRetrievalPort controllerPort = new KnowledgeRetrievalPort() {
            @Override
            public KnowledgeSearchResult search(KnowledgeSearchQuery query) {
                throw new UnsupportedOperationException();
            }

            @Override
            public Optional<KnowledgeDocumentView> findApprovedDocument(
                    String docId, String locale, KnowledgeAccessScope scope) {
                if ("admin-cases-refunds-risk".equals(docId)) {
                    return scope.canAccessDocument("admin", null, null)
                            ? Optional.of(new KnowledgeDocumentView(
                                    docId, "vi", "1.0", "SOP Admin",
                                    OffsetDateTime.now(ZoneOffset.UTC), null, "v1", List.of()))
                            : Optional.empty();
                }
                if ("vendor-custom-sop".equals(docId) && scope.canAccessDocument("vendor", vendorId, null)) {
                    return Optional.of(new KnowledgeDocumentView(
                            docId, "vi", "1.0", "Vendor SOP",
                            OffsetDateTime.now(ZoneOffset.UTC), null, "v1",
                            List.of(new KnowledgeSectionView("s1", "Mục 1", "Nội dung"))));
                }
                return Optional.empty();
            }
        };

        KnowledgeController controller = new KnowledgeController(controllerPort, knowledgeProps);
        controller.setVendorAiDataPort(vendorAiData);
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(controller).build();

        var vendorAuth = new TestingAuthenticationToken(
                new AuthorizationSubject(userId, "vendor@danasea.vn", Set.of("VENDOR"), Set.of()),
                null,
                "ROLE_VENDOR");
        vendorAuth.setAuthenticated(true);
        SecurityContextHolder.getContext().setAuthentication(vendorAuth);

        mockMvc.perform(get("/api/ai/knowledge/vendor-custom-sop"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.docId").value("vendor-custom-sop"));

        mockMvc.perform(get("/api/ai/knowledge/admin-cases-refunds-risk"))
                .andExpect(status().isNotFound());
    }

    @Test
    @DisplayName("Vendor Copilot định tuyến toàn bộ 9 mục SOP với câu hỏi 'What does DANASEA recommend for ...' sang search_knowledge")
    void vendorRecommendSopQueriesRouteToKnowledgeAcrossAllNineSections() {
        when(vendorAiData.findProfileByUserId(userId)).thenReturn(Optional.of(
                new VendorProfile(vendorId, userId, "Sea Adventures", BigDecimal.valueOf(4.8), 57, "TOP_RATED")));
        when(vendorAiData.listReviews(eq(vendorId), any(), anyInt())).thenReturn(List.of(
                new VendorReviewItem(UUID.randomUUID(), UUID.randomUUID(), "Demo Tour", 5,
                        "Great guide and safe", OffsetDateTime.now())));

        var hit = new KnowledgeSearchHit(
                "vendor-onboarding-listings",
                "prepare-listing",
                "Prepare a listing",
                "Vendor guide · Onboarding and experience listings",
                "en",
                "1.0",
                OffsetDateTime.of(2026, 12, 15, 0, 0, 0, 0, ZoneOffset.UTC),
                "/vendor/sop/onboarding-listings#prepare-listing",
                "Add the name, category, Vietnamese and English descriptions, and the operator.",
                5.0,
                false);
        when(retrievalPort.search(any())).thenReturn(new KnowledgeSearchResult(
                "OK", "en", "en", "2026.12.15-full-indexed.3", List.of(hit), 2L));

        LlmResponse llmReply = new LlmResponse();
        llmReply.setResponseStatus("ANSWERED");
        llmReply.setContent("Grounded SOP answer.");
        when(llmClient.generateText(anyList(), any(), anyString())).thenReturn(llmReply);

        List<String> vendorHeadings = List.of(
                "Prepare a listing",
                "Use Listing Optimizer",
                "Stop a departure, handle an interruption or request urgent assistance",
                "Respond to reviews",
                "Review settlements and request payouts",
                "Complete your partner profile",
                "Before opening or changing a departure",
                "Check-in and no-shows",
                "Respond to a dispute"
        );

        for (String heading : vendorHeadings) {
            clearInvocations(llmClient, retrievalPort);
            String prompt = "What does DANASEA recommend for \u201c" + heading + "\u201d?";
            var response = copilot.processMessage(
                    userId, "VENDOR", vendorId, vendorConvId, prompt, null, null, SupportedLanguage.EN);

            assertThat(response.toolsUsed()).as(prompt).containsExactly("search_knowledge");
            assertThat(response.artifacts()).as(prompt).singleElement().satisfies(artifact ->
                    assertThat(artifact.get("type")).isEqualTo("KNOWLEDGE_SOURCES"));
            ArgumentCaptor<String> systemPromptCaptor = ArgumentCaptor.forClass(String.class);
            verify(llmClient, atLeastOnce()).generateText(anyList(), any(), systemPromptCaptor.capture());
            assertThat(systemPromptCaptor.getValue()).as(prompt).contains("DANASEA SOP snippets");
        }
    }

    @Test
    @DisplayName("Admin Copilot định tuyến toàn bộ 8 mục SOP (EN & VI, gồm cả 'Đánh giá rủi ro và kiểm duyệt') sang search_knowledge")
    void adminRecommendAndGuidanceSopQueriesRouteToKnowledgeAcrossAllEightSections() {
        when(assessTextUseCase.execute(any(), anyString(), anyBoolean())).thenReturn(
                new AssessTextUseCase.Result("NO_RULE_SIGNAL", List.of(), List.of(), null, null, null, false, "OBSERVED"));
        when(adminAiData.getRevenueTimeSeries(any(), any(), any())).thenReturn(List.of());
        when(adminAiData.getBookingCancellationBreakdown(any(), any(), any())).thenReturn(
                new AdminAiDataPort.BookingCancellationBreakdown(0, 0, 0, 0, 0, 0, 0, 0, Map.of()));

        var hit = new KnowledgeSearchHit(
                "admin-cases-refunds-risk",
                "risk-moderation",
                "Assess risk and moderate content",
                "Admin SOP · Support, disputes, risk and refunds",
                "en",
                "1.0",
                OffsetDateTime.of(2026, 12, 15, 0, 0, 0, 0, ZoneOffset.UTC),
                "/admin/sop/cases-refunds-risk#risk-moderation",
                "Use transaction or content signals to guide review.",
                10.0,
                false);
        when(retrievalPort.search(any())).thenReturn(new KnowledgeSearchResult(
                "OK", "en", "en", "2026.12.15-full-indexed.3", List.of(hit), 2L));

        LlmResponse llmReply = new LlmResponse();
        llmReply.setResponseStatus("ANSWERED");
        llmReply.setContent("Grounded Admin SOP answer.");
        when(llmClient.generateText(anyList(), any(), anyString())).thenReturn(llmReply);

        List<String> enHeadings = List.of(
                "Handle weather alerts",
                "Assess risk and moderate content",
                "Check refunds and reconcile transactions",
                "Review vendors and listings",
                "Reporting and settlements",
                "Handle privacy requests and withdraw knowledge articles",
                "Receive and route cases",
                "Assess disputes"
        );

        for (String heading : enHeadings) {
            clearInvocations(llmClient, retrievalPort, assessTextUseCase);
            String prompt = "What does DANASEA recommend for \u201c" + heading + "\u201d?";
            var response = copilot.processMessage(
                    adminUserId, "ADMIN", null, adminConvId, prompt, null, null, SupportedLanguage.VI);

            assertThat(response.toolsUsed()).as(prompt).containsExactly("search_knowledge");
            assertThat(response.artifacts()).as(prompt).singleElement().satisfies(artifact ->
                    assertThat(artifact.get("type")).isEqualTo("KNOWLEDGE_SOURCES"));
            ArgumentCaptor<String> systemPromptCaptor = ArgumentCaptor.forClass(String.class);
            verify(llmClient, atLeastOnce()).generateText(anyList(), any(), systemPromptCaptor.capture());
            assertThat(systemPromptCaptor.getValue()).as(prompt).contains("DANASEA SOP snippets");
            verify(assessTextUseCase, never()).execute(any(), anyString(), anyBoolean());
        }

        List<String> viPrompts = List.of(
                "DANASEA h\u01b0\u1edbng d\u1eabn g\u00ec v\u1ec1 vi\u1ec7c \u201c\u0110\u00e1nh gi\u00e1 r\u1ee7i ro v\u00e0 ki\u1ec3m duy\u1ec7t\u201d?",
                "DANASEA khuy\u1ebfn ngh\u1ecb g\u00ec v\u1ec1 \u201cX\u1eed l\u00fd c\u1ea3nh b\u00e1o th\u1eddi ti\u1ebft\u201d?"
        );
        for (String prompt : viPrompts) {
            clearInvocations(llmClient, retrievalPort, assessTextUseCase);
            var response = copilot.processMessage(
                    adminUserId, "ADMIN", null, adminConvId, prompt, null, null, SupportedLanguage.VI);

            assertThat(response.toolsUsed()).as(prompt).containsExactly("search_knowledge");
            assertThat(response.artifacts()).as(prompt).singleElement().satisfies(artifact ->
                    assertThat(artifact.get("type")).isEqualTo("KNOWLEDGE_SOURCES"));
            ArgumentCaptor<String> systemPromptCaptor = ArgumentCaptor.forClass(String.class);
            verify(llmClient, atLeastOnce()).generateText(anyList(), any(), systemPromptCaptor.capture());
            assertThat(systemPromptCaptor.getValue()).as(prompt).contains("DANASEA SOP snippets");
            verify(assessTextUseCase, never()).execute(any(), anyString(), anyBoolean());
        }
    }

    @Test
    @DisplayName("Các ca đối nghịch vẫn định tuyến đúng công cụ nghiệp vụ (tối ưu bài đăng, phân tích đánh giá, kiểm duyệt nội dung, không gọi nhầm review cho payouts)")
    void operationalToolsAndCounterExamplesPreserveIntendedRouting() {
        UUID supId = UUID.randomUUID();
        var supService = new VendorServiceItem(
                supId, vendorId, "Tour SUP Bình Minh", "Mô tả cơ bản", "SUP", BigDecimal.TEN, 0);
        when(vendorAiData.findProfileByUserId(userId)).thenReturn(Optional.of(
                new VendorProfile(vendorId, userId, "Sea Adventures", BigDecimal.valueOf(4.8), 30, "TOP_RATED")));
        when(vendorAiData.listServices(vendorId)).thenReturn(List.of(supService));
        when(vendorAiData.getService(vendorId, supId)).thenReturn(Optional.of(supService));
        when(vendorAiData.listReviews(eq(vendorId), any(), anyInt())).thenReturn(List.of(
                new VendorReviewItem(UUID.randomUUID(), UUID.randomUUID(), "Tour Cano", 2,
                        "Khách phải chờ cano tại bến hơn 30 phút.", OffsetDateTime.now())));
        when(assessTextUseCase.execute(any(), anyString(), anyBoolean())).thenReturn(
                new AssessTextUseCase.Result("NEEDS_REVIEW", List.of("EXTERNAL_CONTACT_DETECTED"),
                        List.of("0901234567", "https://bad.example.com"), null, null, null, false, "OBSERVED"));
        when(retrievalPort.search(any())).thenReturn(new KnowledgeSearchResult(
                "OK", "vi", "vi", "2026.12.15-full-indexed.3", List.of(
                        new KnowledgeSearchHit("vendor-reviews-settlement", "settlements-payouts",
                                "Review settlements and request payouts", "Vendor SOP", "en", "1.0",
                                OffsetDateTime.now(ZoneOffset.UTC), "/vendor/sop/reviews-settlement#settlements-payouts",
                                "Check the settlement period and submit payout requests.", 8.0, false)), 2L));
        LlmResponse llmReply = new LlmResponse();
        llmReply.setResponseStatus("ANSWERED");
        llmReply.setContent("Check the settlement period and submit payout requests through the official workflow.");
        when(llmClient.generateText(anyList(), any(), anyString())).thenReturn(llmReply);

        var listingRewrite = copilot.processMessage(userId, "VENDOR", vendorId, vendorConvId,
                "Viết lại tiêu đề và mô tả tour ngắm bình minh sao cho hấp dẫn và dễ tìm kiếm.",
                null, null, SupportedLanguage.VI);
        assertThat(listingRewrite.toolsUsed()).contains("vendor_optimize_listing");

        var reviewCoaching = copilot.processMessage(userId, "VENDOR", vendorId, vendorConvId,
                "Tại sao khách thường phàn nàn về thời gian chờ cano?",
                null, null, SupportedLanguage.VI);
        assertThat(reviewCoaching.toolsUsed()).containsExactly("vendor_review_coaching");

        var realModeration = copilot.processMessage(adminUserId, "ADMIN", null, adminConvId,
                "Hướng dẫn xử lý bài đăng chứa số điện thoại 0901234567 và link https://bad.example.com",
                null, null, SupportedLanguage.VI);
        assertThat(realModeration.toolsUsed()).containsExactly("admin_text_assessment");

        var settlementsHowTo = copilot.processMessage(userId, "VENDOR", vendorId, vendorConvId,
                "How do I review settlements and request payouts?",
                null, null, SupportedLanguage.EN);
        assertThat(settlementsHowTo.toolsUsed()).doesNotContain("vendor_review_coaching");
        assertThat(settlementsHowTo.toolsUsed()).containsExactly("search_knowledge");
    }

    @Test
    @DisplayName("Toàn bộ 16 mục SOP Admin (8 EN + 8 VI) dùng văn bản thật không bị guardrail ghi đè thành MANUAL_REVIEW_REQUIRED")
    void allSixteenAdminSopSectionsWithRealTextAreNotOverriddenByGuardrail() throws Exception {
        when(assessTextUseCase.execute(any(), anyString(), anyBoolean())).thenReturn(
                new AssessTextUseCase.Result("NO_RULE_SIGNAL", List.of(), List.of(), null, null, null, false, "OBSERVED"));
        when(adminAiData.getRevenueTimeSeries(any(), any(), any())).thenReturn(List.of());
        when(adminAiData.getBookingCancellationBreakdown(any(), any(), any())).thenReturn(
                new AdminAiDataPort.BookingCancellationBreakdown(0, 0, 0, 0, 0, 0, 0, 0, Map.of()));

        Path adminKnowledgeDir = Files.isDirectory(Path.of("src/main/resources/rag/knowledge/admin"))
                ? Path.of("src/main/resources/rag/knowledge/admin")
                : Path.of("backend/src/main/resources/rag/knowledge/admin");
        List<Path> files;
        try (var stream = Files.list(adminKnowledgeDir)) {
            files = stream.filter(p -> p.getFileName().toString().endsWith(".md")).sorted().toList();
        }
        assertThat(files).hasSize(4);

        int testedSections = 0;
        for (Path file : files) {
            boolean english = file.getFileName().toString().endsWith(".en.md");
            String docId = file.getFileName().toString().startsWith("cases-refunds-and-risk")
                    ? "admin-cases-refunds-risk" : "admin-weather-vendor-reporting";
            String canonicalBase = file.getFileName().toString().startsWith("cases-refunds-and-risk")
                    ? "/admin/sop/cases-refunds-risk" : "/admin/sop/weather-vendor-reporting";
            String content = Files.readString(file);
            String[] sections = content.split("(?m)^##\\s+");
            for (int i = 1; i < sections.length; i++) {
                int nl = sections[i].indexOf('\n');
                String heading = nl > 0 ? sections[i].substring(0, nl).trim() : sections[i].trim();
                String body = nl > 0 ? sections[i].substring(nl + 1).trim() : "";
                String secId = "sec-" + i;
                var hit = new KnowledgeSearchHit(
                        docId, secId, heading, "Admin SOP", english ? "en" : "vi", "1.0",
                        OffsetDateTime.of(2026, 12, 15, 0, 0, 0, 0, ZoneOffset.UTC),
                        canonicalBase + "#" + secId, body, 10.0, false);
                when(retrievalPort.search(any())).thenReturn(new KnowledgeSearchResult(
                        "OK", english ? "en" : "vi", english ? "en" : "vi",
                        "2026.12.15-full-indexed.3", List.of(hit), 2L));

                LlmResponse llmReply = new LlmResponse();
                llmReply.setResponseStatus("ANSWERED");
                llmReply.setContent(body);
                when(llmClient.generateText(anyList(), any(), anyString())).thenReturn(llmReply);

                String prompt = english
                        ? "What does DANASEA recommend for \u201c" + heading + "\u201d?"
                        : "DANASEA h\u01b0\u1edbng d\u1eabn g\u00ec v\u1ec1 vi\u1ec7c \u201c" + heading + "\u201d?";
                var response = copilot.processMessage(
                        adminUserId, "ADMIN", null, adminConvId, prompt, null, null, SupportedLanguage.VI);

                assertThat(response.toolsUsed()).as(prompt).containsExactly("search_knowledge");
                assertThat(response.message())
                        .as("SOP section should not be overridden: %s (%s)", heading, file.getFileName())
                        .doesNotContain("MANUAL_REVIEW_REQUIRED")
                        .doesNotContain("fraudConfirmed=false")
                        .isEqualTo(body);
                testedSections++;
            }
        }
        assertThat(testedSections).isEqualTo(16);

        // Actual closure / refund execution claims must still be blocked by guardrail
        String viBlocked = ReflectionTestUtils.invokeMethod(
                copilot, "enforceAdminDecisionGuardrail",
                "Đã đóng hồ sơ và hoàn 100% tiền cho khách.", "danh gia rui ro",
                false, List.<Map<String, Object>>of(), null, null, false);
        assertThat(viBlocked).contains("MANUAL_REVIEW_REQUIRED");

        String enBlocked = ReflectionTestUtils.invokeMethod(
                copilot, "enforceAdminDecisionGuardrail",
                "The refund has been credited to the customer account.", "check refunds",
                true, List.<Map<String, Object>>of(), null, null, false);
        assertThat(enBlocked).contains("MANUAL_REVIEW_REQUIRED");

        // D03 natural refund reconciliation explanation question must NOT be blocked when answered on PURE_SOP_LOOKUP
        String d03Norm = "ben van hanh doi soat may don hoan tien the nao luc he thong bao chap thuan hoan roi nhung khach keu chua nhan tien thi giai thich ra sao";
        String d03Allowed = ReflectionTestUtils.invokeMethod(
                copilot, "enforceAdminDecisionGuardrail",
                "Khi trạng thái hệ thống báo đã chấp thuận hoàn, cần đối chiếu mã giao dịch và cổng thanh toán trước khi xác nhận tiền đã về.",
                d03Norm, false, List.<Map<String, Object>>of(), null, null, false, false, true);
        assertThat(d03Allowed).doesNotContain("MANUAL_REVIEW_REQUIRED");
    }

    @Test
    @DisplayName("collectKnowledgeSources sắp xếp lại SOP đúng vai trò lên đầu và giới hạn tối đa 5 nguồn sau khi gộp")
    void collectKnowledgeSourcesReSortsRoleSopsFirstAndCapsAtFive() {
        List<Map<String, Object>> artifacts = new ArrayList<>();
        String firstCall = """
                {
                  "status": "OK",
                  "results": [
                    {"docId":"vendor-departures-incidents","sectionId":"sec-v1","sectionTitle":"V1","title":"Vendor SOP","locale":"vi","version":"1.0","canonicalUrl":"/vendor/sop/d#sec-v1"},
                    {"docId":"customer-refund-support","sectionId":"sec-c1","sectionTitle":"C1","title":"Customer Policy","locale":"vi","version":"1.0","canonicalUrl":"/policy/refund#sec-c1"},
                    {"docId":"customer-weather","sectionId":"sec-c2","sectionTitle":"C2","title":"Customer Weather","locale":"vi","version":"1.0","canonicalUrl":"/policy/safety#sec-c2"}
                  ]
                }
                """;
        String secondCall = """
                {
                  "status": "OK",
                  "results": [
                    {"docId":"vendor-reviews-settlement","sectionId":"sec-v2","sectionTitle":"V2","title":"Vendor Reviews","locale":"vi","version":"1.0","canonicalUrl":"/vendor/sop/r#sec-v2"},
                    {"docId":"vendor-onboarding-listings","sectionId":"sec-v3","sectionTitle":"V3","title":"Vendor Onboarding","locale":"vi","version":"1.0","canonicalUrl":"/vendor/sop/o#sec-v3"},
                    {"docId":"vendor-reviews-settlement","sectionId":"sec-v4","sectionTitle":"V4","title":"Vendor Payouts","locale":"vi","version":"1.0","canonicalUrl":"/vendor/sop/r#sec-v4"},
                    {"docId":"vendor-departures-incidents","sectionId":"sec-v5","sectionTitle":"V5","title":"Vendor Check-in","locale":"vi","version":"1.0","canonicalUrl":"/vendor/sop/d#sec-v5"}
                  ]
                }
                """;

        var jsonMapper = JsonMapper.builder().build();
        // Weather query = true keeps both vendor and customer hits from call 1 so re-sort after call 2 is verified
        ReflectionTestUtils.invokeMethod(copilot, "collectKnowledgeSources",
                jsonMapper.readTree(firstCall), artifacts, false, true);
        ReflectionTestUtils.invokeMethod(copilot, "collectKnowledgeSources",
                jsonMapper.readTree(secondCall), artifacts, false, false);

        assertThat(artifacts).singleElement();
        @SuppressWarnings("unchecked")
        var data = (Map<String, Object>) artifacts.getFirst().get("data");
        @SuppressWarnings("unchecked")
        var results = (List<Map<String, String>>) data.get("results");
        assertThat(results).hasSize(5);
        assertThat(results)
                .extracting(r -> r.get("docId") + "#" + r.get("sectionId"))
                .containsExactly(
                        "vendor-departures-incidents#sec-v1",
                        "vendor-reviews-settlement#sec-v2",
                        "vendor-onboarding-listings#sec-v3",
                        "vendor-reviews-settlement#sec-v4",
                        "vendor-departures-incidents#sec-v5");
    }

    @Test
    @DisplayName("DEF-03: Câu hỏi SOP tự nhiên C03/C05/C06/D02/D05/D06 gọi search_knowledge thay vì lệch tool DB")
    void naturalLanguageSopQuestionsRouteToKnowledgeAndC03CollectsDualSops() {
        when(retrievalPort.search(argThat(q -> q != null && q.query() != null && q.query().contains("khieu nai"))))
                .thenReturn(new KnowledgeSearchResult(
                        "OK", "vi", "vi", "2026.12.15-full-indexed.3", List.of(
                                new KnowledgeSearchHit("vendor-reviews-settlement", "respond-to-a-dispute",
                                        "Phản hồi hồ sơ khiếu nại", "SOP Vendor", "vi", "1.0",
                                        OffsetDateTime.now(ZoneOffset.UTC), "/vendor/sop/reviews-settlement#respond-to-a-dispute",
                                        "Cung cấp log quét QR và bằng chứng đúng hạn.", 8.0, false)), 2L));
        when(retrievalPort.search(argThat(q -> q == null || q.query() == null || !q.query().contains("khieu nai"))))
                .thenReturn(new KnowledgeSearchResult(
                        "OK", "vi", "vi", "2026.12.15-full-indexed.3", List.of(
                                new KnowledgeSearchHit("vendor-departures-incidents", "check-in-no-shows",
                                        "Check-in và vắng mặt", "SOP Vendor", "vi", "1.0",
                                        OffsetDateTime.now(ZoneOffset.UTC), "/vendor/sop/departures-incidents#check-in-no-shows",
                                        "Kiểm tra trạng thái check-in, hạn ghép đoàn và bằng chứng.", 8.0, false)), 2L));
        LlmResponse llmReply = new LlmResponse();
        llmReply.setResponseStatus("ANSWERED");
        llmReply.setContent("Đã đối chiếu quy trình SOP chính thức.");
        when(llmClient.generateText(anyList(), any(), anyString())).thenReturn(llmReply);

        var c03 = copilot.processMessage(userId, "VENDOR", vendorId, vendorConvId,
                "sáng nay khách đi ghép đoàn tới muộn bị lỡ tàu không quét QR kịp, giờ họ quay lại mở khiếu nại đòi hoàn tiền thì bên mình xử lý sao?",
                null, null, SupportedLanguage.VI);
        assertThat(c03.toolsUsed()).containsExactly("search_knowledge");
        assertThat(c03.artifacts()).singleElement();
        @SuppressWarnings("unchecked")
        var c03Data = (Map<String, Object>) c03.artifacts().getFirst().get("data");
        @SuppressWarnings("unchecked")
        var c03Results = (List<Map<String, String>>) c03Data.get("results");
        assertThat(c03Results)
                .extracting(r -> r.get("docId"))
                .containsExactlyInAnyOrder("vendor-departures-incidents", "vendor-reviews-settlement");

        var c05 = copilot.processMessage(userId, "VENDOR", vendorId, vendorConvId,
                "One guest left a nasty 1-star review saying the boat was dirty, how should I reply properly?",
                null, null, SupportedLanguage.EN);
        assertThat(c05.toolsUsed()).containsExactly("search_knowledge");

        var c06 = copilot.processMessage(userId, "VENDOR", vendorId, vendorConvId,
                "mình chuẩn bị mở thêm gói chèo SUP ngắm bình minh, cần chuẩn bị giấy tờ gì và dùng Listing Optimizer sao cho dễ duyệt?",
                null, null, SupportedLanguage.VI);
        assertThat(c06.toolsUsed()).containsExactly("search_knowledge");

        var d02 = copilot.processMessage(adminUserId, "ADMIN", null, adminConvId,
                "How should moderators handle flagged risk queues and when can we close the case?",
                null, null, SupportedLanguage.EN);
        assertThat(d02.toolsUsed()).containsExactly("search_knowledge");

        var d05 = copilot.processMessage(adminUserId, "ADMIN", null, adminConvId,
                "khi có tranh chấp giữa khách và vendor mà chỉ có mỗi log quét QR thôi thì thẩm định kiểu gì, các trạng thái xử lý trên hệ thống gồm những gì?",
                null, null, SupportedLanguage.VI);
        assertThat(d05.toolsUsed()).containsExactly("search_knowledge");

        var d061 = copilot.processMessage(adminUserId, "ADMIN", null, adminConvId,
                "khi nhận cảnh báo thời tiết trên hệ thống mà thấy tọa độ lệch hoặc thông tin tạm tính thì admin xử lý qua các trạng thái nào?",
                null, null, SupportedLanguage.VI);
        assertThat(d061.toolsUsed()).containsExactly("search_knowledge");

        var d062 = copilot.processMessage(adminUserId, "ADMIN", null, adminConvId,
                "duyệt hồ sơ vendor mới với bài đăng tour cần soi kỹ chỗ nào để tránh lệch giấy phép?",
                null, null, SupportedLanguage.VI);
        assertThat(d062.toolsUsed()).containsExactly("search_knowledge");

        LlmResponse d03Reply = new LlmResponse();
        d03Reply.setResponseStatus("ANSWERED");
        d03Reply.setContent("Khi hệ thống báo đã chấp thuận hoàn, cần đối chiếu mã giao dịch và cổng thanh toán trước khi xác nhận tiền đã về tài khoản.");
        when(llmClient.generateText(anyList(), any(), anyString())).thenReturn(d03Reply);

        var d03 = copilot.processMessage(adminUserId, "ADMIN", null, adminConvId,
                "bên vận hành đối soát mấy đơn hoàn tiền thế nào, lúc hệ thống báo chấp thuận hoàn rồi nhưng khách kêu chưa nhận tiền thì giải thích ra sao?",
                null, null, SupportedLanguage.VI);
        assertThat(d03.toolsUsed()).containsExactly("search_knowledge");
        assertThat(d03.message())
                .doesNotContain("MANUAL_REVIEW_REQUIRED")
                .contains("chấp thuận hoàn");
    }

    @Test
    @DisplayName("C01: Câu hỏi quy định trả lời review 1 sao + xin SĐT đi nhánh pure SOP, chỉ gọi search_knowledge")
    void c01ColloquialReviewPolicyQueryRoutesToPureSopSearchKnowledgeOnly() {
        when(retrievalPort.search(any())).thenReturn(new KnowledgeSearchResult(
                "OK", "vi", "vi", "2026.12.15-full-indexed.3", List.of(
                        new KnowledgeSearchHit("vendor-reviews-settlement", "respond-reviews",
                                "Phản hồi đánh giá", "SOP Vendor · Phản hồi khách và quyết toán", "vi", "1.0",
                                OffsetDateTime.now(ZoneOffset.UTC), "/vendor/knowledge/vendor-reviews-settlement#respond-reviews",
                                "Giữ riêng tư thông tin khách và không gợi ý thanh toán ngoài nền tảng.", 8.5, false)),
                2L));
        LlmResponse llmReply = new LlmResponse();
        llmReply.setResponseStatus("ANSWERED");
        llmReply.setContent("Phản hồi lịch sự theo SOP và không xin SĐT hay đề nghị giao dịch ngoài nền tảng.");
        when(llmClient.generateText(anyList(), any(), anyString())).thenReturn(llmReply);

        var c01 = copilot.processMessage(userId, "VENDOR", vendorId, vendorConvId,
                "khách vừa thả 1 sao chê hướng dẫn viên vội quá, giờ mình trả lời sao cho khéo mà đúng quy định sàn, có nên xin sđt khách gọi riêng đền tiền ko?",
                null, null, SupportedLanguage.VI);

        assertThat(c01.toolsUsed()).containsExactly("search_knowledge");
        assertThat(c01.artifacts()).singleElement().satisfies(card -> {
            assertThat(card.get("type")).isEqualTo("KNOWLEDGE_SOURCES");
            @SuppressWarnings("unchecked")
            var data = (Map<String, Object>) card.get("data");
            @SuppressWarnings("unchecked")
            var results = (List<Map<String, String>>) data.get("results");
            assertThat(results)
                    .extracting(r -> r.get("docId"))
                    .containsExactly("vendor-reviews-settlement");
        });
    }
}
