package com.danasea.backend.modules.ai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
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
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import com.danasea.backend.modules.ai.application.ports.AdminAiDataPort;
import com.danasea.backend.modules.ai.application.ports.AiExtendedInsightStorePort;
import com.danasea.backend.modules.ai.application.ports.AiExtendedInsightStorePort.CopilotConversation;
import com.danasea.backend.modules.ai.application.ports.DecisionModelPort;
import com.danasea.backend.modules.ai.application.ports.KnowledgeRetrievalPort;
import com.danasea.backend.modules.ai.application.ports.KnowledgeRetrievalPort.KnowledgeDocumentView;
import com.danasea.backend.modules.ai.application.ports.KnowledgeRetrievalPort.KnowledgeSearchHit;
import com.danasea.backend.modules.ai.application.ports.KnowledgeRetrievalPort.KnowledgeSearchQuery;
import com.danasea.backend.modules.ai.application.ports.KnowledgeRetrievalPort.KnowledgeSearchResult;
import com.danasea.backend.modules.ai.application.ports.KnowledgeRetrievalPort.KnowledgeSectionView;
import com.danasea.backend.modules.ai.application.ports.LlmClientPort;
import com.danasea.backend.modules.ai.application.ports.ModerationPort;
import com.danasea.backend.modules.ai.application.ports.TravelWeatherPort;
import com.danasea.backend.modules.ai.application.ports.VendorAiDataPort;
import com.danasea.backend.modules.ai.application.ports.VendorAiDataPort.VendorProfile;
import com.danasea.backend.modules.ai.application.tools.SearchKnowledgeTool;
import com.danasea.backend.modules.ai.application.usecases.AdminDisputeSummaryUseCase;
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
        var assessTextUseCase = mock(AssessTextUseCase.class);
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
                        LocalizedMessageService.standalone()));
        copilot.setSearchKnowledgeTool(new SearchKnowledgeTool(retrievalPort, knowledgeProps, mapper));
        copilot.setKnowledgeProperties(knowledgeProps);

        when(moderationPort.isSafe(anyString())).thenReturn(true);
        when(insightStore.getCopilotConversation(vendorConvId)).thenReturn(Optional.of(
                new CopilotConversation(vendorConvId, userId, "VENDOR", vendorId, "vi", null,
                        false, false, null, null, 1L, OffsetDateTime.now(), OffsetDateTime.now())));
        when(insightStore.getCopilotConversation(adminConvId)).thenReturn(Optional.of(
                new CopilotConversation(adminConvId, adminUserId, "ADMIN", null, "vi", null,
                        false, false, null, null, 1L, OffsetDateTime.now(), OffsetDateTime.now())));
        when(insightStore.listCopilotMessages(any())).thenReturn(List.of());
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
}
