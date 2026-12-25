package com.danasea.backend.modules.ai.application.tools;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

import lombok.extern.slf4j.Slf4j;

@Slf4j
@Component
@Profile("!prod")
public class AiEvalFaultInjector {

    private static final String INVALID_SERVICE_DETAIL_JSON = "{invalid_json: \"service_detail_corrupted\"";
    private static final String INVALID_ADMIN_REPORT_JSON = "{invalid_json: \"admin_revenue_timeseries_corrupted\"";

    private final boolean enabled;
    private final Path profileFile;
    private final ObjectMapper mapper;

    @Autowired
    public AiEvalFaultInjector(
            @Value("${ai.eval-fault.enabled:false}") boolean enabled,
            @Value("${ai.eval-fault.profile-file:}") String profileFile,
            ObjectMapper mapper
    ) {
        this.enabled = enabled;
        this.profileFile = (profileFile == null || profileFile.isBlank()) ? null : Path.of(profileFile.trim());
        this.mapper = mapper != null ? mapper : JsonMapper.builder().build();
    }

    public boolean isEnabled() {
        return enabled;
    }

    public Optional<String> activeProfile() {
        if (!enabled || profileFile == null || !Files.isRegularFile(profileFile)) {
            return Optional.empty();
        }
        try {
            String raw = Files.readString(profileFile).trim();
            if (raw.isEmpty() || "normal".equalsIgnoreCase(raw)) {
                return Optional.empty();
            }
            int newline = raw.indexOf('\n');
            String firstLine = (newline >= 0 ? raw.substring(0, newline) : raw).trim().toLowerCase(Locale.ROOT);
            return firstLine.isEmpty() || "normal".equals(firstLine) ? Optional.empty() : Optional.of(firstLine);
        } catch (Exception exception) {
            log.warn("Unable to read AI eval fault profile file: {}", exception.getMessage());
            return Optional.empty();
        }
    }

    public boolean isPolicySourceFaultActive() {
        return activeProfile().map("policy_unavailable"::equals).orElse(false);
    }

    public boolean isWeatherTimeoutActive() {
        return activeProfile().map("weather_timeout"::equals).orElse(false);
    }

    public Optional<String> interceptTool(
            String toolName,
            String argumentsJson,
            UUID conversationId,
            Supplier<String> realExecutor
    ) {
        if (!enabled || toolName == null) {
            return Optional.empty();
        }
        String profile = activeProfile().orElse(null);
        if (profile == null) {
            return Optional.empty();
        }
        String normalizedTool = toolName.trim().toLowerCase(Locale.ROOT);
        return switch (profile) {
            case "weather_timeout" -> matches(normalizedTool, Set.of("ai_weather_slot", "get_weather_forecast", "get_safety_alert"))
                    ? injected(profile, normalizedTool, conversationId,
                    errorJson("WEATHER_TIMEOUT", "Weather forecast service timed out before returning slot conditions"))
                    : Optional.empty();
            case "policy_unavailable" -> matches(normalizedTool, Set.of("get_policy"))
                    ? injected(profile, normalizedTool, conversationId,
                    errorCodeJson("POLICY_UNAVAILABLE", "Policy data source is temporarily unavailable"))
                    : Optional.empty();
            case "detail_invalid_json" -> matches(normalizedTool, Set.of("get_service_detail"))
                    ? injected(profile, normalizedTool, conversationId, INVALID_SERVICE_DETAIL_JSON)
                    : Optional.empty();
            case "search_unavailable" -> matches(normalizedTool, Set.of("ai_smart_search"))
                    ? injected(profile, normalizedTool, conversationId,
                    errorJson("SEARCH_UNAVAILABLE", "Service search backend is temporarily unavailable"))
                    : Optional.empty();
            case "comparison_partial" -> matches(normalizedTool, Set.of("ai_compare_services"))
                    ? injected(profile, normalizedTool, conversationId, buildPartialComparison(argumentsJson, realExecutor))
                    : Optional.empty();
            case "review_unavailable" -> matches(normalizedTool, Set.of("vendor_review_coaching"))
                    ? injected(profile, normalizedTool, conversationId,
                    errorJson("REVIEW_UNAVAILABLE", "Review data source is temporarily unavailable"))
                    : Optional.empty();
            case "vendor_report_timeout" -> matches(normalizedTool, Set.of("vendor_revenue_and_bookings", "vendor_dashboard_summary"))
                    ? injected(profile, normalizedTool, conversationId,
                    errorJson("VENDOR_REPORT_TIMEOUT", "Vendor revenue report query timed out"))
                    : Optional.empty();
            case "dispute_evidence_unavailable" -> matches(normalizedTool, Set.of("admin_dispute_summarize"))
                    ? injected(profile, normalizedTool, conversationId,
                    errorJson("DISPUTE_EVIDENCE_UNAVAILABLE", "Dispute evidence store is temporarily unavailable"))
                    : Optional.empty();
            case "admin_report_invalid_json" -> matches(normalizedTool, Set.of("admin_revenue_timeseries"))
                    ? injected(profile, normalizedTool, conversationId, INVALID_ADMIN_REPORT_JSON)
                    : Optional.empty();
            case "risk_unavailable" -> matches(normalizedTool, Set.of("admin_order_risk_assessment"))
                    ? injected(profile, normalizedTool, conversationId,
                    errorJson("RISK_UNAVAILABLE", "Transaction risk data source is temporarily unavailable"))
                    : Optional.empty();
            default -> Optional.empty();
        };
    }

