package com.danasea.backend.modules.ai.application.usecases;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.danasea.backend.modules.ai.application.ports.AdminAiDataPort;
import com.danasea.backend.modules.ai.application.ports.AiExtendedInsightStorePort;
import com.danasea.backend.modules.ai.application.ports.AiExtendedInsightStorePort.CopilotMessage;
import com.danasea.backend.modules.ai.application.ports.LlmClientPort;
import com.danasea.backend.modules.ai.application.ports.VendorAiDataPort;
import com.danasea.backend.modules.ai.application.tools.SearchKnowledgeTool;
import com.danasea.backend.modules.ai.application.tools.ToolExecutionContext;
import com.danasea.backend.modules.ai.application.tools.ToolExecutor;
import com.danasea.backend.modules.ai.domain.models.KnowledgeAccessScope;
import com.danasea.backend.modules.ai.domain.models.LlmResponse;
import com.danasea.backend.modules.ai.infrastructure.knowledge.AiKnowledgeProperties;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import tools.jackson.databind.ObjectMapper;

class CopilotTurnExecutionEngineTest {

    private final ObjectMapper mapper = new ObjectMapper();

    private CopilotTurnExecutionEngine createEngine(AiExtendedInsightStorePort insightStore) {
        var vendorData = mock(VendorAiDataPort.class);
        var adminData = mock(AdminAiDataPort.class);
        var resolver = new CopilotEntityAndToolResolver(vendorData, adminData, () -> null);
        var toolHelper = new CopilotToolInvocationHelper(
                mapper, Map.of(), Map.of(), new KnowledgeCitationService(),
                () -> null, () -> null, () -> null);
        return new CopilotTurnExecutionEngine(
                mock(LlmClientPort.class), insightStore, mapper, vendorData, adminData,
                Map.of(), Map.of(), resolver, toolHelper);
    }

    @Test
    void detectsCompoundRequestsAndSelectsExpectedCompoundTools() {
        var engine = createEngine(mock(AiExtendedInsightStorePort.class));

        String adminPrompt = "Xem tổng quan toàn sàn và doanh thu tháng 10";
        String normAdmin = CopilotRequest.normalize(adminPrompt);
        assertThat(engine.isCompoundCopilotRequest(normAdmin, true, adminPrompt)).isTrue();
        assertThat(engine.selectAllCompoundTools(normAdmin, true, adminPrompt))
                .containsExactly("admin_platform_dashboard", "admin_revenue_timeseries");

        String vendorPrompt = "Doanh thu tháng này và bao nhiêu dịch vụ đang hoạt động";
        String normVendor = CopilotRequest.normalize(vendorPrompt);
        assertThat(engine.isCompoundCopilotRequest(normVendor, false, vendorPrompt)).isTrue();
        assertThat(engine.selectAllCompoundTools(normVendor, false, vendorPrompt))
                .containsExactly("vendor_dashboard_summary", "vendor_service_count");
    }

    @Test
    void extractsPriorStateAndTruncatesFactsSafely() {
        AiExtendedInsightStorePort store = mock(AiExtendedInsightStorePort.class);
        UUID convId = UUID.randomUUID();
        UUID vendorId = UUID.randomUUID();
        UUID serviceId = UUID.randomUUID();

        String artifactsJson = "[{\"tool\":\"admin_vendor_diagnostics\",\"period\":{\"from\":\"2026-10-01\",\"to\":\"2026-10-31\"},\"args\":{\"vendorId\":\"" + vendorId + "\"},\"data\":{\"serviceId\":\"" + serviceId + "\"}}]";
        when(store.listRecentCopilotMessages(eq(convId), anyInt())).thenReturn(List.of(
                new CopilotMessage(UUID.randomUUID(), convId, "USER", "Chẩn đoán vendor", null, null, false, null),
                new CopilotMessage(UUID.randomUUID(), convId, "ASSISTANT", "Kết quả chẩn đoán", artifactsJson, "admin_vendor_diagnostics", false, null)));

        var engine = createEngine(store);
        var state = engine.extractPriorState(convId);

        assertThat(state.hasPriorAssistantTurn()).isTrue();
        assertThat(state.lastTool()).isEqualTo("admin_vendor_diagnostics");
        assertThat(state.lastVendorId()).isEqualTo(vendorId);
        assertThat(state.lastServiceId()).isEqualTo(serviceId);
        assertThat(state.lastPeriod().getFrom()).isEqualTo(LocalDate.of(2026, 10, 1));
        assertThat(CopilotTurnExecutionEngine.truncateFact("abcdefgh", 4)).isEqualTo("abcd...");
        assertThat(CopilotTurnExecutionEngine.firstUuid(mapper.nullNode(), mapper.readTree("\"" + serviceId + "\"")))
                .isEqualTo(serviceId);
    }

