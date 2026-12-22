package com.danasea.backend.modules.ai.application.usecases;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.danasea.backend.modules.ai.application.ports.AdminAiDataPort;
import com.danasea.backend.modules.ai.application.ports.AiExtendedInsightStorePort;
import com.danasea.backend.modules.ai.application.ports.LlmClientPort;
import com.danasea.backend.modules.ai.application.ports.VendorAiDataPort;
import com.danasea.backend.modules.ai.application.tools.ToolExecutionContext;
import com.danasea.backend.modules.ai.application.tools.ToolExecutor;
import com.danasea.backend.modules.ai.domain.models.KnowledgeAccessScope;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import tools.jackson.databind.ObjectMapper;

class CopilotSingleToolDispatcherTest {

    private final ObjectMapper mapper = new ObjectMapper();

    private CopilotSingleToolDispatcher createDispatcher(
            VendorAiDataPort vendorData,
            AdminAiDataPort adminData,
            Map<String, ToolExecutor> vendorTools,
            Map<String, ToolExecutor> adminTools
    ) {
        var resolver = new CopilotEntityAndToolResolver(vendorData, adminData, () -> null);
        var citation = new KnowledgeCitationService();
        var toolHelper = new CopilotToolInvocationHelper(
                mapper, vendorTools, adminTools, citation, () -> null, () -> null, () -> null);
        var turnEngine = new CopilotTurnExecutionEngine(
                mock(LlmClientPort.class), mock(AiExtendedInsightStorePort.class), mapper,
                vendorData, adminData, vendorTools, adminTools, resolver, toolHelper);
        return new CopilotSingleToolDispatcher(
                mapper, vendorData, adminData, vendorTools, adminTools,
                resolver, toolHelper, turnEngine, citation, () -> null);
    }

    @Test
    void returnsClarificationPromptsWhenRequiredIdsMissingOrPeriodAmbiguous() {
        var dispatcher = createDispatcher(
                mock(VendorAiDataPort.class), mock(AdminAiDataPort.class), Map.of(), Map.of());
        UUID userId = UUID.randomUUID();
        var context = new ToolExecutionContext(
                SupportedLanguage.VI, UUID.randomUUID(), userId,
                KnowledgeAccessScope.admin(userId, Set.of("disputes:read")));
        var emptyState = CopilotTurnExecutionEngine.CopilotTurnState.EMPTY;
        boolean[] guard = {false};

        String disputePrompt = dispatcher.dispatch(
                "admin_dispute_summarize", "Kiểm tra tranh chấp check-in",
                "Kiểm tra tranh chấp check-in", "kiem tra tranh chap check in", "kiem tra tranh chap check in",
                true, true, null, LocalDate.of(2026, 12, 21),
                null, null, null, emptyState, context, new ArrayList<>(), new ArrayList<>(), guard);
        assertThat(disputePrompt).contains("HMAC-SHA256");

        String riskPrompt = dispatcher.dispatch(
                "admin_order_risk_assessment", "Kiểm tra rủi ro đơn hàng",
                "Kiểm tra rủi ro đơn hàng", "kiem tra rui ro don hang", "kiem tra rui ro don hang",
                true, false, null, LocalDate.of(2026, 12, 21),
                null, null, null, emptyState, context, new ArrayList<>(), new ArrayList<>(), guard);
        assertThat(riskPrompt).contains("Velocity 3/5/3");

        String periodPrompt = dispatcher.dispatch(
                "vendor_dashboard_summary", "Xem doanh thu tháng đó",
                "Xem doanh thu tháng đó", "xem doanh thu thang do", "xem doanh thu thang do",
                false, true, UUID.randomUUID(), LocalDate.of(2026, 12, 21),
                null, null, null, emptyState, context, new ArrayList<>(), new ArrayList<>(), guard);
        assertThat(periodPrompt).contains("Which exact month or date range");
    }

    @Test
    void dispatchesSingleToolWithPeriodAndRecordsArtifactAndGuardrail() throws Exception {
        ToolExecutor revenueTool = mock(ToolExecutor.class);
        when(revenueTool.getName()).thenReturn("admin_revenue_timeseries");
        when(revenueTool.execute(any(), any())).thenReturn(
                "[{\"gmv\":15000000,\"collectedCash\":15000000,\"refunds\":0,\"commission\":1500000}]");

        var dispatcher = createDispatcher(
                mock(VendorAiDataPort.class), mock(AdminAiDataPort.class),
                Map.of(), Map.of("admin_revenue_timeseries", revenueTool));
        UUID userId = UUID.randomUUID();
        var context = new ToolExecutionContext(
                SupportedLanguage.EN, UUID.randomUUID(), userId,
                KnowledgeAccessScope.admin(userId, Set.of("reports:read")));
        var emptyState = CopilotTurnExecutionEngine.CopilotTurnState.EMPTY;
        List<Map<String, Object>> artifacts = new ArrayList<>();
        List<String> toolsUsed = new ArrayList<>();
        boolean[] guard = {false};

        String reply = dispatcher.dispatch(
                "admin_revenue_timeseries", "Revenue month 10/2026",
                "Revenue month 10/2026", "revenue month 10/2026", "revenue month 10/2026",
                true, true, null, LocalDate.of(2026, 12, 21),
                null, null, null, emptyState, context, artifacts, toolsUsed, guard);

        assertThat(guard[0]).isTrue();
        assertThat(toolsUsed).containsExactly("admin_revenue_timeseries");
        assertThat(artifacts).hasSize(1);
        assertThat(artifacts.getFirst().get("period"))
                .isEqualTo(Map.of("from", "2026-10-01", "to", "2026-10-31"));
        assertThat(reply).contains("15,000,000");
    }
}
