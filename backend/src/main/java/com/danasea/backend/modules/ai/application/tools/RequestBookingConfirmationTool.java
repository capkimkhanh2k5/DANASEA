package com.danasea.backend.modules.ai.application.tools;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import com.danasea.backend.modules.ai.application.ports.ConfirmationCardStorePort;
import com.danasea.backend.modules.ai.application.ports.TravelWeatherPort;
import com.danasea.backend.modules.ai.domain.models.ConfirmationCard;
import com.danasea.backend.modules.ai.domain.models.TravelContext;
import com.danasea.backend.modules.ai.domain.models.ParticipantGrouping;
import com.danasea.backend.modules.service.application.api.AiCatalogReadApi;
import com.danasea.backend.modules.service.application.api.AiCatalogReadApi.PublishedService;
import com.danasea.backend.modules.service.application.api.AiCatalogReadApi.Slot;
import com.danasea.backend.modules.service.application.dtos.ServiceDetailResult;
import com.danasea.backend.modules.service.application.usecases.GetPublicServiceDetailUseCase;
import com.danasea.backend.modules.service.domain.exceptions.ServiceNotFoundException;
import com.danasea.backend.modules.service.domain.ports.ServiceAvailabilityPort;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import com.danasea.backend.shared.util.DisplayCodeFormatter;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.ObjectMapper;

@Slf4j
@Component
public class RequestBookingConfirmationTool implements ConversationAwareToolExecutor {

    private static final String STATUS_CONFIRMATION_PENDING = "CONFIRMATION_PENDING";
    private static final int MAX_PARTICIPANTS = 100;
    private static final int MAX_ITEMS = 10;
    private static final int MAX_HOLD_ITEMS = 20;

    private record ResolvedNativeItem(
            UUID serviceId,
            String serviceName,
            String primaryImageUrl,
            BigDecimal averageRating,
            Integer durationMinutes,
            UUID optionId,
            String optionName,
            UUID slotId,
            String canonicalDate,
            int participants,
            int quantity,
            List<Integer> participantsPerPackage,
            BigDecimal unitPrice,
            BigDecimal partyTotal,
            String forecastTier,
            Map<String, Object> weatherAssessment,
            String pricingUnit
    ) {}

    private record ItemResolution(ResolvedNativeItem item, String errorJson) {}

    private final ObjectMapper objectMapper;
    private final ConfirmationCardStorePort cardStorePort;
    private final GetPublicServiceDetailUseCase serviceDetailUseCase;
    private final ServiceAvailabilityPort serviceAvailabilityPort;
    private final AiCatalogReadApi catalog;
    private TravelWeatherPort travelWeatherPort;
    private LocalizedMessageService messages = LocalizedMessageService.standalone();

    @Autowired(required = false)
    public void setTravelWeatherPort(TravelWeatherPort travelWeatherPort) {
        this.travelWeatherPort = travelWeatherPort;
    }

    @Autowired
    void setLocalizedMessageService(LocalizedMessageService messages) {
        this.messages = messages;
    }

    @Autowired
    public RequestBookingConfirmationTool(ObjectMapper objectMapper,
                                          ConfirmationCardStorePort cardStorePort,
                                          GetPublicServiceDetailUseCase serviceDetailUseCase,
                                          ServiceAvailabilityPort serviceAvailabilityPort,
                                          AiCatalogReadApi catalog) {
        this.objectMapper = objectMapper;
        this.cardStorePort = cardStorePort;
        this.serviceDetailUseCase = serviceDetailUseCase;
        this.serviceAvailabilityPort = serviceAvailabilityPort;
        this.catalog = catalog;
    }

    public RequestBookingConfirmationTool(ObjectMapper mapper, ConfirmationCardStorePort store,
                                          GetPublicServiceDetailUseCase details, ServiceAvailabilityPort slots) {
        this(mapper, store, details, slots, null);
    }

    public RequestBookingConfirmationTool(ObjectMapper objectMapper,
                                          ConfirmationCardStorePort cardStorePort,
                                          GetPublicServiceDetailUseCase serviceDetailUseCase) {
        this(objectMapper, cardStorePort, serviceDetailUseCase, null);
    }

