package com.danasea.backend.modules.ai.application.tools;

import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.stream.StreamSupport;

import lombok.extern.slf4j.Slf4j;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.security.access.AccessDeniedException;

import com.danasea.backend.modules.ai.application.dtos.TravelRequest;
import com.danasea.backend.modules.ai.application.services.AiEntityReferenceResolver;
import com.danasea.backend.modules.order.domain.exceptions.OrderNotFoundException;
import com.danasea.backend.modules.order.domain.exceptions.SubOrderNotFoundException;
import com.danasea.backend.modules.order.domain.exceptions.UnauthorizedOrderAccessException;
import com.danasea.backend.modules.ai.application.usecases.CompareServicesUseCase;
import com.danasea.backend.modules.ai.application.usecases.CustomerMarineBriefingUseCase;
import com.danasea.backend.modules.ai.application.usecases.CustomerSupportUseCase;
import com.danasea.backend.modules.ai.application.usecases.DiscoverServicesUseCase;
import com.danasea.backend.modules.ai.application.usecases.PlanItineraryUseCase;
import com.danasea.backend.modules.ai.application.usecases.PlanItineraryUseCase.PlanningDiagnostics;
import com.danasea.backend.modules.ai.application.usecases.PlanItineraryUseCase.Replanned;
import com.danasea.backend.modules.ai.application.usecases.ReviewSummaryUseCase;
import com.danasea.backend.modules.ai.application.usecases.WeatherAwareUseCase;
import com.danasea.backend.modules.ai.domain.exceptions.AiResourceNotFoundException;
import com.danasea.backend.modules.ai.domain.exceptions.AiStateConflictException;
import com.danasea.backend.modules.ai.domain.models.ItineraryPlan.Item;
import com.danasea.backend.modules.ai.domain.models.ItineraryPlan.Preview;
import com.danasea.backend.modules.ai.domain.models.ItineraryPlan.Proposal;
import com.danasea.backend.modules.ai.domain.models.ItineraryPlan.Revision;
import com.danasea.backend.modules.ai.domain.models.ItineraryPlan.Saved;
import com.danasea.backend.modules.ai.domain.models.TravelContext;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import com.danasea.backend.shared.util.DisplayCodeFormatter;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

@Slf4j
public class CustomerFeatureTool implements ToolExecutor {
    private static final Pattern ISO_DATE_PATTERN = Pattern.compile("^\\d{4}-\\d{2}-\\d{2}$");
    private static final Set<String> AUTHENTICATED_TOOLS = Set.of(
            "ai_plan_itinerary", "ai_replan_itinerary", "ai_list_itineraries",
            "ai_get_itinerary", "ai_itinerary_history", "ai_list_orders",
            "ai_customer_support", "ai_marine_briefing");
    private final String name;
    private final DiscoverServicesUseCase discovery;
    private final CompareServicesUseCase comparisons;
    private final PlanItineraryUseCase plans;
    private final ReviewSummaryUseCase reviews;
    private final WeatherAwareUseCase weather;
    private final CustomerSupportUseCase support;
    private final CustomerMarineBriefingUseCase marineBriefing;
    private final AiEntityReferenceResolver entityResolver;
    private final ObjectMapper mapper;

    public CustomerFeatureTool(String name, DiscoverServicesUseCase discovery, CompareServicesUseCase comparisons,
                               PlanItineraryUseCase plans, ReviewSummaryUseCase reviews, WeatherAwareUseCase weather,
                               CustomerSupportUseCase support, ObjectMapper mapper) {
        this(name, discovery, comparisons, plans, reviews, weather, support, null, null, mapper);
    }

    public CustomerFeatureTool(String name, DiscoverServicesUseCase discovery, CompareServicesUseCase comparisons,
                               PlanItineraryUseCase plans, ReviewSummaryUseCase reviews, WeatherAwareUseCase weather,
                               CustomerSupportUseCase support, CustomerMarineBriefingUseCase marineBriefing, ObjectMapper mapper) {
        this(name, discovery, comparisons, plans, reviews, weather, support, marineBriefing, null, mapper);
    }

