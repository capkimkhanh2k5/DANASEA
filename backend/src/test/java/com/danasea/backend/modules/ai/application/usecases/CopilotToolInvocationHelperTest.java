package com.danasea.backend.modules.ai.application.usecases;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.danasea.backend.modules.ai.application.tools.ToolExecutionContext;
import com.danasea.backend.modules.ai.application.tools.ToolExecutor;
import com.danasea.backend.modules.ai.domain.models.KnowledgeAccessScope;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

class CopilotToolInvocationHelperTest {

    @Test
    void collectsArtifactMetadataAndDerivesTypedCards() {
        ObjectMapper mapper = new ObjectMapper();
        Map<String, ToolExecutor> vendorTools = new HashMap<>();
        Map<String, ToolExecutor> adminTools = new HashMap<>();
        ToolExecutor revenueTool = mock(ToolExecutor.class);
        when(revenueTool.execute(any(), any())).thenReturn("{\"totalGmv\":1500000,\"orders\":3}");
        adminTools.put("admin_revenue_timeseries", revenueTool);

        var helper = new CopilotToolInvocationHelper(
                mapper, vendorTools, adminTools, new KnowledgeCitationService(),
                () -> null, () -> null, () -> null);

        List<Map<String, Object>> artifacts = new ArrayList<>();
        List<String> toolsUsed = new ArrayList<>();
        UUID convId = UUID.randomUUID();
        var ctx = new ToolExecutionContext(SupportedLanguage.VI, convId, UUID.randomUUID(),
                KnowledgeAccessScope.admin(UUID.randomUUID(), Set.of()));

        JsonNode data = helper.runToolAndCollectArtifact(
                "admin_revenue_timeseries",
                "{\"from\":\"2026-10-01\",\"to\":\"2026-10-31\"}",
                adminTools, ctx, artifacts, toolsUsed);

        assertThat(data).isNotNull();
        assertThat(data.path("totalGmv").asInt()).isEqualTo(1500000);
        assertThat(toolsUsed).containsExactly("admin_revenue_timeseries");
        assertThat(artifacts).hasSize(1);
        assertThat(artifacts.getFirst().get("type")).isEqualTo("ADMIN_REVENUE_CHART_CARD");
        assertThat(helper.extractQueryArg("{\"query\":\"respond to reviews\"}")).isEqualTo("respond to reviews");
    }

    @Test
    void returnsNullWhenToolReturnsErrorPayload() {
        ObjectMapper mapper = new ObjectMapper();
        Map<String, ToolExecutor> vendorTools = new HashMap<>();
        ToolExecutor failingTool = mock(ToolExecutor.class);
        when(failingTool.execute(eq("{}"), any())).thenReturn("{\"error\":\"NOT_FOUND\"}");
        vendorTools.put("vendor_service_detail", failingTool);

        var helper = new CopilotToolInvocationHelper(
                mapper, vendorTools, Map.of(), new KnowledgeCitationService(),
                () -> null, () -> null, () -> null);

        List<Map<String, Object>> artifacts = new ArrayList<>();
        List<String> toolsUsed = new ArrayList<>();
        var ctx = new ToolExecutionContext(SupportedLanguage.EN, UUID.randomUUID(), UUID.randomUUID(),
                KnowledgeAccessScope.vendor(UUID.randomUUID(), UUID.randomUUID()));

        JsonNode result = helper.runToolAndCollectArtifact(
                "vendor_service_detail", "{}", vendorTools, ctx, artifacts, toolsUsed);
        assertThat(result).isNull();
        assertThat(artifacts).isEmpty();
        assertThat(toolsUsed).isEmpty();
    }
}