    public RequestBookingConfirmationTool(ObjectMapper objectMapper) {
        this(objectMapper, null, null, null);
    }

    public RequestBookingConfirmationTool() {
        this(JsonMapper.builder().build());
    }

    @Override
    public String getName() {
        return "request_booking_confirmation";
    }

    @Override
    public String execute(String argumentsJson) {
        return error("CONVERSATION_CONTEXT_REQUIRED", "A conversation context is required to create a confirmation card");
    }

    @Override
    public String execute(String argumentsJson, ToolExecutionContext context) {
        SupportedLanguage language = context == null || context.language() == null
                ? SupportedLanguage.VI
                : context.language();
        return executeInternal(argumentsJson, context == null ? null : context.conversationId(), language,
                context == null ? null : context.userId());
    }

    @Override
    public String execute(String argumentsJson, UUID conversationId) {
        return executeInternal(argumentsJson, conversationId, SupportedLanguage.VI, null);
    }

    private String executeInternal(String argumentsJson, UUID conversationId, SupportedLanguage language, UUID ownerId) {
        if (conversationId == null || cardStorePort == null || catalog == null && (serviceDetailUseCase == null
                || serviceAvailabilityPort == null)) {
            return error("CONFIRMATION_UNAVAILABLE", "Booking confirmation is temporarily unavailable");
        }

        try {
            JsonNode arguments = objectMapper.readTree(argumentsJson);
            if (arguments == null || !arguments.isObject()) {
                return error("INVALID_ARGUMENTS", "arguments must be a JSON object");
            }
            if (arguments.hasNonNull("items")) {
                JsonNode itemsNode = arguments.get("items");
                if (!itemsNode.isArray()) {
                    return error("INVALID_ARGUMENTS", "items must be a JSON array");
                }
                if (itemsNode.isEmpty()) {
                    return error("INVALID_ARGUMENTS", "items must not be empty");
                }
                if (itemsNode.size() == 1) {
                    JsonNode single = itemsNode.get(0);
                    if (single == null || !single.isObject()) {
                        return error("INVALID_ARGUMENTS", "each item in items must be a JSON object");
                    }
                    return executeSingle(single, conversationId, language, ownerId);
                }
                return multiItemConfirmation(itemsNode, conversationId, language, ownerId);
            }
            return executeSingle(arguments, conversationId, language, ownerId);
        } catch (ServiceNotFoundException exception) {
            return error("SERVICE_NOT_FOUND", "Service not found or not published");
        } catch (IllegalArgumentException exception) {
            return error("INVALID_ARGUMENTS", exception.getMessage());
        } catch (Exception exception) {
            return error("CONFIRMATION_UNAVAILABLE", "Booking confirmation is temporarily unavailable");
        }
    }

