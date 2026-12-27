package com.danasea.backend.modules.ai.application.usecases;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

import com.danasea.backend.modules.ai.application.tools.AiEvalFaultInjector;
import com.danasea.backend.modules.ai.application.tools.SearchKnowledgeTool;
import com.danasea.backend.modules.ai.application.tools.ToolExecutionContext;
import com.danasea.backend.modules.ai.application.tools.ToolExecutor;
import com.danasea.backend.modules.ai.domain.models.KnowledgeAccessScope;
import com.danasea.backend.modules.ai.domain.services.SensitiveIdentitySanitizer;
import com.danasea.backend.modules.ai.infrastructure.knowledge.AiKnowledgeProperties;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

import lombok.extern.slf4j.Slf4j;

/**
 * Executes Vendor/Admin Copilot tools and internal knowledge lookups while
 * collecting structured artifacts, citations, and fault-injection traces.
 */
@Slf4j
final class CopilotToolInvocationHelper {

    private final ObjectMapper mapper;
    private final Map<String, ToolExecutor> vendorToolMap;
    private final Map<String, ToolExecutor> adminToolMap;
    private final KnowledgeCitationService knowledgeCitationService;
    private final Supplier<SearchKnowledgeTool> searchKnowledgeToolSupplier;
    private final Supplier<AiKnowledgeProperties> knowledgePropertiesSupplier;
    private final Supplier<AiEvalFaultInjector> evalFaultInjectorSupplier;

    CopilotToolInvocationHelper(
            ObjectMapper mapper,
            Map<String, ToolExecutor> vendorToolMap,
            Map<String, ToolExecutor> adminToolMap,
            KnowledgeCitationService knowledgeCitationService,
            Supplier<SearchKnowledgeTool> searchKnowledgeToolSupplier,
            Supplier<AiKnowledgeProperties> knowledgePropertiesSupplier,
            Supplier<AiEvalFaultInjector> evalFaultInjectorSupplier
    ) {
        this.mapper = mapper;
        this.vendorToolMap = vendorToolMap;
        this.adminToolMap = adminToolMap;
        this.knowledgeCitationService = knowledgeCitationService;
        this.searchKnowledgeToolSupplier = searchKnowledgeToolSupplier == null ? () -> null : searchKnowledgeToolSupplier;
        this.knowledgePropertiesSupplier = knowledgePropertiesSupplier == null ? () -> null : knowledgePropertiesSupplier;
        this.evalFaultInjectorSupplier = evalFaultInjectorSupplier == null ? () -> null : evalFaultInjectorSupplier;
    }

    boolean isKnowledgeEnabled(boolean admin) {
        SearchKnowledgeTool searchTool = searchKnowledgeToolSupplier.get();
        AiKnowledgeProperties props = knowledgePropertiesSupplier.get();
        return searchTool != null && props != null
                && props.isEnabledForRole(admin ? "ADMIN" : "VENDOR");
    }

    String attachRelevantSopIfNeeded(
            String intentNormalized,
            boolean admin,
            String selectedTool,
            ToolExecutionContext context,
            List<Map<String, Object>> artifacts,
            List<String> toolsUsed
    ) {
        if (!isKnowledgeEnabled(admin) || context == null || intentNormalized == null) {
            return null;
        }
        boolean english = context.language() == SupportedLanguage.EN;
        String query = knowledgeCitationService.resolveSopQueryForTurn(intentNormalized, admin, selectedTool, english);
        if (query == null) {
            return null;
        }
        String primaryFacts = lookupKnowledgeFacts(query, context, artifacts, toolsUsed);
        if (!admin && knowledgeCitationService.isVendorCheckinDisputeTurn(intentNormalized, selectedTool)) {
            String secondaryQuery = english
                    ? "respond to a dispute evidence"
                    : "phan hoi ho so khieu nai bang chung";
            String secondaryFacts = lookupKnowledgeFacts(secondaryQuery, context, artifacts, toolsUsed);
            primaryFacts = knowledgeCitationService.mergeKnowledgeFactBlocks(primaryFacts, secondaryFacts);
        }
        return primaryFacts;
    }

