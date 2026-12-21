package com.danasea.backend.modules.ai.application.usecases;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.danasea.backend.modules.ai.application.ports.AdminAiDataPort;
import com.danasea.backend.modules.ai.application.ports.AiExtendedInsightStorePort;
import com.danasea.backend.modules.ai.application.ports.AiExtendedInsightStorePort.CopilotMessage;
import com.danasea.backend.modules.ai.application.ports.LlmClientPort;
import com.danasea.backend.modules.ai.application.ports.VendorAiDataPort;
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
        when(store.listCopilotMessages(convId)).thenReturn(List.of(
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
}