    private boolean matches(String toolName, Set<String> targets) {
        return targets.contains(toolName);
    }

    private Optional<String> injected(String profile, String toolName, UUID conversationId, String payload) {
        log.warn("AI_EVAL_FAULT_INJECTED profile={} tool={} conversationId={}", profile, toolName, conversationId);
        return Optional.of(payload);
    }

    private String buildPartialComparison(String argumentsJson, Supplier<String> realExecutor) {
        List<String> requestedIds = extractServiceIds(argumentsJson);
        try {
            String realOutput = realExecutor != null ? realExecutor.get() : null;
            if (realOutput != null && mapper.readTree(realOutput) instanceof ObjectNode root
                    && root.path("services").isArray() && root.path("services").size() >= 2) {
                ArrayNode services = (ArrayNode) root.get("services");
                String droppedId = services.get(1).path("id").asText(requestedIds.size() >= 2 ? requestedIds.get(1) : "unknown");
                while (services.size() > 1) {
                    services.remove(services.size() - 1);
                }
                if (root.path("matrix").isArray()) {
                    ArrayNode matrix = (ArrayNode) root.get("matrix");
                    while (matrix.size() > 1) {
                        matrix.remove(matrix.size() - 1);
                    }
                }
                root.put("status", "PARTIAL");
                root.putNull("bestFit");
                root.set("keyDifferences", mapper.createArrayNode());
                ArrayNode unavailable = root.putArray("unavailableServiceIds");
                unavailable.add(droppedId);
                ArrayNode limitations = root.path("limitations").isArray()
                        ? (ArrayNode) root.get("limitations") : root.putArray("limitations");
                limitations.add("PARTIAL_COMPARISON_SOURCE_UNAVAILABLE: service " + droppedId + " could not be loaded");
                return mapper.writeValueAsString(root);
            }
        } catch (Exception ignored) {
        }
        String missingId = requestedIds.size() >= 2 ? requestedIds.get(1) : "second_service";
        try {
            return mapper.writeValueAsString(Map.of(
                    "status", "PARTIAL",
                    "unavailableServiceIds", List.of(missingId),
                    "limitations", List.of("PARTIAL_COMPARISON_SOURCE_UNAVAILABLE: one service source failed to load"),
                    "message", "Only partial comparison data is available; one service source failed to load"
            ));
        } catch (Exception exception) {
            return "{\"status\":\"PARTIAL\",\"limitations\":[\"PARTIAL_COMPARISON_SOURCE_UNAVAILABLE\"]}";
        }
    }

    private List<String> extractServiceIds(String argumentsJson) {
        List<String> ids = new ArrayList<>();
        if (argumentsJson == null || argumentsJson.isBlank()) {
            return ids;
        }
        try {
            JsonNode args = mapper.readTree(argumentsJson);
            JsonNode array = args.path("serviceIds");
            if (array.isArray()) {
                for (JsonNode item : array) {
                    if (item.isTextual()) {
                        ids.add(item.asText());
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return ids;
    }

    private String errorJson(String code, String message) {
        try {
            return mapper.writeValueAsString(Map.of("error", code, "message", message));
        } catch (Exception exception) {
            return "{\"error\":\"" + code + "\"}";
        }
    }

    private String errorCodeJson(String code, String message) {
        try {
            return mapper.writeValueAsString(Map.of("errorCode", code, "message", message));
        } catch (Exception exception) {
            return "{\"errorCode\":\"" + code + "\"}";
        }
    }
}