    String lookupKnowledgeFacts(
            String query,
            ToolExecutionContext context,
            List<Map<String, Object>> artifacts,
            List<String> toolsUsed
    ) {
        try {
            String args = mapper.writeValueAsString(Map.of("query", query));
            var activeTools = context.accessScope().role() == KnowledgeAccessScope.Role.ADMIN
                    ? adminToolMap : vendorToolMap;
            String result = executeToolRawAndCollect(
                    SearchKnowledgeTool.NAME, args, activeTools, context, artifacts, toolsUsed);
            if (result == null) {
                return null;
            }
            JsonNode hits = mapper.readTree(result).path("results");
            if (!hits.isArray() || hits.isEmpty()) {
                return null;
            }
            boolean adminRole = context.accessScope().role() == KnowledgeAccessScope.Role.ADMIN;
            boolean weatherQuery = knowledgeCitationService.isWeatherKnowledgeQuery(query);
            return knowledgeCitationService.formatKnowledgeFactBlock(hits, adminRole, weatherQuery);
        } catch (RuntimeException exception) {
            log.warn("Copilot knowledge lookup unavailable ({})", exception.getClass().getSimpleName());
            return null;
        }
    }

    String executeToolRawAndCollect(
            String toolName, String args, Map<String, ToolExecutor> activeTools,
            ToolExecutionContext context, List<Map<String, Object>> artifacts, List<String> toolsUsed
    ) {
        try {
            String role = activeTools == adminToolMap ? "ADMIN" : "VENDOR";
            boolean isKnowledge = SearchKnowledgeTool.NAME.equals(toolName);
            AiEvalFaultInjector evalFaultInjector = evalFaultInjectorSupplier.get();
            String rawJson;
            boolean faultInjected = false;
            if (evalFaultInjector != null) {
                var injected = evalFaultInjector.interceptTool(toolName, args, context.conversationId(),
                        () -> activeTools.get(toolName).execute(args, context));
                if (injected.isPresent()) {
                    rawJson = injected.get();
                    faultInjected = true;
                } else {
                    rawJson = activeTools.get(toolName).execute(args, context);
                }
            } else {
                rawJson = activeTools.get(toolName).execute(args, context);
            }
            log.info("AI_CHAT_TOOL_TRACE role={} conversationId={} tool={} faultInjected={} args={}",
                    role, context.conversationId(), toolName, faultInjected,
                    isKnowledge ? "[redacted]" : SensitiveIdentitySanitizer.sanitizeForLog(args == null ? "{}" : args));
            if (rawJson == null) return null;
            JsonNode result = mapper.reader().with(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS).readTree(rawJson);
            if (isKnowledge) {
                if (!toolsUsed.contains(toolName)) {
                    toolsUsed.add(toolName);
                }
                if (result != null) {
                    knowledgeCitationService.collectKnowledgeSources(
                            result, artifacts, "ADMIN".equals(role),
                            knowledgeCitationService.isWeatherKnowledgeQuery(extractQueryArg(args)));
                }
                return rawJson;
            }
            if (result != null && !result.isNull() && !result.has("error")) {
                Map<String, Object> artifact = new LinkedHashMap<>();
                artifact.put("tool", toolName);
                artifact.put("type", deriveArtifactType(toolName));
                attachArtifactArgsAndPeriod(artifact, args);
                artifact.put("data", mapper.readerFor(Object.class)
                        .with(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS)
                        .readValue(mapper.treeAsTokens(result)));
                artifacts.add(artifact);
                toolsUsed.add(toolName);
            } else if (result != null && result.has("error")) {
                log.warn("Copilot tool {} returned {}", toolName, result.path("error").asText());
            }
            return rawJson;
        } catch (Exception exception) {
            log.warn("Copilot tool {} unavailable ({})", toolName, exception.getClass().getSimpleName());
            return "{\"error\":\"TOOL_UNAVAILABLE\"}";
        }
    }

    String extractQueryArg(String argsJson) {
        if (argsJson == null || argsJson.isBlank()) return "";
        try {
            return mapper.readTree(argsJson).path("query").asText("");
        } catch (Exception ignored) {
            return "";
        }
    }