    @Test
    void neverLeaksRawSearchKnowledgeJsonOnFallback() {
        var llm = mock(LlmClientPort.class);
        var unavailable = new LlmResponse();
        unavailable.setContent("Mô hình AI tạm thời không khả dụng.");
        when(llm.generateResponse(any())).thenReturn(unavailable);
        when(llm.generateResponse(any(), any())).thenReturn(unavailable);

        var vendorData = mock(VendorAiDataPort.class);
        var adminData = mock(AdminAiDataPort.class);
        var store = mock(AiExtendedInsightStorePort.class);
        var resolver = new CopilotEntityAndToolResolver(vendorData, adminData, () -> null);
        var toolHelper = new CopilotToolInvocationHelper(
                mapper, Map.of(), Map.of(), new KnowledgeCitationService(),
                () -> null, () -> null, () -> null);
        var engine = new CopilotTurnExecutionEngine(
                llm, store, mapper, vendorData, adminData,
                Map.of(), Map.of(), resolver, toolHelper);

        var knowledgeData = mapper.createObjectNode().put("status", "OK");
        knowledgeData.putArray("results").addObject()
                .put("docId", "vendor-reviews-settlement")
                .put("sectionId", "respond-reviews")
                .put("sectionTitle", "Phản hồi đánh giá");

        String singleFallback = engine.formatSingleToolFallback(
                "search_knowledge", knowledgeData, null, "", "", "", false);
        assertThat(singleFallback)
                .doesNotContain("search_knowledge:")
                .doesNotContain("\"status\"")
                .contains("Phản hồi đánh giá");

        String unknownFallback = engine.formatSingleToolFallback(
                "internal_debug_tool", mapper.createObjectNode().put("secret", "x"),
                null, "", "", "", true);
        assertThat(unknownFallback)
                .doesNotContain("internal_debug_tool:")
                .doesNotContain("\"secret\"");

        Map<String, Object> knowledgeArtifact = new LinkedHashMap<>();
        knowledgeArtifact.put("type", "KNOWLEDGE_SOURCES");
        knowledgeArtifact.put("tool", "search_knowledge");
        knowledgeArtifact.put("data", Map.of(
                "status", "OK",
                "results", List.of(Map.of(
                        "docId", "vendor-reviews-settlement",
                        "sectionId", "respond-reviews",
                        "sectionTitle", "Phản hồi đánh giá"))));
        List<Map<String, Object>> artifacts = new ArrayList<>();
        artifacts.add(knowledgeArtifact);

        String prompt = "khách vừa thả 1 sao chê hướng dẫn viên, có nên xin sđt khách gọi riêng đền tiền ko?";
        String norm = CopilotRequest.normalize(prompt);
        var ctx = new ToolExecutionContext(
                SupportedLanguage.VI, UUID.randomUUID(), UUID.randomUUID(),
                KnowledgeAccessScope.vendor(UUID.randomUUID(), UUID.randomUUID()));
        String[] route = {"llm"};
        String chainReply = engine.executeDeterministicCompoundChain(
                prompt, prompt, norm, norm, false, UUID.randomUUID(), false,
                ctx, LocalDate.of(2026, 12, 22), CopilotTurnExecutionEngine.CopilotTurnState.EMPTY,
                null, null, artifacts, new ArrayList<>(List.of("search_knowledge")), route);

        assertThat(chainReply)
                .isNotNull()
                .doesNotContain("search_knowledge:")
                .doesNotContain("\"docId\"")
                .doesNotContain("{\"status\"");
    }

