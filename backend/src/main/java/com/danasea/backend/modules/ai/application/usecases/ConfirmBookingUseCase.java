package com.danasea.backend.modules.ai.application.usecases;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;

import com.danasea.backend.modules.ai.application.ports.ConfirmationCardStorePort;
import com.danasea.backend.modules.ai.application.ports.ConfirmationOutcomePort;
import com.danasea.backend.modules.ai.application.ports.TravelWeatherPort;
import com.danasea.backend.modules.ai.domain.exceptions.AiStateConflictException;
import com.danasea.backend.modules.ai.domain.models.ConfirmationCard;
import com.danasea.backend.modules.ai.domain.models.ParticipantGrouping;
import com.danasea.backend.modules.booking.application.dtos.BookingHoldItemDto;
import com.danasea.backend.modules.booking.application.dtos.BookingHoldResult;
import com.danasea.backend.modules.booking.application.dtos.CancelBookingHoldCommand;
import com.danasea.backend.modules.booking.application.dtos.CreateBookingHoldCommand;
import com.danasea.backend.modules.booking.application.usecases.CancelBookingHoldUseCase;
import com.danasea.backend.modules.booking.application.usecases.CreateBookingHoldUseCase;
import com.danasea.backend.modules.service.application.api.AiCatalogReadApi;
import com.danasea.backend.modules.service.application.dtos.ServiceDetailResult;
import com.danasea.backend.modules.service.application.usecases.GetPublicServiceDetailUseCase;
import com.danasea.backend.modules.service.domain.ports.ServiceAvailabilityPort;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;

import lombok.extern.slf4j.Slf4j;

@Slf4j
@Service("aiConfirmBookingUseCase")
public class ConfirmBookingUseCase {

    private final ConfirmationCardStorePort cardStorePort;
    private final GetPublicServiceDetailUseCase getServiceDetailUseCase;
    private final StringRedisTemplate redisTemplate;
    private final CreateBookingHoldUseCase createBookingHoldUseCase;
    private final CancelBookingHoldUseCase cancelBookingHoldUseCase;
    private final ServiceAvailabilityPort serviceAvailabilityPort;
    private final AiCatalogReadApi catalog;
    private ConfirmationOutcomePort durableOutcomes;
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

    @Autowired(required = false)
    public void setDurableOutcomes(ConfirmationOutcomePort durableOutcomes) { this.durableOutcomes = durableOutcomes; }

    private static final String RETRY_KEY_PREFIX = "ai:booking:retries:";
    private static final Duration HOLD_TTL = ConfirmationCard.PENDING_TTL;
    private static final Duration PROCESSING_LOCK_TTL = Duration.ofSeconds(30);
    private static final int MAX_RETRIES = 2;
    private static final String REASON_PRICE_CHANGED = "PRICE_CHANGED";
    private static final String REASON_SLOT_UNAVAILABLE = "SLOT_UNAVAILABLE";

    @Autowired
    public ConfirmBookingUseCase(ConfirmationCardStorePort cardStorePort,
                                 GetPublicServiceDetailUseCase getServiceDetailUseCase,
                                 @Autowired(required = false) StringRedisTemplate redisTemplate,
                                 CreateBookingHoldUseCase createBookingHoldUseCase,
                                 CancelBookingHoldUseCase cancelBookingHoldUseCase,
                                 ServiceAvailabilityPort serviceAvailabilityPort,
                                 AiCatalogReadApi catalog) {
        this.cardStorePort = cardStorePort;
        this.getServiceDetailUseCase = getServiceDetailUseCase;
        this.redisTemplate = redisTemplate;
        this.createBookingHoldUseCase = createBookingHoldUseCase;
        this.cancelBookingHoldUseCase = cancelBookingHoldUseCase;
        this.serviceAvailabilityPort = serviceAvailabilityPort;
        this.catalog = catalog;
    }

