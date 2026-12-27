package com.danasea.backend.modules.ai.application.usecases;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import com.danasea.backend.modules.ai.application.ports.ConfirmationCardStorePort;
import com.danasea.backend.modules.ai.domain.models.AssistantArtifact;
import com.danasea.backend.modules.ai.domain.models.ConfirmationCard;
import com.danasea.backend.modules.ai.domain.models.ParticipantGrouping;

/**
 * Deterministic safety net that consolidates multiple PENDING BOOKING_CONFIRMATION cards
 * produced in the same assistant turn into a single unified card and single ConfirmationCard
 * so the user gets one checkout confirmation button and one atomic hold.
 */
final class BookingConfirmationCardMerger {

    private static final int MAX_MERGED_ITEMS = 10;
    private static final int MAX_TOTAL_QUANTITY = 100;
    private static final int MAX_HOLD_ITEMS = 20;

    List<AssistantArtifact> merge(
            UUID conversationId,
            List<AssistantArtifact> cards,
            ConfirmationCardStorePort cardStorePort
    ) {
        if (cards == null || cards.isEmpty()) {
            return List.of();
        }

        List<Integer> pendingIndices = new ArrayList<>();
        for (int i = 0; i < cards.size(); i++) {
            AssistantArtifact card = cards.get(i);
            if (isPendingBookingCard(card)) {
                pendingIndices.add(i);
            }
        }
        if (pendingIndices.isEmpty()) {
            return cards;
        }
        if (pendingIndices.size() == 1 || cardStorePort == null) {
            return pruneLookupArtifacts(cards);
        }

        List<AssistantArtifact> pendingArtifacts = new ArrayList<>(pendingIndices.size());
        List<ConfirmationCard> storedCards = new ArrayList<>(pendingIndices.size());
        for (int idx : pendingIndices) {
            AssistantArtifact artifact = cards.get(idx);
            String cardId = extractCardId(artifact);
            if (cardId == null || cardId.isBlank()) {
                return pruneLookupArtifacts(cards);
            }
            Optional<ConfirmationCard> storedOpt = cardStorePort.findById(cardId);
            if (storedOpt.isEmpty() || !ConfirmationCard.STATUS_PENDING.equals(storedOpt.get().getStatus())) {
                return pruneLookupArtifacts(cards);
            }
            ConfirmationCard stored = storedOpt.get();
            for (ConfirmationCard.Item item : stored.resolvedItems()) {
                if (item.getServiceId() == null || item.getOptionId() == null
                        || item.getSlotId() == null || item.getParticipantsCount() == null) {
                    return pruneLookupArtifacts(cards);
                }
            }
            pendingArtifacts.add(artifact);
            storedCards.add(stored);
        }

        List<ConfirmationCard.Item> mergedItems = new ArrayList<>();
        List<Map<String, Object>> mergedItemFacts = new ArrayList<>();
        Set<String> seenItemKeys = new LinkedHashSet<>();
        Map<String, AssistantArtifact.Source> mergedSourceByKey = new LinkedHashMap<>();

        for (int i = 0; i < pendingArtifacts.size(); i++) {
            AssistantArtifact artifact = pendingArtifacts.get(i);
            ConfirmationCard stored = storedCards.get(i);
            if (artifact.sources() != null) {
                for (AssistantArtifact.Source source : artifact.sources()) {
                    String key = source.reference() != null && !source.reference().isBlank()
                            ? source.reference()
                            : source.id();
                    mergedSourceByKey.putIfAbsent(key, source);
                }
            }

            List<ConfirmationCard.Item> cardItems = stored.resolvedItems();
            List<Map<String, Object>> itemFactList = extractItemFactList(artifact, cardItems);
            for (int j = 0; j < cardItems.size(); j++) {
                ConfirmationCard.Item item = cardItems.get(j);
                String dedupKey = item.getServiceId() + "|" + item.getOptionId() + "|" + item.getSlotId()
                        + "|" + item.getParticipantsCount() + "|" + item.getDate();
                if (seenItemKeys.add(dedupKey)) {
                    mergedItems.add(item);
                    mergedItemFacts.add(itemFactList.get(j));
                }
            }
        }

        if (mergedItems.isEmpty()) {
            return pruneLookupArtifacts(cards);
        }

        // If all cards referenced the exact same item, keep only the first card and cancel duplicates.
        if (mergedItems.size() == 1 && !storedCards.get(0).isMultiItem()) {
            for (int i = 1; i < storedCards.size(); i++) {
                ConfirmationCard duplicate = storedCards.get(i);
                if (!duplicate.getId().equals(storedCards.get(0).getId())) {
                    duplicate.markCancelled();
                    cardStorePort.save(duplicate);
                }
            }
            return pruneLookupArtifacts(dropExtraPendingCards(cards, pendingIndices));
        }

        if (mergedItems.size() > MAX_MERGED_ITEMS) {
            return pruneLookupArtifacts(cards);
        }

        int totalQuantity = 0;
        int totalHoldItems = 0;
        int totalParticipants = 0;
        BigDecimal grandTotal = BigDecimal.ZERO;
        boolean anyGrouping = false;
        for (ConfirmationCard.Item item : mergedItems) {
            int qty = item.getQuantity() != null ? item.getQuantity() : 1;
            totalQuantity += qty;
            if (totalQuantity > MAX_TOTAL_QUANTITY) {
                return pruneLookupArtifacts(cards);
            }
            List<Integer> grouping = item.getParticipantsPerPackage();
            int holdDtoCount = (grouping != null && !grouping.isEmpty())
                    ? ParticipantGrouping.counts(grouping).size()
                    : 1;
            totalHoldItems += holdDtoCount;
            if (totalHoldItems > MAX_HOLD_ITEMS) {
                return pruneLookupArtifacts(cards);
            }
            if (grouping != null && !grouping.isEmpty()) {
                anyGrouping = true;
            }
            totalParticipants += item.getParticipantsCount() != null ? item.getParticipantsCount() : qty;
            BigDecimal lineTotal = item.getPartyTotal();
            if (lineTotal == null && item.getPrice() != null) {
                lineTotal = item.getPrice().multiply(BigDecimal.valueOf(qty));
            }
            if (lineTotal != null) {
                grandTotal = grandTotal.add(lineTotal);
            }
        }

        ConfirmationCard firstStored = storedCards.get(0);
        AssistantArtifact firstArtifact = pendingArtifacts.get(0);
        UUID resolvedConversationId = conversationId != null ? conversationId : firstStored.getConversationId();

        ConfirmationCard mergedCard = ConfirmationCard.builder()
                .id(UUID.randomUUID().toString())
                .conversationId(resolvedConversationId)
                .ownerId(firstStored.getOwnerId())
                .price(grandTotal)
                .quantity(mergedItems.size())
                .items(List.copyOf(mergedItems))
                .status(ConfirmationCard.STATUS_PENDING)
                .createdAt(LocalDateTime.now())
                .locale(firstStored.getLocale())
                .build();
        cardStorePort.save(mergedCard);

        for (ConfirmationCard oldCard : storedCards) {
            oldCard.markCancelled();
            cardStorePort.save(oldCard);
        }

        Map<String, Object> mergedFacts = new LinkedHashMap<>();
        mergedFacts.put("status", "CONFIRMATION_PENDING");
        mergedFacts.put("cardId", mergedCard.getId());
        mergedFacts.put("itemCount", mergedItems.size());
        mergedFacts.put("partyTotal", grandTotal);
        mergedFacts.put("totalParticipants", totalParticipants);
        mergedFacts.put("groupingRequiresConfirmation", anyGrouping);
        mergedFacts.put("items", List.copyOf(mergedItemFacts));
        mergedFacts.put("expiresInSeconds", ConfirmationCard.PENDING_TTL.toSeconds());
        Object firstMessage = firstArtifact.facts() != null ? firstArtifact.facts().get("message") : null;
        if (firstMessage != null) {
            mergedFacts.put("message", firstMessage);
        }

        List<AssistantArtifact.Action> actions = List.of(new AssistantArtifact.Action(
                "CONFIRM_BOOKING",
                "POST",
                "/api/assistant/conversations/" + resolvedConversationId + "/confirm",
                Map.of("cardId", mergedCard.getId()),
                true));

        AssistantArtifact consolidated = new AssistantArtifact(
                firstArtifact.id(),
                "BOOKING_CONFIRMATION",
                "request_booking_confirmation",
                "CONFIRMATION_PENDING",
                Map.copyOf(mergedFacts),
                List.copyOf(mergedSourceByKey.values()),
                actions,
                List.of(),
                false);

        int firstIndex = pendingIndices.get(0);
        Set<Integer> dropIndices = new LinkedHashSet<>(pendingIndices.subList(1, pendingIndices.size()));
        List<AssistantArtifact> result = new ArrayList<>(cards.size() - dropIndices.size());
        for (int i = 0; i < cards.size(); i++) {
            if (i == firstIndex) {
                result.add(consolidated);
            } else if (!dropIndices.contains(i)) {
                result.add(cards.get(i));
            }
        }
        return pruneLookupArtifacts(result);
    }