    @Test
    void compoundFallbackAttachesSopKnowledgeWhenProceduralClausePresent() throws Exception {
        LlmClientPort llm = mock(LlmClientPort.class);
        var unavailable = new LlmResponse();
        unavailable.setContent("Mô hình AI tạm thời không khả dụng.");
        when(llm.generateResponse(any())).thenReturn(unavailable);
        when(llm.generateResponse(any(), any())).thenReturn(unavailable);

        var vendorData = mock(VendorAiDataPort.class);
        var adminData = mock(AdminAiDataPort.class);
        var store = mock(AiExtendedInsightStorePort.class);
        var resolver = new CopilotEntityAndToolResolver(vendorData, adminData, () -> null);

        SearchKnowledgeTool searchTool = mock(SearchKnowledgeTool.class);
        when(searchTool.execute(any(), any())).thenReturn("""
                {
                  "status": "OK",
                  "results": [
                    {
                      "docId": "vendor-reviews-settlement",
                      "sectionId": "respond-reviews",
                      "sectionTitle": "Phản hồi đánh giá",
                      "title": "SOP Vendor",
                      "locale": "vi",
                      "version": "1.0",
                      "canonicalUrl": "/vendor/sop/reviews-settlement#respond-reviews",
                      "snippet": "Trả lời lịch sự và chuyên nghiệp."
                    }
                  ]
                }
                """);
        ToolExecutor revenueTool = mock(ToolExecutor.class);
        when(revenueTool.execute(any(), any())).thenReturn("""
                {"gmv": 120000, "netPayout": 108000, "totalOrders": 1, "cancelledOrders": 0, "cancellationRatePct": 0.0}
                """);
        var props = new AiKnowledgeProperties();
        props.setEnabled(true);
        props.setVendorEnabled(true);

        Map<String, ToolExecutor> vendorTools = Map.of(
                SearchKnowledgeTool.NAME, searchTool,
                "vendor_dashboard_summary", revenueTool,
                "vendor_revenue_and_bookings", revenueTool);
        var toolHelper = new CopilotToolInvocationHelper(
                mapper, vendorTools, Map.of(), new KnowledgeCitationService(),
                () -> searchTool, () -> props, () -> null);
        var engine = new CopilotTurnExecutionEngine(
                llm, store, mapper, vendorData, adminData,
                vendorTools, Map.of(), resolver, toolHelper);

        String c07 = "cho mình xem doanh thu và đánh giá tuần này của bên mình, tiện thể nhắc luôn quy trình trả lời khách nếu điểm đánh giá xuống thấp";
        String norm = CopilotRequest.normalize(c07);
        var ctx = new ToolExecutionContext(
                SupportedLanguage.VI, UUID.randomUUID(), UUID.randomUUID(),
                KnowledgeAccessScope.vendor(UUID.randomUUID(), UUID.randomUUID()));
        List<Map<String, Object>> artifacts = new ArrayList<>();
        List<String> toolsUsed = new ArrayList<>();
        String[] route = {"llm"};

        String reply = engine.executeDeterministicCompoundChain(
                c07, c07, norm, norm, false, UUID.randomUUID(), false,
                ctx, LocalDate.of(2026, 12, 22), CopilotTurnExecutionEngine.CopilotTurnState.EMPTY,
                null, null, artifacts, toolsUsed, route);

        assertThat(route[0]).isEqualTo("fast_path");
        assertThat(toolsUsed).contains(SearchKnowledgeTool.NAME);
        assertThat(artifacts).anyMatch(a -> "KNOWLEDGE_SOURCES".equals(a.get("type")));
        assertThat(reply)
                .contains("Phản hồi đánh giá")
                .doesNotContain("search_knowledge:")
                .doesNotContain("\"docId\"");
    }
}