    public ConfirmBookingUseCase(ConfirmationCardStorePort store, GetPublicServiceDetailUseCase details,
                                 StringRedisTemplate redis, CreateBookingHoldUseCase holds,
                                 CancelBookingHoldUseCase cancel, ServiceAvailabilityPort slots) {
        this(store, details, redis, holds, cancel, slots, null);
    }

    public ConfirmBookingUseCase(ConfirmationCardStorePort cardStorePort,
                                 GetPublicServiceDetailUseCase getServiceDetailUseCase,
                                 StringRedisTemplate redisTemplate) {
        this(cardStorePort, getServiceDetailUseCase, redisTemplate, null, null, null);
    }

    public ConfirmBookingUseCase(ConfirmationCardStorePort cardStorePort,
                                 GetPublicServiceDetailUseCase getServiceDetailUseCase) {
        this(cardStorePort, getServiceDetailUseCase, null, null, null, null);
    }

    public Map<String, Object> execute(String cardId, UUID userId, String sessionId) {
        return execute(cardId, userId, sessionId, null);
    }

    public Map<String, Object> execute(
            String cardId,
            UUID userId,
            String sessionId,
            UUID expectedConversationId) {
        if (durableOutcomes != null && createBookingHoldUseCase != null && catalog != null) {
            var completed = durableOutcomes.completed(cardId, userId, expectedConversationId);
            if (completed.isPresent()) return completed.get();
            ConfirmationCard card = cardStorePort.findById(cardId)
                    .orElseThrow(() -> new IllegalArgumentException("Confirmation card not found or expired"));
            return durableOutcomes.execute(card, userId, expectedConversationId,
                    () -> executeWithProcessingLock(cardId, userId, sessionId, expectedConversationId));
        }
        return executeWithProcessingLock(cardId, userId, sessionId, expectedConversationId);
    }

    private Map<String, Object> executeWithProcessingLock(String cardId, UUID userId, String sessionId,
            UUID expectedConversationId) {
        String processingLockToken = null;
        if (createBookingHoldUseCase != null) {
            processingLockToken = cardStorePort.tryAcquireProcessingLock(cardId, PROCESSING_LOCK_TTL)
                    .orElseThrow(() -> new AiStateConflictException("Confirmation card is already being processed"));
        }
        try {
            return executeLocked(cardId, userId, sessionId, expectedConversationId);
        } finally {
            if (processingLockToken != null) {
                cardStorePort.releaseProcessingLock(cardId, processingLockToken);
            }
        }
    }

    private record ValidatedMultiItem(
            ConfirmationCard.Item oldItem,
            AiCatalogReadApi.PublishedService snapshot,
            AiCatalogReadApi.Option currentOption,
            AiCatalogReadApi.Slot matchedSlot,
            BigDecimal currentPrice,
            boolean priceChanged,
            boolean slotAvailable,
            boolean hasSlots,
            List<Integer> normalizedGrouping
    ) {}