    public CustomerFeatureTool(String name, DiscoverServicesUseCase discovery, CompareServicesUseCase comparisons,
                               PlanItineraryUseCase plans, ReviewSummaryUseCase reviews, WeatherAwareUseCase weather,
                               CustomerSupportUseCase support, CustomerMarineBriefingUseCase marineBriefing,
                               AiEntityReferenceResolver entityResolver, ObjectMapper mapper) {
        this.name = name; this.discovery = discovery; this.comparisons = comparisons; this.plans = plans;
        this.reviews = reviews; this.weather = weather; this.support = support;
        this.marineBriefing = marineBriefing; this.entityResolver = entityResolver; this.mapper = mapper;
    }

    @Override public String getName() { return name; }
    @Override public String execute(String argumentsJson) { return execute(argumentsJson, null); }

    @Override
    public String execute(String argumentsJson, ToolExecutionContext context) {
        try {
            if (argumentsJson == null || argumentsJson.length() > 8000) throw new IllegalArgumentException("Invalid tool input length");
            JsonNode args = mapper.readTree(argumentsJson);
            if (args == null || !args.isObject()) throw new IllegalArgumentException("Arguments must be a JSON object");
            SupportedLanguage language = context == null || context.language() == null ? SupportedLanguage.VI : context.language();
            UUID userId = context == null ? null : context.userId();
            if (AUTHENTICATED_TOOLS.contains(name) && userId == null) {
                return error("AUTHENTICATION_REQUIRED", "Authenticate before using private AI features");
            }
            if ("ai_marine_briefing".equals(name)) {
                if (marineBriefing == null) return error("FEATURE_UNAVAILABLE", "Marine briefing feature is not configured");
                if (!args.hasNonNull("orderId")) return error("ORDER_ID_REQUIRED", "orderId is required");
            }
            Object result = switch (name) {
                case "ai_smart_search" -> discovery.execute(criteria(args), "SEARCH", language);
                case "ai_recommend_services" -> discovery.execute(criteria(args), "RECOMMENDATION", language, userId);
                case "ai_nearby_services" -> discovery.execute(criteria(args), "NEARBY", language);
                case "ai_compare_services" -> comparisons.execute(serviceIds(args, "serviceIds"), criteria(args), language);
                case "ai_plan_itinerary" -> planItinerary(userId, args, language);
                case "ai_replan_itinerary" -> replanItinerary(userId, args, language);
                case "ai_list_itineraries" -> listItineraries(userId, args);
                case "ai_get_itinerary" -> getItinerary(userId, args);
                case "ai_itinerary_history" -> itineraryHistory(userId, args, language);
                case "ai_review_summary" -> reviews.execute(resolveServiceId(args, "serviceId"), language);
                case "ai_weather_slot" -> weather.execute(
                        optionalServiceId(args, "serviceId"),
                        optionalUuid(args, "optionId"),
                        resolveSlotId(args, "slotId"),
                        args.hasNonNull("criteria") && args.get("criteria").isObject() ? criteria(args) : null,
                        language);
                case "ai_list_orders" -> listOrders(userId, args);
                case "ai_customer_support" -> support.execute(userId,
                        args.hasNonNull("orderId") ? resolveCustomerOrderId(userId, args, "orderId") : null,
                        args.path("message").asText("Kiểm tra thông tin đơn hàng"),
                        args.path("includeCancellationPreview").asBoolean(false));
                case "ai_marine_briefing" -> marineBriefing.getMarineBriefing(userId, resolveCustomerOrderId(userId, args, "orderId"), language);
                default -> throw new IllegalArgumentException("Unknown customer feature tool");
            };
            return mapper.writeValueAsString(result);
        } catch (IllegalArgumentException exception) {
            return error("INVALID_ARGUMENTS", exception.getMessage());
        } catch (OrderNotFoundException | SubOrderNotFoundException | UnauthorizedOrderAccessException | AccessDeniedException exception) {
            return error("ORDER_NOT_FOUND_OR_DENIED", "The requested order was not found in your account");
        } catch (AiResourceNotFoundException exception) {
            String message = exception.getMessage();
            String code = message != null && message.contains("revision") ? "REVISION_NOT_FOUND" : "ITINERARY_NOT_FOUND";
            return error(code, message != null ? message : "Itinerary not found");
        } catch (AiStateConflictException | ObjectOptimisticLockingFailureException exception) {
            return error("VERSION_CONFLICT_RELOAD_REQUIRED",
                    "Itinerary version has changed. Read the latest itinerary and proposals before replanning.");
        } catch (Exception exception) {
            log.error("Customer tool {} failed unexpectedly: {}", name, exception.getMessage(), exception);
            return error("FEATURE_UNAVAILABLE", "The requested feature is unavailable or access was denied");
        }
    }

