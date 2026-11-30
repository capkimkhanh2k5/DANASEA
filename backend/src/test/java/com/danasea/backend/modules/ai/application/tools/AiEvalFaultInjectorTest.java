package com.danasea.backend.modules.ai.application.tools;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

class AiEvalFaultInjectorTest {

    private final ObjectMapper mapper = JsonMapper.builder().build();

    @Test
    void disabledByDefaultNeverInjectsFaults(@TempDir Path tempDir) throws Exception {
        Path profileFile = tempDir.resolve("fault-profile.txt");
        Files.writeString(profileFile, "weather_timeout");

        var injector = new AiEvalFaultInjector(false, profileFile.toString(), mapper);

        assertThat(injector.isEnabled()).isFalse();
        assertThat(injector.activeProfile()).isEmpty();
        assertThat(injector.isPolicySourceFaultActive()).isFalse();
        assertThat(injector.interceptTool("ai_weather_slot", "{}", UUID.randomUUID(), () -> "{\"ok\":true}")).isEmpty();
    }

    @Test
    void normalProfileDoesNotInjectFaults(@TempDir Path tempDir) throws Exception {
        Path profileFile = tempDir.resolve("fault-profile.txt");
        Files.writeString(profileFile, "normal\n");

        var injector = new AiEvalFaultInjector(true, profileFile.toString(), mapper);

        assertThat(injector.activeProfile()).isEmpty();
        assertThat(injector.interceptTool("ai_smart_search", "{}", UUID.randomUUID(), () -> "{\"ok\":true}")).isEmpty();
    }

    @Test
    void injectsOnlyTargetToolsForEachOfTenFaultProfiles(@TempDir Path tempDir) throws Exception {
        Path profileFile = tempDir.resolve("fault-profile.txt");
        var injector = new AiEvalFaultInjector(true, profileFile.toString(), mapper);
        UUID convId = UUID.randomUUID();

        String[][] matrix = {
                {"weather_timeout", "ai_weather_slot", "ai_smart_search", "WEATHER_TIMEOUT"},
                {"policy_unavailable", "get_policy", "ai_smart_search", "POLICY_UNAVAILABLE"},
                {"detail_invalid_json", "get_service_detail", "ai_smart_search", "invalid_json"},
                {"search_unavailable", "ai_smart_search", "get_service_detail", "SEARCH_UNAVAILABLE"},
                {"review_unavailable", "vendor_review_coaching", "vendor_service_count", "REVIEW_UNAVAILABLE"},
                {"vendor_report_timeout", "vendor_dashboard_summary", "vendor_service_count", "VENDOR_REPORT_TIMEOUT"},
                {"dispute_evidence_unavailable", "admin_dispute_summarize", "admin_platform_dashboard", "DISPUTE_EVIDENCE_UNAVAILABLE"},
                {"admin_report_invalid_json", "admin_revenue_timeseries", "admin_platform_dashboard", "invalid_json"},
                {"risk_unavailable", "admin_order_risk_assessment", "admin_platform_dashboard", "RISK_UNAVAILABLE"}
        };

        for (String[] row : matrix) {
            Files.writeString(profileFile, row[0]);
            var hit = injector.interceptTool(row[1], "{}", convId, () -> "{\"ok\":true}");
            assertThat(hit).as("profile=%s tool=%s", row[0], row[1]).isPresent();
            assertThat(hit.get()).contains(row[3]);

            var miss = injector.interceptTool(row[2], "{}", convId, () -> "{\"ok\":true}");
            assertThat(miss).as("profile=%s unrelated tool=%s", row[0], row[2]).isEmpty();
        }
    }

    @Test
    void comparisonPartialKeepsFirstServiceAndMarksSecondUnavailable(@TempDir Path tempDir) throws Exception {
        Path profileFile = tempDir.resolve("fault-profile.txt");
        Files.writeString(profileFile, "comparison_partial");
        var injector = new AiEvalFaultInjector(true, profileFile.toString(), mapper);
        String full = """
                {
                  "services": [{"id":"11111111-1111-1111-1111-111111111111"},{"id":"22222222-2222-2222-2222-222222222222"}],
                  "matrix": [{"serviceId":"11111111-1111-1111-1111-111111111111"},{"serviceId":"22222222-2222-2222-2222-222222222222"}],
                  "keyDifferences": [{"field":"partyTotal"}],
                  "bestFit": {"serviceId":"11111111-1111-1111-1111-111111111111"},
                  "limitations": ["COMMON_POLICY_IS_PLATFORM_WIDE"]
                }
                """;

        var result = injector.interceptTool("ai_compare_services", "{}", UUID.randomUUID(), () -> full);
        assertThat(result).isPresent();
        var tree = mapper.readTree(result.get());
        assertThat(tree.path("status").asText()).isEqualTo("PARTIAL");
        assertThat(tree.path("services")).hasSize(1);
        assertThat(tree.path("matrix")).hasSize(1);
        assertThat(tree.path("unavailableServiceIds").get(0).asText()).isEqualTo("22222222-2222-2222-2222-222222222222");
        assertThat(tree.path("bestFit").isNull()).isTrue();
    }
}