    private Map<String, Object> executeLocked(
            String cardId,
            UUID userId,
            String sessionId,
            UUID expectedConversationId) {
        ConfirmationCard card = cardStorePort.findById(cardId)
                .orElseThrow(() -> new IllegalArgumentException("Confirmation card not found or expired"));

        if (expectedConversationId != null && !expectedConversationId.equals(card.getConversationId())) {
            throw new AccessDeniedException("Confirmation card does not belong to this conversation");
        }

        if (card.getOwnerId() != null && !card.getOwnerId().equals(userId)) {
            throw new AccessDeniedException("Confirmation card does not belong to this user");
        }

        if (ConfirmationCard.STATUS_CONFIRMED.equals(card.getStatus()) && card.getConfirmationOutcome() != null) {
            if (card.getConfirmedBy() != null && !card.getConfirmedBy().equals(userId)) {
                throw new AccessDeniedException("Confirmation outcome does not belong to this user");
            }
            return new HashMap<>(card.getConfirmationOutcome());
        }

        if (!ConfirmationCard.STATUS_PENDING.equals(card.getStatus())) {
            throw new AiStateConflictException("Card is not in PENDING state");
        }
        SupportedLanguage language = SupportedLanguage.fromTag(card.getLocale()).orElse(null);

        if (card.isMultiItem()) {
            return executeMultiItemLocked(card, cardId, userId, language);
        }

        if (catalog != null && (card.getOptionId() == null || card.getParticipantsCount() == null || card.getParticipantsCount() < 1 || card.getParticipantsCount() > 50 || card.getQuantity() == null || card.getQuantity() < 1 || card.getDate() == null || card.getDate().length() < 10)) {
            card.markCancelled(); cardStorePort.save(card);
            return Map.of("status", "refresh_required", "message", "Select an active option and request a new confirmation card.");
        }
        AiCatalogReadApi.PublishedService snapshot = null;
        AiCatalogReadApi.Option currentOption = null;
        ServiceDetailResult serviceDetail = null;
        List<String> availableDates;
        BigDecimal currentPrice;
        if (catalog != null) {
            LocalDate from = LocalDate.parse(card.getDate().substring(0, 10));
            snapshot = catalog.find(card.getServiceId(), new AiCatalogReadApi.Query(null, null, from, from.plusDays(7),
                    card.getParticipantsCount(), null, null, null, 1, language == null ? SupportedLanguage.VI : language));
            currentOption = snapshot.options().stream().filter(option -> option.id().equals(card.getOptionId())).findFirst().orElse(null);
            currentPrice = currentOption == null ? null : currentOption.unitPrice();
            availableDates = currentOption == null ? List.of() : currentOption.slots().stream()
                    .map(slot -> LocalDateTime.of(slot.date(), slot.start()).toString()).toList();
        } else {
            serviceDetail = getServiceDetailUseCase.execute(card.getServiceId(), userId, sessionId);
            currentPrice = serviceDetail.getPromotionalPrice() != null ? serviceDetail.getPromotionalPrice() : serviceDetail.getPrice();
            availableDates = serviceDetail.getAvailableSlots() == null ? List.of() : serviceDetail.getAvailableSlots();
        }
        if (currentPrice == null) {
            currentPrice = BigDecimal.ZERO;
        }

        BigDecimal cardPrice = card.getPrice() != null ? card.getPrice() : BigDecimal.ZERO;
        if (currentOption != null && "PER_PACKAGE".equals(currentOption.pricingUnit())) {
            List<Integer> grouping = card.getParticipantsPerPackage();
            if (grouping == null && card.getQuantity() == 1) grouping = List.of(card.getParticipantsCount());
            if (!ParticipantGrouping.valid(grouping, card.getParticipantsCount(), currentOption.maxPaxPerPackage(), card.getQuantity())) {
                card.markCancelled(); cardStorePort.save(card);
                return Map.of("status", "refresh_required", "message",
                        "Request a new confirmation card showing the participants in each private package.");
            }
            card.setParticipantsPerPackage(grouping);
        }
        boolean priceChanged = currentPrice.compareTo(cardPrice) != 0
                || currentOption != null && currentOption.quantity() != card.getQuantity();
        
        // Slot validation (if date/slot is in availableSlots)
        boolean hasSlots = !availableDates.isEmpty();
        boolean slotAvailable = hasSlots && card.getDate() != null && availableDates.contains(card.getDate());
        if (currentOption != null) slotAvailable = slotAvailable && currentOption.slots().stream().anyMatch(slot -> slot.id().equals(card.getSlotId()));

        // Check if slots are completely exhausted
        if (!hasSlots) {
            return buildOutOfStockResponse(card, cardId, language);
        }

        if (priceChanged || !slotAvailable) {
            // Check retry limit from Redis / card (enforce max 2 retries; fail on 3rd attempt)
            int currentRetries = getRetryCount(card);

            if (currentRetries >= MAX_RETRIES) {
                return buildTooManyChangesResponse(card, language);
            }

            int nextRetry = currentRetries + 1;
            recordRetryCount(card, nextRetry);

            // Build a new card and return alternative
            card.markCancelled();
            cardStorePort.save(card); // Update old card status

            String alternativeDate = !slotAvailable && hasSlots ? availableDates.get(0) : card.getDate();
            UUID alternativeSlotId = card.getSlotId();
            if (!slotAvailable && currentOption != null) {
                alternativeSlotId = currentOption.slots().get(0).id();
            } else if (!slotAvailable && serviceAvailabilityPort != null) {
                alternativeSlotId = serviceAvailabilityPort
                        .findAvailableSlotId(card.getServiceId(), alternativeDate)
                        .orElse(null);
            }
            String reason = priceChanged ? REASON_PRICE_CHANGED : REASON_SLOT_UNAVAILABLE;

            ConfirmationCard newCard = ConfirmationCard.builder()
                    .id(UUID.randomUUID().toString())
                    .conversationId(card.getConversationId())
                    .ownerId(card.getOwnerId())
                    .serviceId(card.getServiceId())
                    .serviceName(snapshot != null ? snapshot.name() : card.getServiceName())
                    .slotId(alternativeSlotId)
                    .optionId(card.getOptionId())
                    .optionName(currentOption != null ? currentOption.name() : card.getOptionName())
                    .participantsCount(card.getParticipantsCount())
                    .price(currentPrice)
                    .date(alternativeDate)
                    .quantity(currentOption == null ? card.getQuantity() : currentOption.quantity())
                    .participantsPerPackage(currentOption != null && "PER_PACKAGE".equals(currentOption.pricingUnit())
                            ? ParticipantGrouping.propose(card.getParticipantsCount(), currentOption.maxPaxPerPackage(), currentOption.quantity()) : List.of())
                    .status(ConfirmationCard.STATUS_PENDING)
                    .createdAt(LocalDateTime.now())
                    .retryCount(nextRetry)
                    .reason(reason)
                    .locale(card.getLocale())
                    .build();

            cardStorePort.save(newCard);

            BigDecimal previousTotalAmount = cardPrice.multiply(BigDecimal.valueOf(card.getQuantity()));
            BigDecimal newTotalAmount = currentPrice.multiply(BigDecimal.valueOf(newCard.getQuantity()));
            Map<String, Object> response = new HashMap<>();
            response.put("status", "alternative_needed");
            response.put("message", localizedOrLegacy(
                    "ai.booking.changed",
                    "The price or slot has changed. Please confirm the new details.", language));
            response.put("oldCardId", cardId);
            response.put("newCard", newCard);
            response.put("reason", reason);
            response.put("previousPrice", cardPrice);
            response.put("previousTotalAmount", previousTotalAmount);
            response.put("newPrice", currentPrice);
            response.put("newTotalAmount", newTotalAmount);
            response.put("previousDate", card.getDate());
            response.put("priceChanged", priceChanged);
            response.put("slotChanged", !slotAvailable);
            return response;
        }

        if (catalog != null && snapshot != null && currentOption != null && travelWeatherPort != null) {
            var matchedSlot = currentOption.slots().stream()
                    .filter(slot -> slot.id().equals(card.getSlotId()))
                    .findFirst()
                    .orElse(null);
            if (matchedSlot != null) {
                Map<String, Object> weatherBlock = assessSlotWeather(snapshot, matchedSlot, card, cardId, language);
                if (weatherBlock != null) {
                    return weatherBlock;
                }
            }
        }

        BookingHoldResult hold = null;
        if (createBookingHoldUseCase != null) {
            if (userId == null) {
                throw new AccessDeniedException("User is not authenticated");
            }
            if (card.getSlotId() == null) {
                throw new IllegalStateException("Confirmation card does not reference an available service slot");
            }
            List<BookingHoldItemDto> items = currentOption != null && "PER_PACKAGE".equals(currentOption.pricingUnit())
                    ? ParticipantGrouping.counts(card.getParticipantsPerPackage()).entrySet().stream().map(group ->
                            new BookingHoldItemDto(card.getSlotId(), group.getValue(), card.getOptionId(), group.getKey())).toList()
                    : List.of(new BookingHoldItemDto(card.getSlotId(), card.getQuantity(), card.getOptionId(), card.getParticipantsCount()));
            hold = createBookingHoldUseCase.execute(new CreateBookingHoldCommand(userId, items));
            if (catalog != null && hold.totalAmount().compareTo(card.getPrice().multiply(BigDecimal.valueOf(card.getQuantity()))) != 0) {
                cancelBookingHoldUseCase.execute(new CancelBookingHoldCommand(hold.bookingId(), userId));
                card.markCancelled(); cardStorePort.save(card);
                return Map.of("status", "refresh_required", "message", "The quote changed while inventory was checked. Request a new confirmation card.");
            }
        }

        return finalizeSuccessConfirmation(card, cardId, userId, hold, language);
    }