    private ObjectNode planItinerary(UUID userId, JsonNode args, SupportedLanguage language) throws Exception {
        TravelContext criteria = criteria(args);
        criteria.validatePlanningDates();
        PlanningDiagnostics diagnostics;
        Preview preview;
        try {
            preview = plans.preview(userId, criteria, language);
            diagnostics = plans.lastDiagnostics();
        } finally {
            plans.clearLastDiagnostics();
        }
        if (diagnostics == null) {
            diagnostics = PlanItineraryUseCase.extractDiagnostics(preview.alternatives());
        }
        ObjectNode out = mapper.valueToTree(preview);
        String status = preview.alternatives().isEmpty() ? "NEEDS_REVIEW"
                : preview.alternatives().getFirst().plan().status();
        out.put("status", status);
        if (!preview.alternatives().isEmpty()) {
            List<String> requiredInputs = preview.alternatives().getFirst().plan().unresolvedConstraints().stream()
                    .filter(value -> value.startsWith("REQUIRED_INPUT:"))
                    .map(value -> value.substring("REQUIRED_INPUT:".length()))
                    .toList();
            if (!requiredInputs.isEmpty()) {
                out.putPOJO("requiredInputs", requiredInputs);
            }
        }
        out.put("planningDurationMs", diagnostics.planningDurationMs());
        out.put("choicesEvaluated", diagnostics.choicesEvaluated());
        out.putPOJO("rejectionCounts", diagnostics.rejectionCounts());
        return out;
    }

    private ObjectNode replanItinerary(UUID userId, JsonNode args, SupportedLanguage language) throws Exception {
        UUID itineraryId = resolveItineraryId(userId, args, "itineraryId");
        long expectedVersion = version(args);
        TravelContext replacement = args.hasNonNull("criteria") ? criteria(args) : null;
        if (replacement != null) {
            replacement.validatePlanningDates();
        }
        Set<UUID> excludedServices = Set.copyOf(optionalServiceIds(args, "excludedServiceIds"));
        Set<UUID> excludedSlots = Set.copyOf(optionalSlotIds(args, "excludedSlotIds"));
        Integer targetItemIndex = args.hasNonNull("targetItemIndex") ? boundedInt(args, "targetItemIndex", 1, 20) : null;
        LocalTime targetDayStart = optionalTime(args, "targetDayStart");
        LocalTime targetDayEnd = optionalTime(args, "targetDayEnd");
        if (targetItemIndex == null && (targetDayStart != null || targetDayEnd != null)) {
            throw new IllegalArgumentException("targetItemIndex is required when targetDayStart or targetDayEnd is provided");
        }
        PlanningDiagnostics diagnostics;
        Replanned replanned;
        try {
            if (targetItemIndex != null) {
                replanned = plans.replanItemToWindow(itineraryId, userId, expectedVersion, targetItemIndex,
                        targetDayStart, targetDayEnd, replacement, excludedServices, excludedSlots, language);
            } else {
                replanned = plans.replan(itineraryId, userId, expectedVersion, replacement,
                        excludedServices, excludedSlots, args.path("trigger").asText("CUSTOMER_REQUEST"), language);
            }
            diagnostics = plans.lastDiagnostics();
        } finally {
            plans.clearLastDiagnostics();
        }
        if (diagnostics == null) {
            diagnostics = new PlanningDiagnostics(0L, 0, 0, 0, Map.of());
        }
        ObjectNode out = mapper.valueToTree(replanned);
        out.put("itineraryId", replanned.itinerary().id().toString());
        out.put("itineraryCode", replanned.itinerary().itineraryCode());
        String status = replanned.proposal() != null && replanned.proposal().plan() != null
                ? replanned.proposal().plan().status() : "PROPOSED";
        out.put("status", status);
        out.put("planningDurationMs", diagnostics.planningDurationMs());
        out.put("choicesEvaluated", diagnostics.choicesEvaluated());
        out.putPOJO("rejectionCounts", diagnostics.rejectionCounts());
        return out;
    }