    private String executeSingle(JsonNode arguments, UUID conversationId, SupportedLanguage language, UUID ownerId) throws Exception {
        UUID serviceId = parseServiceId(arguments);
        String date = requiredText(arguments, "date", 100);
        int participants = requiredParticipants(arguments);
        if (catalog != null) {
            ItemResolution resolution = resolveNativeItem(arguments, language, null);
            if (resolution.errorJson() != null) {
                return resolution.errorJson();
            }
            return persistAndFormatSingleItem(resolution.item(), conversationId, language, ownerId);
        }
        ServiceDetailResult service = serviceDetailUseCase.execute(serviceId, null, null);
        List<String> availableSlots = service.getAvailableSlots() == null ? List.of() : service.getAvailableSlots();
        if (!availableSlots.contains(date)) {
            return objectMapper.writeValueAsString(Map.of(
                    "error", "SLOT_UNAVAILABLE",
                    "message", "The requested slot is not available",
                    "availableSlots", availableSlots.stream().limit(10).toList()
            ));
        }
        UUID slotId = serviceAvailabilityPort.findAvailableSlotId(serviceId, date).orElse(null);
        if (slotId == null) {
            return error("SLOT_UNAVAILABLE", "The requested slot is no longer available");
        }

        BigDecimal price = service.getPromotionalPrice() != null
                ? service.getPromotionalPrice()
                : service.getPrice();
        if (price == null || price.signum() < 0) {
            return error("PRICE_UNAVAILABLE", "The service price is unavailable");
        }

        ConfirmationCard card = ConfirmationCard.builder()
                .id(UUID.randomUUID().toString())
                .conversationId(conversationId)
                .ownerId(ownerId)
                .serviceId(serviceId)
                .slotId(slotId)
                .price(price)
                .date(date)
                .quantity(participants)
                .status(ConfirmationCard.STATUS_PENDING)
                .createdAt(LocalDateTime.now())
                .locale(language.code())
                .build();
        cardStorePort.save(card);

        return objectMapper.writeValueAsString(Map.of(
                "status", STATUS_CONFIRMATION_PENDING,
                "cardId", card.getId(),
                "serviceId", serviceId,
                "date", date,
                "participants", participants,
                "price", price,
                "expiresInSeconds", ConfirmationCard.PENDING_TTL.toSeconds(),
                "message", messages.get("ai.booking.confirmation", language)
        ));
    }