    private Map<String, Object> executeMultiItemLocked(
            ConfirmationCard card,
            String cardId,
            UUID userId,
            SupportedLanguage language) {
        if (catalog == null) {
            card.markCancelled();
            cardStorePort.save(card);
            return Map.of("status", "refresh_required", "message", "Select an active option and request a new confirmation card.");
        }
        for (ConfirmationCard.Item item : card.getItems()) {
            if (item == null || item.getServiceId() == null || item.getOptionId() == null
                    || item.getSlotId() == null || item.getParticipantsCount() == null
                    || item.getParticipantsCount() < 1 || item.getParticipantsCount() > 50
                    || item.getQuantity() == null || item.getQuantity() < 1
                    || item.getDate() == null || item.getDate().length() < 10) {
                card.markCancelled();
                cardStorePort.save(card);
                return Map.of("status", "refresh_required", "message", "Select an active option and request a new confirmation card.");
            }
        }

        SupportedLanguage lookupLang = language == null ? SupportedLanguage.VI : language;
        List<ValidatedMultiItem> validated = new ArrayList<>(card.getItems().size());
        boolean anyOutOfStock = false;
        boolean anyPriceChanged = false;
        boolean anySlotChanged = false;

        for (ConfirmationCard.Item item : card.getItems()) {
            LocalDate from = LocalDate.parse(item.getDate().substring(0, 10));
            AiCatalogReadApi.PublishedService snapshot = catalog.find(
                    item.getServiceId(),
                    new AiCatalogReadApi.Query(null, null, from, from.plusDays(7),
                            item.getParticipantsCount(), null, null, null, 1, lookupLang));
            AiCatalogReadApi.Option currentOption = snapshot.options().stream()
                    .filter(option -> option.id().equals(item.getOptionId()))
                    .findFirst()
                    .orElse(null);

            List<Integer> normalizedGrouping = item.getParticipantsPerPackage();
            if (currentOption != null && "PER_PACKAGE".equals(currentOption.pricingUnit())) {
                if (normalizedGrouping == null && item.getQuantity() == 1) {
                    normalizedGrouping = List.of(item.getParticipantsCount());
                }
                if (!ParticipantGrouping.valid(normalizedGrouping, item.getParticipantsCount(),
                        currentOption.maxPaxPerPackage(), item.getQuantity())) {
                    card.markCancelled();
                    cardStorePort.save(card);
                    return Map.of("status", "refresh_required", "message",
                            "Request a new confirmation card showing the participants in each private package.");
                }
            }

            BigDecimal currentPrice = currentOption == null || currentOption.unitPrice() == null
                    ? BigDecimal.ZERO : currentOption.unitPrice();
            BigDecimal itemPrice = item.getPrice() != null ? item.getPrice() : BigDecimal.ZERO;
            boolean priceChanged = currentPrice.compareTo(itemPrice) != 0
                    || (currentOption != null && currentOption.quantity() != item.getQuantity());
            List<AiCatalogReadApi.Slot> optionSlots = currentOption == null || currentOption.slots() == null
                    ? List.of() : currentOption.slots();
            boolean hasSlots = !optionSlots.isEmpty();
            AiCatalogReadApi.Slot matchedSlot = optionSlots.stream()
                    .filter(slot -> slot.id().equals(item.getSlotId())
                            && LocalDateTime.of(slot.date(), slot.start()).toString().equals(item.getDate()))
                    .findFirst()
                    .orElse(null);
            boolean slotAvailable = hasSlots && matchedSlot != null;

            anyOutOfStock |= !hasSlots;
            anyPriceChanged |= priceChanged;
            anySlotChanged |= !slotAvailable;

            validated.add(new ValidatedMultiItem(
                    item, snapshot, currentOption, matchedSlot, currentPrice,
                    priceChanged, slotAvailable, hasSlots, normalizedGrouping));
        }

        if (anyOutOfStock) {
            return buildOutOfStockResponse(card, cardId, language);
        }

        if (anyPriceChanged || anySlotChanged) {
            int currentRetries = getRetryCount(card);
            if (currentRetries >= MAX_RETRIES) {
                return buildTooManyChangesResponse(card, language);
            }
            int nextRetry = currentRetries + 1;
            recordRetryCount(card, nextRetry);

            card.markCancelled();
            cardStorePort.save(card);

            BigDecimal previousTotalAmount = BigDecimal.ZERO;
            BigDecimal newTotalAmount = BigDecimal.ZERO;
            List<ConfirmationCard.Item> updatedItems = new ArrayList<>(validated.size());

            for (ValidatedMultiItem v : validated) {
                ConfirmationCard.Item oldItem = v.oldItem();
                BigDecimal oldUnitPrice = oldItem.getPrice() != null ? oldItem.getPrice() : BigDecimal.ZERO;
                previousTotalAmount = previousTotalAmount.add(oldUnitPrice.multiply(BigDecimal.valueOf(oldItem.getQuantity())));

                AiCatalogReadApi.Slot targetSlot = v.slotAvailable() ? v.matchedSlot() : v.currentOption().slots().get(0);
                String updatedDate = LocalDateTime.of(targetSlot.date(), targetSlot.start()).toString();
                int updatedQuantity = v.currentOption() != null ? v.currentOption().quantity() : oldItem.getQuantity();
                List<Integer> updatedGrouping = v.currentOption() != null && "PER_PACKAGE".equals(v.currentOption().pricingUnit())
                        ? ParticipantGrouping.propose(oldItem.getParticipantsCount(), v.currentOption().maxPaxPerPackage(), updatedQuantity)
                        : List.of();
                BigDecimal updatedLineTotal = v.currentPrice().multiply(BigDecimal.valueOf(updatedQuantity));
                newTotalAmount = newTotalAmount.add(updatedLineTotal);

                updatedItems.add(ConfirmationCard.Item.builder()
                        .serviceId(oldItem.getServiceId())
                        .serviceName(v.snapshot().name() != null ? v.snapshot().name() : oldItem.getServiceName())
                        .optionId(oldItem.getOptionId())
                        .optionName(v.currentOption() != null && v.currentOption().name() != null
                                ? v.currentOption().name() : oldItem.getOptionName())
                        .slotId(targetSlot.id())
                        .participantsCount(oldItem.getParticipantsCount())
                        .price(v.currentPrice())
                        .partyTotal(updatedLineTotal)
                        .date(updatedDate)
                        .quantity(updatedQuantity)
                        .participantsPerPackage(updatedGrouping)
                        .build());
            }

            String reason = anyPriceChanged ? REASON_PRICE_CHANGED : REASON_SLOT_UNAVAILABLE;
            ConfirmationCard newCard = ConfirmationCard.builder()
                    .id(UUID.randomUUID().toString())
                    .conversationId(card.getConversationId())
                    .ownerId(card.getOwnerId())
                    .price(newTotalAmount)
                    .quantity(updatedItems.size())
                    .items(updatedItems)
                    .status(ConfirmationCard.STATUS_PENDING)
                    .createdAt(LocalDateTime.now())
                    .retryCount(nextRetry)
                    .reason(reason)
                    .locale(card.getLocale())
                    .build();
            cardStorePort.save(newCard);

            Map<String, Object> response = new HashMap<>();
            response.put("status", "alternative_needed");
            response.put("message", localizedOrLegacy(
                    "ai.booking.changed",
                    "The price or slot has changed. Please confirm the new details.", language));
            response.put("oldCardId", cardId);
            response.put("newCard", newCard);
            response.put("reason", reason);
            response.put("previousTotalAmount", previousTotalAmount);
            response.put("newTotalAmount", newTotalAmount);
            response.put("priceChanged", anyPriceChanged);
            response.put("slotChanged", anySlotChanged);
            return response;
        }

        if (travelWeatherPort != null) {
            for (ValidatedMultiItem v : validated) {
                if (v.matchedSlot() != null) {
                    Map<String, Object> weatherBlock = assessSlotWeather(v.snapshot(), v.matchedSlot(), card, cardId, language);
                    if (weatherBlock != null) {
                        return weatherBlock;
                    }
                }
            }
        }

        BookingHoldResult hold = null;
        if (createBookingHoldUseCase != null) {
            if (userId == null) {
                throw new AccessDeniedException("User is not authenticated");
            }
            List<BookingHoldItemDto> holdItems = new ArrayList<>();
            BigDecimal expectedGrandTotal = BigDecimal.ZERO;
            for (ValidatedMultiItem v : validated) {
                ConfirmationCard.Item item = v.oldItem();
                BigDecimal itemPrice = item.getPrice() != null ? item.getPrice() : BigDecimal.ZERO;
                expectedGrandTotal = expectedGrandTotal.add(itemPrice.multiply(BigDecimal.valueOf(item.getQuantity())));
                if (v.currentOption() != null && "PER_PACKAGE".equals(v.currentOption().pricingUnit())) {
                    ParticipantGrouping.counts(v.normalizedGrouping()).forEach((pax, qty) ->
                            holdItems.add(new BookingHoldItemDto(item.getSlotId(), qty, item.getOptionId(), pax)));
                } else {
                    holdItems.add(new BookingHoldItemDto(
                            item.getSlotId(), item.getQuantity(), item.getOptionId(), item.getParticipantsCount()));
                }
            }
            hold = createBookingHoldUseCase.execute(new CreateBookingHoldCommand(userId, holdItems));
            if (hold.totalAmount().compareTo(expectedGrandTotal) != 0) {
                cancelBookingHoldUseCase.execute(new CancelBookingHoldCommand(hold.bookingId(), userId));
                card.markCancelled();
                cardStorePort.save(card);
                return Map.of("status", "refresh_required",
                        "message", "The quote changed while inventory was checked. Request a new confirmation card.");
            }
        }

        return finalizeSuccessConfirmation(card, cardId, userId, hold, language);
    }