    void attachArtifactArgsAndPeriod(Map<String, Object> artifact, String argsJson) {
        if (argsJson == null || argsJson.isBlank()) return;
        try {
            JsonNode parsed = mapper.readTree(argsJson);
            if (parsed instanceof ObjectNode obj && !obj.isEmpty()) {
                Map<String, Object> meta = new LinkedHashMap<>();
                for (String key : List.of("serviceId", "vendorId", "reviewId", "disputeId", "orderId", "from", "to", "groupBy", "horizonDays")) {
                    if (obj.hasNonNull(key)) meta.put(key, obj.get(key).asText());
                }
                if (!meta.isEmpty()) {
                    artifact.put("args", meta);
                }
                if (obj.hasNonNull("from") && obj.hasNonNull("to")) {
                    artifact.put("period", Map.of("from", obj.get("from").asText(), "to", obj.get("to").asText()));
                }
            }
        } catch (Exception ignored) {}
    }

    JsonNode runToolAndCollectArtifact(
            String toolName, String args, Map<String, ToolExecutor> activeTools,
            ToolExecutionContext context, List<Map<String, Object>> artifacts, List<String> toolsUsed
    ) {
        try {
            String role = activeTools == adminToolMap ? "ADMIN" : "VENDOR";
            AiEvalFaultInjector evalFaultInjector = evalFaultInjectorSupplier.get();
            String rawJson;
            boolean faultInjected = false;
            if (evalFaultInjector != null) {
                var injected = evalFaultInjector.interceptTool(toolName, args, context.conversationId(),
                        () -> activeTools.get(toolName).execute(args, context));
                if (injected.isPresent()) {
                    rawJson = injected.get();
                    faultInjected = true;
                } else {
                    rawJson = activeTools.get(toolName).execute(args, context);
                }
            } else {
                rawJson = activeTools.get(toolName).execute(args, context);
            }
            log.info("AI_CHAT_TOOL_TRACE role={} conversationId={} tool={} faultInjected={} args={}",
                    role, context.conversationId(), toolName, faultInjected,
                    SensitiveIdentitySanitizer.sanitizeForLog(args == null ? "{}" : args));
            if (rawJson == null) return null;
            JsonNode result = mapper.reader().with(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS).readTree(rawJson);
            if (result == null || result.isNull()) return null;
            if (result.has("error")) {
                log.warn("Copilot tool {} returned {}", toolName, result.path("error").asText());
                return null;
            }
            Map<String, Object> artifact = new LinkedHashMap<>();
            artifact.put("tool", toolName);
            artifact.put("type", deriveArtifactType(toolName));
            attachArtifactArgsAndPeriod(artifact, args);
            artifact.put("data", mapper.readerFor(Object.class)
                    .with(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS)
                    .readValue(mapper.treeAsTokens(result)));
            artifacts.add(artifact);
            toolsUsed.add(toolName);
            return result;
        } catch (Exception exception) {
            log.warn("Copilot tool {} unavailable ({})", toolName, exception.getClass().getSimpleName());
            return null;
        }
    }

    String deriveArtifactType(String toolName) {
        return switch (toolName) {
            case "admin_revenue_timeseries" -> "ADMIN_REVENUE_CHART_CARD";
            case "admin_booking_cancellation_breakdown" -> "ADMIN_CANCELLATION_BREAKDOWN_CARD";
            case "admin_vendor_diagnostics" -> "ADMIN_CRITICAL_VENDORS_TABLE";
            case "admin_order_risk_assessment" -> "ADMIN_ORDER_RISK_ASSESSMENT_CARD";
            case "admin_dispute_summarize" -> "ADMIN_DISPUTE_BRIEF_CARD";
            case "admin_platform_dashboard", "admin_risk_and_support_queue_overview" -> "ADMIN_KPI_SUMMARY_CARD";
            case "admin_voucher_budget_summary" -> "ADMIN_VOUCHER_BUDGET_CARD";
            case "vendor_text_assessment", "admin_text_assessment" -> "COPILOT_CONTENT_ASSESSMENT_CARD";
            case "vendor_dashboard_summary", "vendor_revenue_and_bookings" -> "VENDOR_KPI_SUMMARY_CARD";
            case "vendor_service_count" -> "VENDOR_SERVICE_COUNT_CARD";
            case "vendor_service_detail" -> "VENDOR_SERVICE_DETAIL_CARD";
            case "vendor_review_coaching" -> "VENDOR_REVIEW_COACHING_CARD";
            case "vendor_slot_advisor" -> "VENDOR_SLOT_ADVISORY_CARD";
            case "vendor_optimize_listing" -> "VENDOR_LISTING_DRAFT_CARD";
            default -> "TOOL_RESULT_CARD";
        };
    }
}