    private String multiItemConfirmation(JsonNode itemsNode, UUID conversationId, SupportedLanguage language, UUID ownerId) throws Exception {
        if (itemsNode.size() > MAX_ITEMS) {
            return error("INVALID_ARGUMENTS", "At most " + MAX_ITEMS + " items can be confirmed in a single booking");
        }
        if (catalog == null) {
            return error("CONFIRMATION_UNAVAILABLE", "Multi-item booking confirmation requires catalog availability");
        }

        List<ResolvedNativeItem> resolvedItems = new ArrayList<>();
        Set<String> seenKeys = new HashSet<>();
        for (int i = 0; i < itemsNode.size(); i++) {
            JsonNode itemNode = itemsNode.get(i);
            if (itemNode == null || !itemNode.isObject()) {
                return error("INVALID_ARGUMENTS", "each item in items must be a JSON object");
            }
            ItemResolution resolution = resolveNativeItem(itemNode, language, i);
            if (resolution.errorJson() != null) {
                return resolution.errorJson();
            }
            ResolvedNativeItem resolved = resolution.item();
            String dedupKey = resolved.serviceId() + "|" + resolved.optionId() + "|" + resolved.slotId()
                    + "|" + resolved.participants() + "|" + resolved.canonicalDate();
            if (seenKeys.add(dedupKey)) {
                resolvedItems.add(resolved);
            }
        }

        if (resolvedItems.size() == 1) {
            return persistAndFormatSingleItem(resolvedItems.get(0), conversationId, language, ownerId);
        }

        int totalQuantity = 0;
        int totalHoldItems = 0;
        int totalParticipants = 0;
        BigDecimal grandTotal = BigDecimal.ZERO;
        boolean anyGrouping = false;
        List<ConfirmationCard.Item> cardItems = new ArrayList<>(resolvedItems.size());
        List<Map<String, Object>> payloadItems = new ArrayList<>(resolvedItems.size());

        for (ResolvedNativeItem resolved : resolvedItems) {
            totalQuantity += resolved.quantity();
            if (totalQuantity > MAX_PARTICIPANTS) {
                return error("INVALID_ARGUMENTS", "Total booking quantity across all items must not exceed " + MAX_PARTICIPANTS);
            }
            int holdDtoCount = "PER_PACKAGE".equals(resolved.pricingUnit())
                    ? ParticipantGrouping.counts(resolved.participantsPerPackage()).size()
                    : 1;
            totalHoldItems += holdDtoCount;
            if (totalHoldItems > MAX_HOLD_ITEMS) {
                return error("INVALID_ARGUMENTS", "Booking contains too many package groups for a single hold (max " + MAX_HOLD_ITEMS + ")");
            }
            totalParticipants += resolved.participants();
            if (resolved.partyTotal() != null) {
                grandTotal = grandTotal.add(resolved.partyTotal());
            }
            anyGrouping |= !resolved.participantsPerPackage().isEmpty();

            cardItems.add(ConfirmationCard.Item.builder()
                    .serviceId(resolved.serviceId())
                    .serviceName(resolved.serviceName())
                    .primaryImageUrl(resolved.primaryImageUrl())
                    .averageRating(resolved.averageRating())
                    .durationMinutes(resolved.durationMinutes())
                    .optionId(resolved.optionId())
                    .optionName(resolved.optionName())
                    .slotId(resolved.slotId())
                    .participantsCount(resolved.participants())
                    .price(resolved.unitPrice())
                    .partyTotal(resolved.partyTotal())
                    .date(resolved.canonicalDate())
                    .quantity(resolved.quantity())
                    .participantsPerPackage(resolved.participantsPerPackage())
                    .build());

            Map<String, Object> itemPayload = new LinkedHashMap<>();
            itemPayload.put("serviceId", resolved.serviceId());
            if (resolved.serviceName() != null) itemPayload.put("serviceName", resolved.serviceName());
            if (resolved.primaryImageUrl() != null) itemPayload.put("primaryImageUrl", resolved.primaryImageUrl());
            if (resolved.averageRating() != null) itemPayload.put("averageRating", resolved.averageRating());
            if (resolved.durationMinutes() != null) itemPayload.put("durationMinutes", resolved.durationMinutes());
            itemPayload.put("optionId", resolved.optionId());
            if (resolved.optionName() != null) itemPayload.put("optionName", resolved.optionName());
            itemPayload.put("slotId", resolved.slotId());
            itemPayload.put("date", resolved.canonicalDate());
            itemPayload.put("participants", resolved.participants());
            itemPayload.put("quantity", resolved.quantity());
            itemPayload.put("participantsPerPackage", resolved.participantsPerPackage());
            itemPayload.put("groupingRequiresConfirmation", !resolved.participantsPerPackage().isEmpty());
            itemPayload.put("unitPrice", resolved.unitPrice());
            itemPayload.put("price", resolved.unitPrice());
            itemPayload.put("partyTotal", resolved.partyTotal());
            itemPayload.put("weatherForecastTier", resolved.forecastTier());
            itemPayload.put("weatherAssessment", resolved.weatherAssessment());
            payloadItems.add(itemPayload);
        }

        ConfirmationCard card = ConfirmationCard.builder()
                .id(UUID.randomUUID().toString())
                .conversationId(conversationId)
                .ownerId(ownerId)
                .price(grandTotal)
                .quantity(cardItems.size())
                .items(cardItems)
                .status(ConfirmationCard.STATUS_PENDING)
                .createdAt(LocalDateTime.now())
                .locale(language.code())
                .build();
        cardStorePort.save(card);

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("status", STATUS_CONFIRMATION_PENDING);
        payload.put("cardId", card.getId());
        payload.put("itemCount", cardItems.size());
        payload.put("partyTotal", grandTotal);
        payload.put("totalParticipants", totalParticipants);
        payload.put("groupingRequiresConfirmation", anyGrouping);
        payload.put("items", payloadItems);
        payload.put("expiresInSeconds", ConfirmationCard.PENDING_TTL.toSeconds());
        payload.put("message", messages.get("ai.booking.confirmation", language));
        return objectMapper.writeValueAsString(payload);
    }