    private Map<String, Object> buildOutOfStockResponse(ConfirmationCard card, String cardId, SupportedLanguage language) {
        card.markCancelled();
        cardStorePort.save(card);
        Map<String, Object> outOfStockResponse = new HashMap<>();
        outOfStockResponse.put("status", "out_of_stock");
        outOfStockResponse.put("message", localizedOrLegacy(
                "ai.booking.out_of_stock",
                "The selected slot or service is no longer available. Please choose another date.", language));
        outOfStockResponse.put("cardId", cardId);
        return outOfStockResponse;
    }

    private Map<String, Object> buildTooManyChangesResponse(ConfirmationCard card, SupportedLanguage language) {
        card.markCancelled();
        cardStorePort.save(card);
        Map<String, Object> errorResponse = new HashMap<>();
        errorResponse.put("status", "error");
        errorResponse.put("message", localizedOrLegacy(
                "ai.booking.too_many_changes",
                "Service details have changed too many times. Please start over.", language));
        return errorResponse;
    }

    private Map<String, Object> assessSlotWeather(
            AiCatalogReadApi.PublishedService snapshot,
            AiCatalogReadApi.Slot matchedSlot,
            ConfirmationCard card,
            String cardId,
            SupportedLanguage language) {
        try {
            var assessment = travelWeatherPort.assess(snapshot, matchedSlot);
            if (assessment != null && ("UNSAFE".equalsIgnoreCase(assessment.status())
                    || "RED".equalsIgnoreCase(assessment.assessmentColour()))) {
                card.markCancelled();
                cardStorePort.save(card);
                Map<String, Object> unsafeResponse = new HashMap<>();
                unsafeResponse.put("status", "weather_unsafe");
                unsafeResponse.put("reason", "SLOT_WEATHER_UNSAFE");
                unsafeResponse.put("cardId", cardId);
                unsafeResponse.put("message", localizedOrLegacy(
                        "ai.booking.weather_unsafe",
                        "The selected slot currently has a RED marine weather alert and cannot be held. Please choose another departure.",
                        language));
                return unsafeResponse;
            }
            return null;
        } catch (RuntimeException exception) {
            log.warn("Weather check failed during booking confirmation card={} slot={}: {}",
                    cardId, matchedSlot.id(), exception.getMessage());
            Map<String, Object> weatherUnavailableResponse = new HashMap<>();
            weatherUnavailableResponse.put("status", "weather_unverified");
            weatherUnavailableResponse.put("reason", "WEATHER_UNVERIFIED");
            weatherUnavailableResponse.put("cardId", cardId);
            weatherUnavailableResponse.put("message", localizedOrLegacy(
                    "ai.booking.weather_unverified",
                    "Marine weather conditions could not be verified right now. Please try confirming again shortly.",
                    language));
            return weatherUnavailableResponse;
        }
    }

