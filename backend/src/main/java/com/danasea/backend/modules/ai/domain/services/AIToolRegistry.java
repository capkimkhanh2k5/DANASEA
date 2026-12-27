package com.danasea.backend.modules.ai.domain.services;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.stream.Stream;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import com.danasea.backend.modules.ai.infrastructure.knowledge.AiKnowledgeProperties;

@Service
public class AIToolRegistry {

    private static final List<Map<String, Object>> CANONICAL_DEFINITIONS = buildCanonicalDefinitions(false);
    private static final List<Map<String, Object>> CANONICAL_WITH_KNOWLEDGE = buildCanonicalDefinitions(true);

    private final AiKnowledgeProperties knowledgeProperties;

    public AIToolRegistry() {
        this.knowledgeProperties = null;
    }

    @Autowired
    public AIToolRegistry(ObjectProvider<AiKnowledgeProperties> knowledgePropertiesProvider) {
        this.knowledgeProperties = knowledgePropertiesProvider == null
                ? null
                : knowledgePropertiesProvider.getIfAvailable();
    }

    public List<Map<String, Object>> getToolDefinitions() {
        if (knowledgeProperties != null && knowledgeProperties.isEnabledForRole("CUSTOMER")) {
            return CANONICAL_WITH_KNOWLEDGE;
        }
        return CANONICAL_DEFINITIONS;
    }