    private String persistAndFormatSingleItem(ResolvedNativeItem resolved, UUID conversationId,
                                              SupportedLanguage language, UUID ownerId) throws Exception {
        ConfirmationCard card = ConfirmationCard.builder()
                .id(UUID.randomUUID().toString())
                .conversationId(conversationId)
                .ownerId(ownerId)
                .serviceId(resolved.serviceId())
                .serviceName(resolved.serviceName())
                .primaryImageUrl(resolved.primaryImageUrl())
                .averageRating(resolved.averageRating())
                .durationMinutes(resolved.durationMinutes())
                .optionId(resolved.optionId())
                .optionName(resolved.optionName())
                .slotId(resolved.slotId())
                .participantsCount(resolved.participants())
                .price(resolved.unitPrice())
                .quantity(resolved.quantity())
                .participantsPerPackage(resolved.participantsPerPackage())
                .date(resolved.canonicalDate())
                .status(ConfirmationCard.STATUS_PENDING)
                .createdAt(LocalDateTime.now())
                .locale(language.code())
                .build();
        cardStorePort.save(card);

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("status", STATUS_CONFIRMATION_PENDING);
        payload.put("cardId", card.getId());
        payload.put("serviceId", resolved.serviceId());
        if (resolved.serviceName() != null) payload.put("serviceName", resolved.serviceName());
        if (resolved.primaryImageUrl() != null) payload.put("primaryImageUrl", resolved.primaryImageUrl());
        if (resolved.averageRating() != null) payload.put("averageRating", resolved.averageRating());
        if (resolved.durationMinutes() != null) payload.put("durationMinutes", resolved.durationMinutes());
        payload.put("optionId", resolved.optionId());
        if (resolved.optionName() != null) payload.put("optionName", resolved.optionName());
        payload.put("slotId", resolved.slotId());
        payload.put("date", resolved.canonicalDate());
        payload.put("participants", resolved.participants());
        payload.put("quantity", resolved.quantity());
        payload.put("participantsPerPackage", resolved.participantsPerPackage());
        payload.put("groupingRequiresConfirmation", !resolved.participantsPerPackage().isEmpty());
        payload.put("unitPrice", resolved.unitPrice());
        payload.put("price", resolved.unitPrice());
        payload.put("partyTotal", resolved.partyTotal());
        payload.put("expiresInSeconds", ConfirmationCard.PENDING_TTL.toSeconds());
        payload.put("message", messages.get("ai.booking.confirmation", language));
        payload.put("weatherForecastTier", resolved.forecastTier());
        payload.put("weatherAssessment", resolved.weatherAssessment());
        return objectMapper.writeValueAsString(payload);
    }