    private Map<String, Object> finalizeSuccessConfirmation(
            ConfirmationCard card,
            String cardId,
            UUID userId,
            BookingHoldResult hold,
            SupportedLanguage language) {
        Map<String, Object> response = new HashMap<>();
        response.put("status", "success");
        response.put("message", localizedOrLegacy("ai.booking.success",
                hold == null ? "Booking confirmation accepted."
                        : "Booking inventory is held. Complete payment before the hold expires.", language));
        response.put("cardId", cardId);
        if (hold != null) {
            response.put("bookingId", hold.bookingId());
            response.put("bookingStatus", hold.status());
            response.put("holdExpiresAt", hold.holdExpiresAt());
            response.put("totalAmount", hold.totalAmount());
        }
        try {
            card.setConfirmedBy(userId);
            card.setConfirmationOutcome(response);
            card.markConfirmed();
            cardStorePort.save(card);
        } catch (RuntimeException exception) {
            if (hold != null && cancelBookingHoldUseCase != null) {
                try {
                    cancelBookingHoldUseCase.execute(new CancelBookingHoldCommand(hold.bookingId(), userId));
                } catch (RuntimeException compensationFailure) {
                    exception.addSuppressed(compensationFailure);
                }
            }
            throw exception;
        }

        return response;
    }

    private int getRetryCount(ConfirmationCard card) {
        if (redisTemplate != null && card.getConversationId() != null) {
            try {
                String val = redisTemplate.opsForValue().get(RETRY_KEY_PREFIX + card.getConversationId());
                if (val != null) {
                    return Integer.parseInt(val);
                }
            } catch (Exception e) {
                log.warn("Failed to get retry count from Redis", e);
            }
        }
        return card.getRetryCount();
    }

    private void recordRetryCount(ConfirmationCard card, int nextRetry) {
        if (redisTemplate != null && card.getConversationId() != null) {
            try {
                redisTemplate.opsForValue().set(RETRY_KEY_PREFIX + card.getConversationId(), String.valueOf(nextRetry), HOLD_TTL);
            } catch (Exception e) {
                log.warn("Failed to record retry count in Redis", e);
            }
        }
    }

    private String localizedOrLegacy(String key, String legacy, SupportedLanguage language) {
        return language == null ? legacy : messages.get(key, language);
    }
}