    private static List<Map<String, Object>> buildCanonicalDefinitions(boolean includeKnowledgeSearch) {
        List<Map<String, Object>> coreTools = List.of(
            Map.of(
                "name", "get_service_detail",
                "description", "Get detailed information about a specific published service by UUID or #SRV-XXXXXXXX code, including real-time options, pricing, and availability",
                "parameters", Map.of(
                    "type", "object",
                    "properties", Map.of(
                        "service_id", Map.of("type", "string", "description", "Service UUID or #SRV-XXXXXXXX display code"),
                        "criteria", Map.of(
                            "type", "object",
                            "description", "Optional travel criteria such as date range (YYYY-MM-DD) and partySize",
                            "properties", Map.of(
                                "from", Map.of("type", "string", "description", "Start travel date YYYY-MM-DD"),
                                "to", Map.of("type", "string", "description", "End travel date YYYY-MM-DD"),
                                "partySize", Map.of("type", "integer", "description", "Number of participants")
                            )
                        )
                    ),
                    "required", List.of("service_id")
                )
            ),
            Map.of(
                "name", "get_policy",
                "description", "Get the exact policy text from system configs for cancellation, refunds, weather cancellation, or safety",
                "parameters", Map.of(
                    "type", "object",
                    "properties", Map.of(
                        "policy_type", Map.of(
                            "type", "string",
                            "enum", List.of("CANCELLATION", "REFUND", "WEATHER_CANCELLATION", "SAFETY", "GENERAL"),
                            "description", "Type of policy to retrieve: CANCELLATION, REFUND, WEATHER_CANCELLATION, SAFETY, or GENERAL"
                        )
                    ),
                    "required", List.of("policy_type")
                )
            ),
            Map.of(
                "name", "get_weather_forecast",
                "description", "Get weather forecast and sea conditions for a specific location and date in Da Nang",
                "parameters", Map.of(
                    "type", "object",
                    "properties", Map.of(
                        "location", Map.of("type", "string", "description", "Location in Da Nang (for example, Son Tra, My Khe, or Man Thai)"),
                        "date", Map.of("type", "string", "description", "Date in YYYY-MM-DD format, from today through 16 days ahead"),
                        "latitude", Map.of("type", List.of("number", "null"), "description", "Optional latitude; provide together with longitude"),
                        "longitude", Map.of("type", List.of("number", "null"), "description", "Optional longitude; provide together with latitude")
                    ),
                    "required", List.of("location", "date")
                )
            ),
            Map.of(
                "name", "get_safety_alert",
                "description", "Get maritime safety status, wave alerts, and danger warnings for sea activities in Da Nang",
                "parameters", Map.of(
                    "type", "object",
                    "properties", Map.of(
                        "location", Map.of("type", "string", "description", "Location in Da Nang (for example, Son Tra Peninsula or My Khe Beach)"),
                        "category", Map.of("type", List.of("string", "null"), "description", "Optional activity category slug used for its safety thresholds"),
                        "latitude", Map.of("type", List.of("number", "null"), "description", "Optional latitude; provide together with longitude"),
                        "longitude", Map.of("type", List.of("number", "null"), "description", "Optional longitude; provide together with latitude")
                    ),
                    "required", List.of("location")
                )
            ),
            Map.of(
                "name", "request_booking_confirmation",
                "description", "Render an interactive booking confirmation card for an explicit user booking request. Only call once the user has identified specific service(s)/activity(ies), travel date(s), and number of participants, and you have verified current option_id and slot_id from live data. For a single service/slot, pass top-level service_id, option_id, slot_id, date, and participants. When booking 2 or more services or time slots together, ALWAYS pass all of them inside the items array in ONE single call so the UI renders ONE unified confirmation card and holds them atomically in a single booking. If the user only expresses generic booking intent without specifying what they want to book, ask clarifying questions first.",
                "parameters", Map.of(
                    "type", "object",
                    "properties", Map.of(
                        "service_id", Map.of("type", "string", "description", "The ID of the service to book (single-item booking)"),
                        "date", Map.of("type", "string", "description", "Booking date in YYYY-MM-DD format (single-item booking)"),
                        "option_id", Map.of("type", "string", "description", "Active option ID from current service data (single-item booking)"),
                        "slot_id", Map.of("type", "string", "description", "Current bookable slot ID from live availability data (single-item booking)"),
                        "participants", Map.of("type", "integer", "description", "Explicit number of participants requested by the user (single-item booking)"),
                        "items", Map.of(
                            "type", "array",
                            "maxItems", 10,
                            "description", "List of services/slots to book together in ONE unified booking hold and confirmation card",
                            "items", Map.of(
                                "type", "object",
                                "properties", Map.of(
                                    "service_id", Map.of("type", "string", "description", "The ID of the service to book"),
                                    "date", Map.of("type", "string", "description", "Booking date in YYYY-MM-DD format"),
                                    "option_id", Map.of("type", "string", "description", "Active option ID from current service data"),
                                    "slot_id", Map.of("type", "string", "description", "Current bookable slot ID from live availability data"),
                                    "participants", Map.of("type", "integer", "description", "Explicit number of participants requested by the user")
                                ),
                                "required", List.of("service_id", "option_id", "slot_id", "date", "participants")
                            )
                        )
                    ),
                    "required", List.of()
                )
            ),
            Map.of(
                "name", "get_payment_providers",
                "description", "Read the currently enabled and disabled payment methods configured on DANASEA (VNPAY, MOMO, SEPAY, PAYPAL, PAYOS, ZALOPAY)",
                "parameters", Map.of(
                    "type", "object",
                    "properties", Map.of(),
                    "required", List.of()
                )
            )
        );
        Stream<Map<String, Object>> stream = Stream.concat(
                coreTools.stream(),
                CustomerFeatureToolDefinitions.definitions().stream());
        if (includeKnowledgeSearch) {
            Map<String, Object> searchKnowledgeTool = Map.of(
                    "name", "search_knowledge",
                    "description", "Search DANASEA approved platform help articles and policies (booking holds, waivers, check-in QR, cancellation preview, reschedule, disputes, weather colour meanings, conservation, and reviews) with canonical policy links",
                    "parameters", Map.of(
                            "type", "object",
                            "properties", Map.of(
                                    "query", Map.of("type", "string", "description", "Focused search query in Vietnamese or English"),
                                    "limit", Map.of("type", "integer", "description", "Maximum number of relevant sections to return (1 to 5)")),
                            "required", List.of("query")));
            stream = Stream.concat(stream, Stream.of(searchKnowledgeTool));
        }
        return stream.map(AIToolRegistry::canonicalizeMap)
                .toList();
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> canonicalizeMap(Map<String, Object> raw) {
        Map<String, Object> ordered = new LinkedHashMap<>();
        for (String priorityKey : List.of("name", "description", "type", "format", "enum", "properties", "items", "required", "parameters")) {
            if (raw.containsKey(priorityKey)) {
                ordered.put(priorityKey, canonicalizeValue(raw.get(priorityKey)));
            }
        }
        Map<String, Object> remaining = new TreeMap<>(raw);
        for (var entry : remaining.entrySet()) {
            if (!ordered.containsKey(entry.getKey())) {
                ordered.put(entry.getKey(), canonicalizeValue(entry.getValue()));
            }
        }
        return Collections.unmodifiableMap(ordered);
    }

    @SuppressWarnings("unchecked")
    private static Object canonicalizeValue(Object value) {
        if (value instanceof Map<?, ?> map) {
            return canonicalizeMap((Map<String, Object>) map);
        }
        if (value instanceof List<?> list) {
            return list.stream().map(AIToolRegistry::canonicalizeValue).toList();
        }
        return value;
    }
}