    private ItemResolution resolveNativeItem(JsonNode args, SupportedLanguage language, Integer failedItemIndex) throws Exception {
        UUID serviceId = parseServiceId(args);
        String requestedDate = requiredText(args, "date", 100);
        int participants = requiredParticipants(args);
        if (!args.hasNonNull("option_id") || !args.hasNonNull("slot_id")) {
            return new ItemResolution(null, error("OPTION_AND_SLOT_REQUIRED",
                    "Choose an active option and a current slot before requesting confirmation"));
        }
        if (participants > 50) throw new IllegalArgumentException("participants must be between 1 and 50");
        UUID optionId = UUID.fromString(requiredText(args, "option_id", 36));
        UUID slotId = UUID.fromString(requiredText(args, "slot_id", 36));
        if (requestedDate.length() < 10) throw new IllegalArgumentException("date must contain an ISO travel date");
        LocalDate from = LocalDate.parse(requestedDate.substring(0, 10));
        LocalDate today = LocalDate.now(TravelContext.ZONE);
        if (from.isBefore(today)) throw new IllegalArgumentException("date cannot be in the past");
        if (from.isAfter(today.plusDays(TravelContext.BOOKING_HORIZON_DAYS))) {
            return new ItemResolution(null, error("DATE_OUT_OF_BOOKING_HORIZON",
                    "Booking dates must be within 90 days from today (DANASEA opens booking slots up to 90 days ahead)"));
        }
        var service = catalog.find(serviceId, new AiCatalogReadApi.Query(null, null, from, from, participants,
                null, null, null, 1, language));
        var option = service.options().stream().filter(item -> item.id().equals(optionId)).findFirst().orElse(null);
        if (option == null) {
            return new ItemResolution(null, error("OPTION_UNAVAILABLE", "The selected option is not active for this service"));
        }
        var slot = option.slots().stream().filter(item -> item.id().equals(slotId)).findFirst().orElse(null);
        if (slot == null) {
            return new ItemResolution(null, error("SLOT_UNAVAILABLE", "The selected slot is not currently bookable for the party"));
        }
        LocalDate slotDate = slot.date() != null ? slot.date() : from;
        if (slotDate.isBefore(today)) {
            throw new IllegalArgumentException("date cannot be in the past");
        }
        if (slotDate.isAfter(today.plusDays(TravelContext.BOOKING_HORIZON_DAYS))) {
            return new ItemResolution(null, error("DATE_OUT_OF_BOOKING_HORIZON",
                    "Booking dates must be within 90 days from today (DANASEA opens booking slots up to 90 days ahead)"));
        }
        String canonicalDate = LocalDateTime.of(slotDate, slot.start()).toString();
        long daysAhead = ChronoUnit.DAYS.between(today, slotDate);
        String forecastTier = TravelContext.resolveWeatherForecastTier(slotDate);
        Map<String, Object> weatherAssessment = buildWeatherAssessment(service, slot, daysAhead, forecastTier);
        if (isWeatherUnsafe(weatherAssessment)) {
            Map<String, Object> unsafePayload = new LinkedHashMap<>();
            unsafePayload.put("error", "SLOT_WEATHER_UNSAFE");
            unsafePayload.put("message", messages.get("ai.booking.weather_unsafe", language));
            if (failedItemIndex != null) {
                unsafePayload.put("failedItemIndex", failedItemIndex);
            }
            unsafePayload.put("serviceId", serviceId);
            if (failedItemIndex != null && service.name() != null) {
                unsafePayload.put("serviceName", service.name());
            }
            unsafePayload.put("slotId", slotId);
            unsafePayload.put("date", canonicalDate);
            unsafePayload.put("weatherForecastTier", forecastTier);
            unsafePayload.put("weatherAssessment", weatherAssessment);
            unsafePayload.put("alternativeSlots", findSafeAlternativeSlots(service, option, slotId, today));
            return new ItemResolution(null, objectMapper.writeValueAsString(unsafePayload));
        }

        List<Integer> grouping = "PER_PACKAGE".equals(option.pricingUnit())
                ? ParticipantGrouping.propose(participants, option.maxPaxPerPackage(), option.quantity()) : List.of();
        return new ItemResolution(new ResolvedNativeItem(
                serviceId,
                service.name(),
                service.primaryImageUrl(),
                service.averageRating(),
                service.durationMinutes(),
                optionId,
                option.name(),
                slotId,
                canonicalDate,
                participants,
                option.quantity(),
                grouping,
                option.unitPrice(),
                option.partyTotal(),
                forecastTier,
                weatherAssessment,
                option.pricingUnit()
        ), null);
    }

    private static boolean isWeatherUnsafe(Map<String, Object> weatherAssessment) {
        if (weatherAssessment == null) {
            return false;
        }
        Object status = weatherAssessment.get("status");
        Object alertLevel = weatherAssessment.get("alertLevel");
        return "UNSAFE".equalsIgnoreCase(status == null ? null : status.toString())
                || "RED".equalsIgnoreCase(alertLevel == null ? null : alertLevel.toString());
    }

    private List<Map<String, Object>> findSafeAlternativeSlots(
            PublishedService service, AiCatalogReadApi.Option option, UUID excludedSlotId, LocalDate today) {
        if (travelWeatherPort == null || option == null || option.slots() == null) {
            return List.of();
        }
        LocalDate horizonEnd = today.plusDays(TravelContext.BOOKING_HORIZON_DAYS);
        List<Map<String, Object>> alternatives = new ArrayList<>();
        int checked = 0;
        for (Slot candidate : option.slots()) {
            if (candidate == null || candidate.id() == null || candidate.id().equals(excludedSlotId)) continue;
            if (candidate.date() == null || candidate.date().isBefore(today) || candidate.date().isAfter(horizonEnd)) continue;
            if (checked++ >= 6 || alternatives.size() >= 3) break;
            try {
                TravelWeatherPort.Assessment alt = travelWeatherPort.assess(service, candidate);
                if (alt != null && alt.acceptable()) {
                    Map<String, Object> entry = new LinkedHashMap<>();
                    entry.put("slotId", candidate.id());
                    entry.put("slotCode", DisplayCodeFormatter.format(candidate.id(), DisplayCodeFormatter.PREFIX_SLOT));
                    entry.put("date", candidate.date().toString());
                    if (candidate.start() != null) entry.put("start", candidate.start().toString());
                    if (candidate.end() != null) entry.put("end", candidate.end().toString());
                    entry.put("availableQuantity", candidate.availableQuantity());
                    if (alt.assessmentColour() != null) entry.put("alertLevel", alt.assessmentColour());
                    alternatives.add(entry);
                }
            } catch (RuntimeException exception) {
                log.warn("Failed to evaluate alternative slot {} for service {}: {}",
                        candidate.id(), service.id(), exception.getMessage());
            }
        }
        return List.copyOf(alternatives);
    }

