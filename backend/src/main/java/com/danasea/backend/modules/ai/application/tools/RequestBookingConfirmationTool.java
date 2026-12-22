package com.danasea.backend.modules.ai.application.tools;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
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

            UUID serviceId = parseServiceId(arguments);
            String date = requiredText(arguments, "date", 100);
            int participants = requiredParticipants(arguments);
            if (catalog != null) return nativeConfirmation(arguments, conversationId, language, serviceId, participants, date, ownerId);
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
        } catch (ServiceNotFoundException exception) {
            return error("SERVICE_NOT_FOUND", "Service not found or not published");
        } catch (IllegalArgumentException exception) {
            return error("INVALID_ARGUMENTS", exception.getMessage());
        } catch (Exception exception) {
            return error("CONFIRMATION_UNAVAILABLE", "Booking confirmation is temporarily unavailable");
        }
    }

    private String nativeConfirmation(JsonNode args, UUID conversationId, SupportedLanguage language,
                                      UUID serviceId, int participants, String requestedDate, UUID ownerId) throws Exception {
        if (!args.hasNonNull("option_id") || !args.hasNonNull("slot_id")) {
            return error("OPTION_AND_SLOT_REQUIRED", "Choose an active option and a current slot before requesting confirmation");
        }
        if (participants > 50) throw new IllegalArgumentException("participants must be between 1 and 50");
        UUID optionId = UUID.fromString(requiredText(args, "option_id", 36));
        UUID slotId = UUID.fromString(requiredText(args, "slot_id", 36));
        if (requestedDate.length() < 10) throw new IllegalArgumentException("date must contain an ISO travel date");
        LocalDate from = LocalDate.parse(requestedDate.substring(0, 10));
        LocalDate today = LocalDate.now(TravelContext.ZONE);
        if (from.isBefore(today)) throw new IllegalArgumentException("date cannot be in the past");
        if (from.isAfter(today.plusDays(TravelContext.BOOKING_HORIZON_DAYS))) {
            return error("DATE_OUT_OF_BOOKING_HORIZON",
                    "Booking dates must be within 90 days from today (DANASEA opens booking slots up to 90 days ahead)");
        }
        var service = catalog.find(serviceId, new AiCatalogReadApi.Query(null, null, from, from, participants,
                null, null, null, 1, language));
        var option = service.options().stream().filter(item -> item.id().equals(optionId)).findFirst().orElse(null);
        if (option == null) return error("OPTION_UNAVAILABLE", "The selected option is not active for this service");
        var slot = option.slots().stream().filter(item -> item.id().equals(slotId)).findFirst().orElse(null);
        if (slot == null) return error("SLOT_UNAVAILABLE", "The selected slot is not currently bookable for the party");
        LocalDate slotDate = slot.date() != null ? slot.date() : from;
        if (slotDate.isBefore(today)) {
            throw new IllegalArgumentException("date cannot be in the past");
        }
        if (slotDate.isAfter(today.plusDays(TravelContext.BOOKING_HORIZON_DAYS))) {
            return error("DATE_OUT_OF_BOOKING_HORIZON",
                    "Booking dates must be within 90 days from today (DANASEA opens booking slots up to 90 days ahead)");
        }
        String canonicalDate = LocalDateTime.of(slotDate, slot.start()).toString();
        long daysAhead = ChronoUnit.DAYS.between(today, slotDate);
        String forecastTier = TravelContext.resolveWeatherForecastTier(slotDate);
        Map<String, Object> weatherAssessment = buildWeatherAssessment(service, slot, daysAhead, forecastTier);
        if (isWeatherUnsafe(weatherAssessment)) {
            Map<String, Object> unsafePayload = new LinkedHashMap<>();
            unsafePayload.put("error", "SLOT_WEATHER_UNSAFE");
            unsafePayload.put("message", messages.get("ai.booking.weather_unsafe", language));
            unsafePayload.put("serviceId", serviceId);
            unsafePayload.put("slotId", slotId);
            unsafePayload.put("date", canonicalDate);
            unsafePayload.put("weatherForecastTier", forecastTier);
            unsafePayload.put("weatherAssessment", weatherAssessment);
            unsafePayload.put("alternativeSlots", findSafeAlternativeSlots(service, option, slotId, today));
            return objectMapper.writeValueAsString(unsafePayload);
        }

        List<Integer> grouping = "PER_PACKAGE".equals(option.pricingUnit())
                ? ParticipantGrouping.propose(participants, option.maxPaxPerPackage(), option.quantity()) : List.of();
        ConfirmationCard card = ConfirmationCard.builder().id(UUID.randomUUID().toString()).conversationId(conversationId).ownerId(ownerId)
                .serviceId(serviceId).optionId(optionId).slotId(slotId).participantsCount(participants)
                .price(option.unitPrice()).quantity(option.quantity()).participantsPerPackage(grouping).date(canonicalDate)
                .status(ConfirmationCard.STATUS_PENDING).createdAt(LocalDateTime.now()).locale(language.code()).build();
        cardStorePort.save(card);

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("status", STATUS_CONFIRMATION_PENDING);
        payload.put("cardId", card.getId());
        payload.put("serviceId", serviceId);
        payload.put("optionId", optionId);
        payload.put("slotId", slotId);
        payload.put("date", canonicalDate);
        payload.put("participants", participants);
        payload.put("quantity", option.quantity());
        payload.put("participantsPerPackage", grouping);
        payload.put("groupingRequiresConfirmation", !grouping.isEmpty());
        payload.put("unitPrice", option.unitPrice());
        payload.put("price", option.unitPrice());
        payload.put("partyTotal", option.partyTotal());
        payload.put("expiresInSeconds", ConfirmationCard.PENDING_TTL.toSeconds());
        payload.put("message", messages.get("ai.booking.confirmation", language));
        payload.put("weatherForecastTier", forecastTier);
        payload.put("weatherAssessment", weatherAssessment);
        return objectMapper.writeValueAsString(payload);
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