    private static List<AssistantArtifact> pruneLookupArtifacts(List<AssistantArtifact> cards) {
        if (cards == null || cards.isEmpty()) {
            return List.of();
        }
        boolean hasPendingBooking = cards.stream().anyMatch(BookingConfirmationCardMerger::isPendingBookingCard);
        if (!hasPendingBooking) {
            return cards;
        }
        List<AssistantArtifact> filtered = new ArrayList<>(cards.size());
        for (AssistantArtifact card : cards) {
            if (card != null && ("SERVICE_LIST".equals(card.type()) || "SERVICE_DETAIL".equals(card.type()))) {
                continue;
            }
            filtered.add(card);
        }
        return List.copyOf(filtered);
    }

    private static List<AssistantArtifact> dropExtraPendingCards(
            List<AssistantArtifact> cards,
            List<Integer> pendingIndices
    ) {
        Set<Integer> dropIndices = new LinkedHashSet<>(pendingIndices.subList(1, pendingIndices.size()));
        List<AssistantArtifact> result = new ArrayList<>(cards.size() - dropIndices.size());
        for (int i = 0; i < cards.size(); i++) {
            if (!dropIndices.contains(i)) {
                result.add(cards.get(i));
            }
        }
        return List.copyOf(result);
    }

    private static boolean isPendingBookingCard(AssistantArtifact card) {
        return card != null
                && "BOOKING_CONFIRMATION".equals(card.type())
                && "CONFIRMATION_PENDING".equals(card.status());
    }