    private Map<String, Object> listItineraries(UUID userId, JsonNode args) {
        int page = args.hasNonNull("page") ? boundedInt(args, "page", 0, 10000) : 0;
        int size = args.hasNonNull("size") ? boundedInt(args, "size", 1, 20) : 10;
        List<Saved> savedList = plans.list(userId, page, size);
        List<Map<String, Object>> summaries = new ArrayList<>();
        for (int index = 0; index < savedList.size(); index++) {
            Saved saved = savedList.get(index);
            Map<String, Object> entry = new LinkedHashMap<>();
            entry.put("index", index + 1);
            entry.put("id", saved.id());
            entry.put("itineraryCode", saved.itineraryCode());
            entry.put("version", saved.version());
            entry.put("lifecycle", saved.lifecycle());
            entry.put("totalPrice", saved.plan() == null ? null : saved.plan().totalPrice());
            entry.put("from", saved.plan() != null && saved.plan().context() != null ? saved.plan().context().from() : null);
            entry.put("to", saved.plan() != null && saved.plan().context() != null ? saved.plan().context().to() : null);
            List<Map<String, Object>> itemSummaries = summarizeItems(saved);
            entry.put("itemCount", itemSummaries.size());
            entry.put("items", itemSummaries);
            entry.put("createdAt", saved.createdAt());
            entry.put("updatedAt", saved.updatedAt());
            summaries.add(entry);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("status", savedList.isEmpty() ? "NO_ITINERARIES" : "AVAILABLE");
        out.put("page", page);
        out.put("size", size);
        out.put("count", summaries.size());
        out.put("itineraries", summaries);
        return out;
    }

    private Map<String, Object> getItinerary(UUID userId, JsonNode args) {
        UUID itineraryId = resolveItineraryId(userId, args, "itineraryId");
        Saved saved = plans.get(itineraryId, userId);
        List<Proposal> pendingProposals = plans.proposals(itineraryId, userId).stream()
                .filter(proposal -> "PENDING".equals(proposal.state()))
                .toList();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("status", "AVAILABLE");
        out.put("id", saved.id());
        out.put("itineraryId", saved.id());
        out.put("itineraryCode", saved.itineraryCode());
        out.put("version", saved.version());
        out.put("lifecycle", saved.lifecycle());
        out.put("bookingChanged", saved.bookingChanged());
        out.put("createdAt", saved.createdAt());
        out.put("updatedAt", saved.updatedAt());
        out.put("plan", saved.plan());
        out.put("items", summarizeItems(saved));
        out.put("pendingProposals", pendingProposals);
        return out;
    }

    private Map<String, Object> itineraryHistory(UUID userId, JsonNode args, SupportedLanguage language) {
        UUID itineraryId = resolveItineraryId(userId, args, "itineraryId");
        Long restoreRevisionVersion = args.hasNonNull("restoreRevisionVersion")
                ? nonNegativeLong(args, "restoreRevisionVersion") : null;
        Long expectedVersion = args.hasNonNull("expectedVersion") ? nonNegativeLong(args, "expectedVersion") : null;
        if (restoreRevisionVersion != null && expectedVersion == null) {
            throw new IllegalArgumentException("expectedVersion is required when restoring a revision");
        }
        Saved saved = plans.get(itineraryId, userId);
        Proposal restoredProposal = null;
        if (restoreRevisionVersion != null) {
            try {
                restoredProposal = plans.restoreFromRevision(itineraryId, userId, expectedVersion, restoreRevisionVersion, language);
            } finally {
                plans.clearLastDiagnostics();
            }
        }
        List<Revision> revisions = plans.revisions(itineraryId, userId);
        List<Proposal> proposals = plans.proposals(itineraryId, userId);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("status", "AVAILABLE");
        out.put("itineraryId", saved.id());
        out.put("itineraryCode", saved.itineraryCode());
        out.put("currentVersion", saved.version());
        out.put("lifecycle", saved.lifecycle());
        out.put("revisions", revisions);
        out.put("proposals", proposals);
        if (restoredProposal != null) {
            out.put("restoredProposal", restoredProposal);
        }
        out.put("bookingChanged", false);
        return out;
    }

    private List<Map<String, Object>> summarizeItems(Saved saved) {
        if (saved.plan() == null || saved.plan().items() == null) return List.of();
        List<Item> items = saved.plan().items();
        List<Map<String, Object>> result = new ArrayList<>();
        for (int index = 0; index < items.size(); index++) {
            Item item = items.get(index);
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("index", index + 1);
            row.put("serviceId", item.serviceId());
            row.put("serviceCode", DisplayCodeFormatter.format(item.serviceId(), DisplayCodeFormatter.PREFIX_SERVICE));
            row.put("serviceName", item.serviceName());
            row.put("optionId", item.optionId());
            row.put("slotId", item.slotId());
            row.put("slotCode", DisplayCodeFormatter.format(item.slotId(), DisplayCodeFormatter.PREFIX_SLOT));
            row.put("start", item.start());
            row.put("end", item.end());
            row.put("partyTotal", item.partyTotal());
            row.put("weatherStatus", item.weatherStatus());
            result.add(row);
        }
        return result;
    }

    private TravelContext criteria(JsonNode args) throws Exception {
        if (!args.hasNonNull("criteria") || !args.get("criteria").isObject()) throw new IllegalArgumentException("criteria is required");
        ObjectNode normalized = ((ObjectNode) args.get("criteria")).deepCopy();
        if ("ai_recommend_services".equals(name) && !normalized.hasNonNull("useSavedPreferences")) {
            normalized.put("useSavedPreferences", true);
        }
        coerceQueryArrayToString(normalized);
        promoteMisplacedIsoDate(normalized, "dayStart", "from");
        promoteMisplacedIsoDate(normalized, "dayEnd", "to");
        return mapper.treeToValue(normalized, TravelRequest.class).context();
    }

    private static void coerceQueryArrayToString(ObjectNode criteria) {
        if (!criteria.hasNonNull("query") || !criteria.get("query").isArray()) return;
        List<String> parts = new ArrayList<>();
        for (JsonNode item : criteria.get("query")) {
            if (item != null && item.isTextual() && !item.asText().isBlank()) {
                parts.add(item.asText().trim());
            }
        }
        criteria.put("query", String.join(" ", parts));
    }

    private static void promoteMisplacedIsoDate(ObjectNode criteria, String timeField, String dateField) {
        if (!criteria.hasNonNull(timeField) || !criteria.get(timeField).isTextual()) return;
        String value = criteria.get(timeField).asText().trim();
        if (ISO_DATE_PATTERN.matcher(value).matches()) {
            try {
                LocalDate.parse(value);
                if (!criteria.hasNonNull(dateField) || criteria.get(dateField).asText("").isBlank()) {
                    criteria.put(dateField, value);
                }
                criteria.remove(timeField);
            } catch (DateTimeException ignored) { }
        }
    }

    private UUID resolveSlotId(JsonNode args, String key) {
        if (!args.path(key).isTextual()) throw new IllegalArgumentException(key + " must be a UUID or #SLOT-XXXXXXXX code");
        String raw = args.get(key).asText().trim();
        if (entityResolver != null) {
            var resolved = entityResolver.resolveSlotId(raw);
            if (resolved.isPresent()) return resolved.get();
        }
        return UUID.fromString(raw);
    }

    private UUID resolveServiceId(JsonNode args, String key) {
        if (!args.path(key).isTextual()) throw new IllegalArgumentException(key + " must be a UUID or #SRV-XXXXXXXX code");
        String raw = args.get(key).asText().trim();
        if (entityResolver != null) {
            var resolved = entityResolver.resolveServiceId(raw);
            if (resolved.isPresent()) return resolved.get();
        }
        return UUID.fromString(raw);
    }

    private UUID optionalServiceId(JsonNode args, String key) {
        if (!args.hasNonNull(key) || !args.get(key).isTextual() || args.get(key).asText().isBlank()) return null;
        return resolveServiceId(args, key);
    }

    private UUID optionalUuid(JsonNode args, String key) {
        if (!args.hasNonNull(key) || !args.get(key).isTextual() || args.get(key).asText().isBlank()) return null;
        return UUID.fromString(args.get(key).asText().trim());
    }

    private Map<String, Object> listOrders(UUID userId, JsonNode args) {
        int limit = args.hasNonNull("limit") ? boundedInt(args, "limit", 1, 10) : 5;
        var ownedOrders = support.listOrders(userId, limit);
        List<Map<String, Object>> summaries = new ArrayList<>();
        for (int index = 0; index < ownedOrders.size(); index++) {
            var order = ownedOrders.get(index);
            Map<String, Object> entry = new LinkedHashMap<>();
            entry.put("index", index + 1);
            entry.put("id", order.id());
            entry.put("orderCode", order.orderCode());
            entry.put("status", order.status());
            entry.put("paymentStatus", order.paymentStatus());
            entry.put("totalAmount", order.totalAmount());
            entry.put("createdAt", order.createdAt());
            entry.put("items", order.items());
            summaries.add(entry);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("status", summaries.isEmpty() ? "NO_ORDERS" : "AVAILABLE");
        out.put("count", summaries.size());
        out.put("orders", summaries);
        return out;
    }

    private UUID resolveCustomerOrderId(UUID userId, JsonNode args, String key) {
        if (!args.path(key).isTextual()) {
            throw new IllegalArgumentException(key + " must be a string");
        }
        String raw = args.get(key).asText().trim();
        if (raw.isEmpty()) {
            throw new IllegalArgumentException(key + " is required");
        }
        if (entityResolver != null) {
            var resolved = entityResolver.resolveOrderForCustomer(userId, raw);
            if (resolved.isPresent()) {
                return resolved.get().masterOrderId();
            }
        }
        try {
            return UUID.fromString(raw);
        } catch (IllegalArgumentException exception) {
            throw new OrderNotFoundException(UUID.nameUUIDFromBytes(raw.getBytes()));
        }
    }

    private UUID id(JsonNode args, String key) {
        if (!args.path(key).isTextual()) throw new IllegalArgumentException(key + " must be a UUID");
        return UUID.fromString(args.get(key).asText());
    }

    private long version(JsonNode args) {
        if (!args.path("expectedVersion").isIntegralNumber() || !args.path("expectedVersion").canConvertToLong()
                || args.path("expectedVersion").asLong() < 0) throw new IllegalArgumentException("expectedVersion is required");
        return args.get("expectedVersion").asLong();
    }

    private long nonNegativeLong(JsonNode args, String key) {
        if (!args.path(key).isIntegralNumber() || !args.path(key).canConvertToLong()
                || args.path(key).asLong() < 0) throw new IllegalArgumentException(key + " must be a non-negative integer");
        return args.get(key).asLong();
    }

    private int boundedInt(JsonNode args, String key, int min, int max) {
        if (!args.path(key).isIntegralNumber() || !args.path(key).canConvertToInt()) {
            throw new IllegalArgumentException(key + " must be an integer");
        }
        int value = args.get(key).asInt();
        if (value < min || value > max) {
            throw new IllegalArgumentException(key + " must be between " + min + " and " + max);
        }
        return value;
    }

    private LocalTime optionalTime(JsonNode args, String key) {
        if (!args.hasNonNull(key)) return null;
        if (!args.path(key).isTextual()) throw new IllegalArgumentException(key + " must be HH:mm");
        try {
            return LocalTime.parse(args.get(key).asText().trim());
        } catch (DateTimeException exception) {
            throw new IllegalArgumentException("Invalid " + key + " time format", exception);
        }
    }

    private UUID resolveItineraryId(UUID userId, JsonNode args, String key) {
        if (!args.path(key).isTextual()) {
            throw new IllegalArgumentException(key + " must be a UUID or #ITIN-XXXXXXXX code");
        }
        String raw = args.get(key).asText().trim();
        if (entityResolver != null) {
            var resolved = entityResolver.resolveItineraryForCustomer(userId, raw);
            if (resolved.isPresent()) return resolved.get();
        }
        return UUID.fromString(raw);
    }

    private List<UUID> optionalServiceIds(JsonNode args, String key) {
        return args.hasNonNull(key) ? serviceIds(args, key) : List.of();
    }

    private List<UUID> serviceIds(JsonNode args, String key) {
        if (!args.path(key).isArray() || args.path(key).size() > 50) throw new IllegalArgumentException(key + " must be a bounded UUID/code array");
        return StreamSupport.stream(args.get(key).spliterator(), false).map(value -> {
            String raw = value.asText().trim();
            if (entityResolver != null) {
                var resolved = entityResolver.resolveServiceId(raw);
                if (resolved.isPresent()) return resolved.get();
            }
            return UUID.fromString(raw);
        }).toList();
    }

    private List<UUID> optionalSlotIds(JsonNode args, String key) {
        if (!args.hasNonNull(key)) return List.of();
        if (!args.path(key).isArray() || args.path(key).size() > 50) throw new IllegalArgumentException(key + " must be a bounded UUID/code array");
        return StreamSupport.stream(args.get(key).spliterator(), false).map(value -> {
            String raw = value.asText().trim();
            if (entityResolver != null) {
                var resolved = entityResolver.resolveSlotId(raw);
                if (resolved.isPresent()) return resolved.get();
            }
            return UUID.fromString(raw);
        }).toList();
    }

    private List<UUID> optionalIds(JsonNode args, String key) { return args.hasNonNull(key) ? ids(args, key) : List.of(); }
    private List<UUID> ids(JsonNode args, String key) {
        if (!args.path(key).isArray() || args.path(key).size() > 50) throw new IllegalArgumentException(key + " must be a bounded UUID array");
        return StreamSupport.stream(args.get(key).spliterator(), false).map(value -> UUID.fromString(value.asText())).toList();
    }
    private String error(String code, String message) {
        try { return mapper.writeValueAsString(Map.of("error", code, "message", message)); }
        catch (Exception exception) { return "{\"error\":\"FEATURE_UNAVAILABLE\"}"; }
    }
}