    private Map<String, Object> buildWeatherAssessment(
            PublishedService service, Slot slot, long daysAhead, String forecastTier) {
        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("daysAhead", daysAhead);
        summary.put("forecastTier", forecastTier);
        boolean beyondHorizon = daysAhead > TravelContext.WEATHER_FORECAST_HORIZON_DAYS;
        boolean provisionalWindow = daysAhead >= TravelContext.PROVISIONAL_WEATHER_START_DAYS
                && !beyondHorizon;
        if (travelWeatherPort != null) {
            try {
                TravelWeatherPort.Assessment assessment = travelWeatherPort.assess(service, slot);
                if (assessment != null) {
                    if (assessment.status() != null) summary.put("status", assessment.status());
                    String alertLevel = assessment.assessmentColour();
                    if (alertLevel != null) summary.put("alertLevel", alertLevel);
                    summary.put("acceptable", assessment.acceptable());
                    summary.put("provisional", assessment.provisional());
                    if (assessment.message() != null) summary.put("warningMessage", assessment.message());
                    if (assessment.dataCoverage() != null) summary.put("dataCoverage", assessment.dataCoverage());
                    return summary;
                }
            } catch (RuntimeException exception) {
                log.warn("Weather assessment failed for booking confirmation service={} slot={}: {}",
                        service.id(), slot.id(), exception.getMessage());
            }
            summary.put("status", beyondHorizon ? "WAITING_FOR_FORECAST" : "UNKNOWN");
            summary.put("provisional", provisionalWindow);
            return summary;
        }
        String status = beyondHorizon
                ? "WAITING_FOR_FORECAST"
                : (provisionalWindow ? "PROVISIONAL" : "UNVERIFIED");
        summary.put("status", status);
        summary.put("provisional", provisionalWindow);
        return summary;
    }

    private UUID parseServiceId(JsonNode arguments) {
        String value = requiredText(arguments, "service_id", 36);
        try {
            return UUID.fromString(value);
        } catch (RuntimeException exception) {
            throw new IllegalArgumentException("service_id must be a valid UUID");
        }
    }

    private String requiredText(JsonNode arguments, String field, int maxLength) {
        JsonNode value = arguments.get(field);
        if (value == null || !value.isTextual() || value.asText().isBlank()) {
            throw new IllegalArgumentException(field + " is required");
        }
        String normalized = value.asText().trim();
        if (normalized.length() > maxLength) {
            throw new IllegalArgumentException(field + " is too long");
        }
        return normalized;
    }

    private int requiredParticipants(JsonNode arguments) {
        JsonNode value = arguments.get("participants");
        if (value == null || !value.isIntegralNumber() || !value.canConvertToInt()) {
            throw new IllegalArgumentException("participants must be an integer");
        }
        int participants = value.asInt();
        if (participants < 1 || participants > MAX_PARTICIPANTS) {
            throw new IllegalArgumentException("participants must be between 1 and 100");
        }
        return participants;
    }

    private String error(String code, String message) {
        try {
            return objectMapper.writeValueAsString(Map.of("error", code, "message", message));
        } catch (Exception exception) {
            return "{\"error\":\"" + code + "\"}";
        }
    }
}
