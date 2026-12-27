package com.danasea.backend.modules.ai.application.usecases;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import com.danasea.backend.modules.ai.application.dtos.TravelRequest;
import com.danasea.backend.modules.ai.application.services.AiEntityReferenceResolver;
import com.danasea.backend.modules.ai.domain.models.AssistantArtifact;
import com.danasea.backend.modules.ai.domain.models.ToolCall;
import com.danasea.backend.modules.ai.domain.services.ChatHistoryService;
import com.danasea.backend.modules.ai.domain.services.TravelQueryParser;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

import lombok.extern.slf4j.Slf4j;

/**
 * Manages persisted per-conversation state (search criteria, displayed itineraries/orders,
 * booking candidates, and deterministic tool-call argument enrichment/rerouting).
 */
@Slf4j
final class CustomerConversationStateManager {

    static final String RESET_CRITERIA_REGEX =
            ".*\\b(xoa bo loc|bo dieu kien cu|bo tieu chi cu|tim moi hoan toan|bat dau lai|reset|clear filter|clear criteria|new search|start over)\\b.*";
    private static final Pattern ITINERARY_INDEX_REF = Pattern.compile(
            "(?:lich trinh|phuong an|itinerary)(?:\\s+(?:so|thu|number|#))?\\s*#?(\\d{1,2})\\b",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern RADIUS_KM_PATTERN = Pattern.compile(
            "(\\d+(?:[.,]\\d+)?)\\s*km\\b",
            Pattern.CASE_INSENSITIVE);

    private final ChatHistoryService chatHistoryService;
    private final ObjectMapper objectMapper;
    private final Supplier<AiEntityReferenceResolver> entityResolverSupplier;

    CustomerConversationStateManager(
            ChatHistoryService chatHistoryService,
            ObjectMapper objectMapper,
            Supplier<AiEntityReferenceResolver> entityResolverSupplier
    ) {
        this.chatHistoryService = chatHistoryService;
        this.objectMapper = objectMapper;
        this.entityResolverSupplier = entityResolverSupplier == null ? () -> null : entityResolverSupplier;
    }

    static boolean needsBudgetClarification(String message) {
        return TravelQueryParser.requestsBudget(message) && TravelQueryParser.budget(message) == null;
    }

    ObjectNode readContext(UUID conversationId) {
        try {
            String stored = chatHistoryService.getStructuredContext(conversationId).orElse(null);
            if (stored != null && stored.length() <= 32768 && objectMapper.readTree(stored) instanceof ObjectNode object) {
                return object;
            }
        } catch (Exception exception) {
            log.warn("Unable to read structured assistant context for {}", conversationId);
        }
        return objectMapper.createObjectNode();
    }

    String coerceQueryText(JsonNode node) {
        if (node == null || node.isNull() || node.isMissingNode()) {
            return "";
        }
        if (node.isArray()) {
            List<String> parts = new ArrayList<>();
            node.forEach(item -> {
                if (item != null && item.isTextual() && !item.asText().isBlank()) {
                    parts.add(item.asText().trim());
                }
            });
            return String.join(" ", parts);
        }
        return node.isValueNode() ? node.asText("") : "";
    }

    String mergeCriteria(ToolCall call, ObjectNode state, String message) {
        if (Set.of("ai_replan_itinerary", "ai_get_itinerary", "ai_itinerary_history").contains(call.getName())) {
            return mergeItineraryArguments(call, state, message);
        }
        if (!Set.of("ai_smart_search", "ai_recommend_services", "ai_nearby_services", "ai_compare_services",
                "ai_plan_itinerary", "ai_weather_slot", "get_service_detail").contains(call.getName())) {
            return call.getArguments();
        }
        try {
            if (call.getArguments() == null || call.getArguments().length() > 8000) {
                return call.getArguments();
            }
            if (!(objectMapper.readTree(call.getArguments()) instanceof ObjectNode arguments)) {
                return call.getArguments();
            }
            String normalizedMessage = TravelQueryParser.normalize(message);
            boolean explicitReset = !normalizedMessage.isBlank() && normalizedMessage.matches(RESET_CRITERIA_REGEX);
            if (explicitReset) {
                state.remove("criteria");
            }
            ObjectNode saved = (!explicitReset && state.path("criteria") instanceof ObjectNode s) ? s : null;
            ObjectNode criteria = saved != null ? saved.deepCopy() : objectMapper.createObjectNode();
            ObjectNode supplied = arguments.get("criteria") instanceof ObjectNode sup ? sup : null;
            boolean multiServiceMessage = message != null && !message.isBlank()
                    && (TravelQueryParser.includedActivities(message).size() > 1
                            || TravelQueryParser.isMultiActivityOrMultiAreaRequest(message));
            boolean llmSuppliedQuery = supplied != null && supplied.hasNonNull("query")
                    && !coerceQueryText(supplied.get("query")).isBlank();

            if (saved != null && message != null && !message.isBlank()) {
                List<String> savedActivities = TravelQueryParser.includedActivities(coerceQueryText(saved.path("query")));
                String currentQueryCandidate = (supplied != null && supplied.hasNonNull("query"))
                        ? coerceQueryText(supplied.get("query")) : message;
                List<String> currentActivities = TravelQueryParser.includedActivities(currentQueryCandidate);
                boolean switchedActivity = !currentActivities.isEmpty() && !savedActivities.isEmpty()
                        && Collections.disjoint(savedActivities, currentActivities);
                if (switchedActivity) {
                    if (supplied == null || !supplied.hasNonNull("query")) {
                        criteria.put("query", message);
                    }
                    if (supplied == null || !supplied.has("categoryId")) {
                        criteria.remove("categoryId");
                    }
                    if (supplied == null || !supplied.has("interests")) {
                        criteria.remove("interests");
                    }
                    if (supplied == null || !supplied.has("dayStart")) {
                        criteria.remove("dayStart");
                    }
                    if (supplied == null || !supplied.has("dayEnd")) {
                        criteria.remove("dayEnd");
                    }
                }
            }
            if (multiServiceMessage && llmSuppliedQuery) {
                if (supplied == null || !supplied.has("dayStart")) {
                    criteria.remove("dayStart");
                }
                if (supplied == null || !supplied.has("dayEnd")) {
                    criteria.remove("dayEnd");
                }
            }

            if (supplied != null) {
                supplied.properties().forEach(field -> {
                    if (!field.getValue().isNull()) {
                        if ("query".equals(field.getKey()) && field.getValue().isArray()) {
                            criteria.put("query", coerceQueryText(field.getValue()));
                        } else {
                            criteria.set(field.getKey(), field.getValue());
                        }
                    } else {
                        criteria.remove(field.getKey());
                    }
                });
            }

            if (message != null && !message.isBlank()) {
                if (supplied == null || (!supplied.has("from") && !supplied.has("to"))) {
                    try {
                        LocalDate[] dates = TravelQueryParser.dates(message);
                        if (dates[0] != null) {
                            criteria.put("from", dates[0].toString());
                            criteria.put("to", (dates[1] != null ? dates[1] : dates[0]).toString());
                        }
                    } catch (Exception ignored) { }
                }
                if (!(multiServiceMessage && llmSuppliedQuery)
                        && (supplied == null || (!supplied.has("dayStart") && !supplied.has("dayEnd")))) {
                    try {
                        LocalTime[] times = TravelQueryParser.times(message);
                        if (times[0] != null) criteria.put("dayStart", times[0].toString());
                        if (times[1] != null) criteria.put("dayEnd", times[1].toString());
                    } catch (Exception ignored) { }
                }
            }

            BigDecimal budget = TravelQueryParser.budget(message);
            Integer partySize = TravelQueryParser.partySize(message);
            boolean savedHadPartySize = saved != null && saved.hasNonNull("partySize");
            if (partySize != null) {
                criteria.put("partySize", partySize);
            } else if (!savedHadPartySize && TravelQueryParser.mentionsCollectiveGroup(message)) {
                criteria.remove("partySize");
            }
            if ("ai_nearby_services".equals(call.getName()) && !criteria.hasNonNull("radiusKm") && message != null) {
                Matcher radiusMatch = RADIUS_KM_PATTERN.matcher(TravelQueryParser.normalize(message));
                if (radiusMatch.find()) {
                    try {
                        criteria.put("radiusKm", Double.parseDouble(radiusMatch.group(1).replace(',', '.')));
                    } catch (NumberFormatException ignored) { }
                }
            }
            if (budget != null) {
                boolean perPerson = TravelQueryParser.perPersonBudget(message);
                if (perPerson) {
                    int travelers = Math.max(1, criteria.path("partySize").asInt(1));
                    budget = budget.multiply(BigDecimal.valueOf(travelers));
                }
                criteria.put("totalBudget", budget).put("budgetBasis", perPerson ? "PER_PERSON" : "TOTAL");
            } else if (needsBudgetClarification(message)) {
                criteria.remove("totalBudget");
                criteria.put("query", message);
            } else if (saved != null && saved.hasNonNull("totalBudget") && !explicitReset) {
                criteria.set("totalBudget", saved.get("totalBudget"));
            }

            criteria.remove("promoInquiry");
            criteria.remove("usdBudget");
            if (message != null && !message.isBlank()) {
                if (supplied == null || !supplied.has("optionType")) {
                    String requestedOption = TravelQueryParser.requestedOptionType(message);
                    if (requestedOption != null) {
                        criteria.put("optionType", requestedOption);
                    }
                }
                if (TravelQueryParser.asksAboutPromotion(message)) {
                    criteria.put("promoInquiry", true);
                }
                if (TravelQueryParser.hasUsdBudget(message)) {
                    criteria.put("usdBudget", true);
                }
                List<String> msgExclusions = TravelQueryParser.excludedActivities(message);
                if (!msgExclusions.isEmpty() && (supplied == null || !supplied.has("excludedInterests"))) {
                    var exNode = objectMapper.createArrayNode();
                    msgExclusions.forEach(exNode::add);
                    criteria.set("excludedInterests", exNode);
                }
                if (!(multiServiceMessage && llmSuppliedQuery)) {
                    String msgLocation = TravelQueryParser.locationKeyword(message);
                    String currentQuery = criteria.path("query").asText("");
                    if (msgLocation != null && TravelQueryParser.locationKeyword(currentQuery) == null) {
                        criteria.put("query", (currentQuery + " " + msgLocation).trim());
                    }
                }
            }

            if (!criteria.hasNonNull("query")) criteria.put("query", message);
            if (criteria.path("limit").asInt(15) > 15 || !criteria.hasNonNull("limit")) criteria.put("limit", 15);
            arguments.set("criteria", criteria);
            return objectMapper.writeValueAsString(arguments);
        } catch (Exception exception) {
            return call.getArguments();
        }
    }

    void rememberSuccessfulCriteria(ObjectNode state, String arguments, AssistantArtifact card) {
        if (card.sources().isEmpty() || "NEEDS_INPUT".equals(card.status())) return;
        if ("ai_nearby_services".equals(card.tool()) && "NO_MATCHES".equals(card.status())) {
            state.remove("selectedBookingCandidate");
            state.remove("serviceId");
        }
        try {
            JsonNode criteria = objectMapper.readTree(arguments).get("criteria");
            if (criteria != null && criteria.isObject()) {
                objectMapper.treeToValue(criteria, TravelRequest.class).context();
                state.set("criteria", criteria.deepCopy());
            }
            for (String field : List.of("serviceId", "itineraryId", "orderId", "id")) {
                Object value = card.facts().get(field);
                if (value instanceof String text && text.matches("[0-9a-fA-F-]{36}")) state.put(field, text);
            }
            rememberItineraryState(state, card);
            rememberBookingCandidate(state, card);
        } catch (Exception exception) {
            log.debug("Tool result does not contain reusable travel criteria");
        }
    }

    void rememberItineraryState(ObjectNode state, AssistantArtifact card) {
        if ("ai_list_itineraries".equals(card.tool()) && card.facts().get("itineraries") instanceof List<?> itineraries) {
            var displayed = objectMapper.createArrayNode();
            for (int idx = 0; idx < Math.min(10, itineraries.size()); idx++) {
                if (!(itineraries.get(idx) instanceof Map<?, ?> item)) continue;
                ObjectNode entry = objectMapper.createObjectNode();
                entry.put("index", item.get("index") instanceof Number n ? n.intValue() : idx + 1);
                if (item.get("id") instanceof String id) entry.put("id", id);
                if (item.get("version") instanceof Number v) entry.put("version", v.longValue());
                if (item.get("lifecycle") instanceof String lc) entry.put("lifecycle", lc);
                if (item.get("from") instanceof String f) entry.put("from", f);
                if (item.get("to") instanceof String t) entry.put("to", t);
                displayed.add(entry);
            }
            state.set("displayedItineraries", displayed);
        }
        if ("ai_list_orders".equals(card.tool()) && card.facts().get("orders") instanceof List<?> orders) {
            var displayedOrders = objectMapper.createArrayNode();
            for (int idx = 0; idx < Math.min(10, orders.size()); idx++) {
                if (!(orders.get(idx) instanceof Map<?, ?> item)) continue;
                ObjectNode entry = objectMapper.createObjectNode();
                entry.put("index", item.get("index") instanceof Number n ? n.intValue() : idx + 1);
                if (item.get("id") instanceof String id) entry.put("id", id);
                if (item.get("orderCode") instanceof String code) entry.put("orderCode", code);
                if (item.get("status") instanceof String st) entry.put("status", st);
                displayedOrders.add(entry);
            }
            state.set("displayedOrders", displayedOrders);
        }
        if (Set.of("ai_get_itinerary", "ai_replan_itinerary", "ai_itinerary_history").contains(card.tool())) {
            Object version = card.facts().getOrDefault("version", card.facts().get("currentVersion"));
            if (!(version instanceof Number) && card.facts().get("itinerary") instanceof Map<?, ?> it) {
                version = it.get("version");
                if (it.get("id") instanceof String id && id.matches("[0-9a-fA-F-]{36}")) state.put("itineraryId", id);
            }
            if (version instanceof Number n) state.put("itineraryVersion", n.longValue());
        }
    }

    void rememberBookingCandidate(ObjectNode state, AssistantArtifact card) {
        if ("SERVICE_LIST".equals(card.type()) && "AVAILABLE".equals(card.status())
                && card.facts().get("candidates") instanceof List<?> candidates) {
            for (Object cObj : candidates) {
                if (!(cObj instanceof Map<?, ?> c)) continue;
                Object svcObj = c.get("service");
                if (!(svcObj instanceof Map<?, ?> svc)) continue;
                if (!(svc.get("id") instanceof String serviceId) || !serviceId.matches("[0-9a-fA-F-]{36}")) continue;
                if (saveBookableOption(state, serviceId, svc.get("name") instanceof String n ? n : null, svc.get("options"))) {
                    return;
                }
            }
            return;
        }
        if (!"SERVICE_DETAIL".equals(card.type())) return;
        Object rawId = card.facts().getOrDefault("serviceId", card.facts().get("id"));
        if (!(rawId instanceof String serviceId) || !serviceId.matches("[0-9a-fA-F-]{36}")) return;
        saveBookableOption(state, serviceId,
                card.facts().get("name") instanceof String name ? name : null,
                card.facts().get("options"));
    }

    boolean saveBookableOption(ObjectNode state, String serviceId, String serviceName, Object optionsObj) {
        if (!(optionsObj instanceof List<?> options)) return false;
        for (Object optObj : options) {
            if (!(optObj instanceof Map<?, ?> opt) || !(opt.get("id") instanceof String optionId)) continue;
            if (!(opt.get("slots") instanceof List<?> slots) || slots.isEmpty()) continue;
            if (!(slots.getFirst() instanceof Map<?, ?> slot) || !(slot.get("id") instanceof String slotId)) continue;
            ObjectNode selected = objectMapper.createObjectNode();
            selected.put("serviceId", serviceId);
            if (serviceName != null) selected.put("serviceName", serviceName);
            selected.put("optionId", optionId);
            selected.put("slotId", slotId);
            if (slot.get("date") != null) selected.put("date", slot.get("date").toString());
            state.set("selectedBookingCandidate", selected);
            return true;
        }
        return false;
    }

    String mergeItineraryArguments(ToolCall call, ObjectNode state, String message) {
        try {
            ObjectNode args = (call.getArguments() != null && objectMapper.readTree(call.getArguments()) instanceof ObjectNode node)
                    ? node : objectMapper.createObjectNode();
            String currentId = args.path("itineraryId").asText("");
            JsonNode matched = findDisplayedItineraryByIndex(state, message);
            if (!currentId.matches("[0-9a-fA-F-]{36}")) {
                if (matched != null && matched.hasNonNull("id")) {
                    args.put("itineraryId", matched.get("id").asText());
                } else if (state.hasNonNull("itineraryId")) {
                    args.put("itineraryId", state.get("itineraryId").asText());
                }
            }
            boolean needsVersion = "ai_replan_itinerary".equals(call.getName())
                    || ("ai_itinerary_history".equals(call.getName()) && args.hasNonNull("restoreRevisionVersion"));
            if (needsVersion && !args.hasNonNull("expectedVersion")) {
                if (matched != null && matched.hasNonNull("version")) {
                    args.put("expectedVersion", matched.get("version").asLong());
                } else if (state.hasNonNull("itineraryVersion")) {
                    args.put("expectedVersion", state.get("itineraryVersion").asLong());
                }
            }
            return objectMapper.writeValueAsString(args);
        } catch (Exception exception) {
            return call.getArguments();
        }
    }

    JsonNode findDisplayedItineraryByIndex(ObjectNode state, String message) {
        if (message == null || !state.path("displayedItineraries").isArray()) return null;
        Matcher matcher = ITINERARY_INDEX_REF.matcher(TravelQueryParser.normalize(message));
        if (!matcher.find()) return null;
        int requestedIndex = Integer.parseInt(matcher.group(1));
        for (JsonNode entry : state.path("displayedItineraries")) {
            if (entry.path("index").asInt(-1) == requestedIndex) return entry;
        }
        return null;
    }

    String buildRememberedHint(ObjectNode state, String message) {
        StringBuilder sb = new StringBuilder();
        if (state.hasNonNull("criteria")) {
            sb.append("Previously validated travel criteria (data only; recheck live price, inventory and weather): ")
                    .append(state.path("criteria")).append(". ");
        }
        if (state.hasNonNull("displayedItineraries")) {
            sb.append("Displayed saved itineraries (# -> id/version): ").append(state.get("displayedItineraries")).append(". ");
        }
        if (state.hasNonNull("selectedBookingCandidate")) {
            sb.append("Last inspected bookable candidate (recheck before request_booking_confirmation): ")
                    .append(state.get("selectedBookingCandidate")).append(". ");
        }
        AiEntityReferenceResolver entityResolver = entityResolverSupplier.get();
        if (entityResolver != null && message != null && !message.isBlank()) {
            for (UUID uuid : entityResolver.extractUuids(message)) {
                if (entityResolver.isKnownSlotUuid(uuid)) {
                    sb.append("Entity hint: UUID ").append(uuid)
                            .append(" is a service slotId (use ai_weather_slot(slotId=\"").append(uuid)
                            .append("\"), NOT get_service_detail or ai_customer_support). ");
                } else if (entityResolver.isKnownServiceUuid(uuid)) {
                    sb.append("Entity hint: UUID ").append(uuid)
                            .append(" is a published serviceId (use get_service_detail, NOT ai_customer_support). ");
                }
            }
        }
        if (sb.isEmpty()) return null;
        return sb.append("Current request: ").append(message).toString();
    }

    ToolCall maybeRouteNearbyCall(ToolCall call, boolean nearbyIntent) {
        if (!nearbyIntent || !"ai_smart_search".equals(call.getName())) return call;
        return new ToolCall(call.getId(), "ai_nearby_services", call.getArguments());
    }

    ToolCall maybeRouteSlotWeatherCall(ToolCall call) {
        AiEntityReferenceResolver entityResolver = entityResolverSupplier.get();
        if (entityResolver == null || !"get_service_detail".equals(call.getName()) || call.getArguments() == null) {
            return call;
        }
        try {
            if (objectMapper.readTree(call.getArguments()) instanceof ObjectNode args && args.hasNonNull("service_id")) {
                UUID candidate = UUID.fromString(args.get("service_id").asText().trim());
                if (entityResolver.isKnownSlotUuid(candidate) && !entityResolver.isKnownServiceUuid(candidate)) {
                    ObjectNode weatherArgs = objectMapper.createObjectNode().put("slotId", candidate.toString());
                    if (args.has("criteria") && args.get("criteria").isObject()) {
                        weatherArgs.set("criteria", args.get("criteria"));
                    }
                    return new ToolCall(call.getId(), "ai_weather_slot", weatherArgs.toString());
                }
            }
        } catch (Exception ignored) {
        }
        return call;
    }

    String canonicalJson(String raw) {
        if (raw == null || raw.isBlank()) return "";
        try {
            JsonNode tree = objectMapper.readTree(raw);
            return objectMapper.writeValueAsString(canonicalNode(tree));
        } catch (Exception exception) {
            return raw.trim();
        }
    }

    private Object canonicalNode(JsonNode node) {
        if (node == null || node.isNull()) return null;
        if (node.isObject()) {
            Map<String, Object> sorted = new TreeMap<>();
            node.properties().forEach(e -> sorted.put(e.getKey(), canonicalNode(e.getValue())));
            return sorted;
        }
        if (node.isArray()) {
            List<Object> list = new ArrayList<>();
            for (JsonNode item : node) list.add(canonicalNode(item));
            return list;
        }
        if (node.isNumber()) return node.numberValue();
        if (node.isBoolean()) return node.booleanValue();
        return node.asText();
    }
}