    private static String extractCardId(AssistantArtifact card) {
        if (card.facts() != null && card.facts().get("cardId") instanceof String factCardId && !factCardId.isBlank()) {
            return factCardId;
        }
        if (card.actions() != null) {
            for (AssistantArtifact.Action action : card.actions()) {
                if ("CONFIRM_BOOKING".equals(action.type()) && action.parameters() != null
                        && action.parameters().get("cardId") instanceof String paramCardId && !paramCardId.isBlank()) {
                    return paramCardId;
                }
            }
        }
        return null;
    }

    private static List<Map<String, Object>> extractItemFactList(
            AssistantArtifact artifact,
            List<ConfirmationCard.Item> fallbackItems
    ) {
        Map<String, Object> facts = artifact.facts();
        if (facts != null && facts.get("items") instanceof List<?> rawList && rawList.size() == fallbackItems.size()) {
            List<Map<String, Object>> mapped = new ArrayList<>(rawList.size());
            boolean allMaps = true;
            for (Object entry : rawList) {
                if (entry instanceof Map<?, ?> rawMap) {
                    Map<String, Object> copy = new LinkedHashMap<>();
                    rawMap.forEach((k, v) -> copy.put(String.valueOf(k), v));
                    mapped.add(copy);
                } else {
                    allMaps = false;
                    break;
                }
            }
            if (allMaps) {
                return mapped;
            }
        }

        List<Map<String, Object>> result = new ArrayList<>(fallbackItems.size());
        for (ConfirmationCard.Item item : fallbackItems) {
            Map<String, Object> map = new LinkedHashMap<>();
            if (item.getServiceId() != null) map.put("serviceId", item.getServiceId().toString());
            if (item.getServiceName() != null) map.put("serviceName", item.getServiceName());
            if (item.getPrimaryImageUrl() != null) map.put("primaryImageUrl", item.getPrimaryImageUrl());
            if (item.getAverageRating() != null) map.put("averageRating", item.getAverageRating());
            if (item.getDurationMinutes() != null) map.put("durationMinutes", item.getDurationMinutes());
            if (item.getOptionId() != null) map.put("optionId", item.getOptionId().toString());
            if (item.getOptionName() != null) map.put("optionName", item.getOptionName());
            if (item.getSlotId() != null) map.put("slotId", item.getSlotId().toString());
            if (item.getDate() != null) map.put("date", item.getDate());
            if (item.getParticipantsCount() != null) map.put("participants", item.getParticipantsCount());
            if (item.getQuantity() != null) map.put("quantity", item.getQuantity());
            List<Integer> grouping = item.getParticipantsPerPackage() != null ? item.getParticipantsPerPackage() : List.of();
            map.put("participantsPerPackage", grouping);
            map.put("groupingRequiresConfirmation", !grouping.isEmpty());
            if (item.getPrice() != null) {
                map.put("unitPrice", item.getPrice());
                map.put("price", item.getPrice());
            }
            if (item.getPartyTotal() != null) {
                map.put("partyTotal", item.getPartyTotal());
            }
            if (facts != null) {
                if (facts.get("weatherForecastTier") != null) {
                    map.put("weatherForecastTier", facts.get("weatherForecastTier"));
                }
                if (facts.get("weatherAssessment") != null) {
                    map.put("weatherAssessment", facts.get("weatherAssessment"));
                }
            }
            result.add(map);
        }
        return result;
    }
}
