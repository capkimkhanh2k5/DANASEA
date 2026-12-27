package com.danasea.backend.modules.ai.application.usecases;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import org.junit.jupiter.api.Test;

import com.danasea.backend.modules.ai.application.ports.ConfirmationCardStorePort;
import com.danasea.backend.modules.ai.domain.models.AssistantArtifact;
import com.danasea.backend.modules.ai.domain.models.ConfirmationCard;

class BookingConfirmationCardMergerTest {

    private static final class InMemoryCardStore implements ConfirmationCardStorePort {
        final Map<String, ConfirmationCard> map = new ConcurrentHashMap<>();

        @Override
        public void save(ConfirmationCard card) {
            map.put(card.getId(), card);
        }

        @Override
        public Optional<ConfirmationCard> findById(String id) {
            return Optional.ofNullable(map.get(id));
        }

        @Override
        public void delete(String id) {
            map.remove(id);
        }

        @Override
        public Optional<String> tryAcquireProcessingLock(String id, Duration ttl) {
            return Optional.of("lock");
        }

        @Override
        public void releaseProcessingLock(String id, String token) {
        }
    }

    private final BookingConfirmationCardMerger merger = new BookingConfirmationCardMerger();

    @Test
    void mergesTwoPendingBookingCardsIntoSingleUnifiedCardAndCancelsOldOnes() {
        InMemoryCardStore store = new InMemoryCardStore();
        UUID convId = UUID.randomUUID();
        UUID ownerId = UUID.randomUUID();
        UUID svc1 = UUID.randomUUID();
        UUID opt1 = UUID.randomUUID();
        UUID slot1 = UUID.randomUUID();
        UUID svc2 = UUID.randomUUID();
        UUID opt2 = UUID.randomUUID();
        UUID slot2 = UUID.randomUUID();

        ConfirmationCard card1 = ConfirmationCard.builder()
                .id("card-1")
                .conversationId(convId)
                .ownerId(ownerId)
                .serviceId(svc1)
                .serviceName("Chèo SUP Mân Thái")
                .optionId(opt1)
                .optionName("Ca sáng")
                .slotId(slot1)
                .participantsCount(4)
                .quantity(4)
                .price(new BigDecimal("250000"))
                .date("2026-12-31T09:30")
                .status(ConfirmationCard.STATUS_PENDING)
                .createdAt(LocalDateTime.now())
                .locale("vi")
                .build();
        ConfirmationCard card2 = ConfirmationCard.builder()
                .id("card-2")
                .conversationId(convId)
                .ownerId(ownerId)
                .serviceId(svc2)
                .serviceName("Kayak Hoàng Hôn")
                .optionId(opt2)
                .optionName("Ca chiều")
                .slotId(slot2)
                .participantsCount(4)
                .quantity(4)
                .price(new BigDecimal("250000"))
                .date("2026-12-31T15:00")
                .status(ConfirmationCard.STATUS_PENDING)
                .createdAt(LocalDateTime.now())
                .locale("vi")
                .build();
        store.save(card1);
        store.save(card2);

        AssistantArtifact listCard = new AssistantArtifact(
                "list-1", "SERVICE_LIST", "ai_smart_search", "AVAILABLE",
                Map.of(), List.of(), List.of(), List.of(), false);
        AssistantArtifact policyCard = new AssistantArtifact(
                "pol-1", "POLICY", "get_policy", "AVAILABLE",
                Map.of(), List.of(), List.of(), List.of(), false);
        AssistantArtifact art1 = new AssistantArtifact(
                "call-1",
                "BOOKING_CONFIRMATION",
                "request_booking_confirmation",
                "CONFIRMATION_PENDING",
                Map.of(
                        "cardId", "card-1",
                        "serviceId", svc1.toString(),
                        "serviceName", "Chèo SUP Mân Thái",
                        "date", "2026-12-31T09:30",
                        "participants", 4,
                        "partyTotal", new BigDecimal("1000000"),
                        "weatherAssessment", Map.of("status", "CAUTION", "alertLevel", "YELLOW")),
                List.of(new AssistantArtifact.Source("call-1", "DANASEA_BACKEND", "req:1", null)),
                List.of(new AssistantArtifact.Action("CONFIRM_BOOKING", "POST",
                        "/api/assistant/conversations/" + convId + "/confirm",
                        Map.of("cardId", "card-1"), true)),
                List.of(),
                false);
        AssistantArtifact art2 = new AssistantArtifact(
                "call-2",
                "BOOKING_CONFIRMATION",
                "request_booking_confirmation",
                "CONFIRMATION_PENDING",
                Map.of(
                        "cardId", "card-2",
                        "serviceId", svc2.toString(),
                        "serviceName", "Kayak Hoàng Hôn",
                        "date", "2026-12-31T15:00",
                        "participants", 4,
                        "partyTotal", new BigDecimal("1000000"),
                        "weatherAssessment", Map.of("status", "ACCEPTABLE", "alertLevel", "GREEN")),
                List.of(new AssistantArtifact.Source("call-2", "DANASEA_BACKEND", "req:2", null)),
                List.of(new AssistantArtifact.Action("CONFIRM_BOOKING", "POST",
                        "/api/assistant/conversations/" + convId + "/confirm",
                        Map.of("cardId", "card-2"), true)),
                List.of(),
                false);

        List<AssistantArtifact> merged = merger.merge(convId, List.of(listCard, policyCard, art1, art2), store);

        assertThat(merged).hasSize(2);
        assertThat(merged.get(0).type()).isEqualTo("POLICY");
        AssistantArtifact unified = merged.get(1);
        assertThat(unified.type()).isEqualTo("BOOKING_CONFIRMATION");
        assertThat(unified.status()).isEqualTo("CONFIRMATION_PENDING");
        assertThat(unified.facts().get("itemCount")).isEqualTo(2);
        assertThat((BigDecimal) unified.facts().get("partyTotal")).isEqualByComparingTo("2000000");
        assertThat(unified.actions()).hasSize(1);

        String mergedCardId = String.valueOf(unified.facts().get("cardId"));
        assertThat(mergedCardId).isNotIn("card-1", "card-2");
        assertThat(unified.actions().get(0).parameters().get("cardId")).isEqualTo(mergedCardId);

        assertThat(store.findById("card-1")).get().extracting(ConfirmationCard::getStatus)
                .isEqualTo(ConfirmationCard.STATUS_CANCELLED);
        assertThat(store.findById("card-2")).get().extracting(ConfirmationCard::getStatus)
                .isEqualTo(ConfirmationCard.STATUS_CANCELLED);
        assertThat(store.findById(mergedCardId)).get().satisfies(saved -> {
            assertThat(saved.isMultiItem()).isTrue();
            assertThat(saved.getItems()).hasSize(2);
            assertThat(saved.getStatus()).isEqualTo(ConfirmationCard.STATUS_PENDING);
            assertThat(saved.getOwnerId()).isEqualTo(ownerId);
        });
    }

    @Test
    void deduplicatesIdenticalPendingBookingCardsAndCancelsDuplicate() {
        InMemoryCardStore store = new InMemoryCardStore();
        UUID convId = UUID.randomUUID();
        UUID svc = UUID.randomUUID();
        UUID opt = UUID.randomUUID();
        UUID slot = UUID.randomUUID();

        ConfirmationCard card1 = ConfirmationCard.builder()
                .id("card-a").conversationId(convId).serviceId(svc).optionId(opt).slotId(slot)
                .participantsCount(2).quantity(2).price(new BigDecimal("300000"))
                .date("2026-12-31T09:30").status(ConfirmationCard.STATUS_PENDING).locale("vi").build();
        ConfirmationCard card2 = ConfirmationCard.builder()
                .id("card-b").conversationId(convId).serviceId(svc).optionId(opt).slotId(slot)
                .participantsCount(2).quantity(2).price(new BigDecimal("300000"))
                .date("2026-12-31T09:30").status(ConfirmationCard.STATUS_PENDING).locale("vi").build();
        store.save(card1);
        store.save(card2);

        AssistantArtifact art1 = new AssistantArtifact(
                "call-a", "BOOKING_CONFIRMATION", "request_booking_confirmation", "CONFIRMATION_PENDING",
                Map.of("cardId", "card-a", "partyTotal", new BigDecimal("600000")),
                List.of(),
                List.of(new AssistantArtifact.Action("CONFIRM_BOOKING", "POST",
                        "/api/assistant/conversations/" + convId + "/confirm", Map.of("cardId", "card-a"), true)),
                List.of(), false);
        AssistantArtifact art2 = new AssistantArtifact(
                "call-b", "BOOKING_CONFIRMATION", "request_booking_confirmation", "CONFIRMATION_PENDING",
                Map.of("cardId", "card-b", "partyTotal", new BigDecimal("600000")),
                List.of(),
                List.of(new AssistantArtifact.Action("CONFIRM_BOOKING", "POST",
                        "/api/assistant/conversations/" + convId + "/confirm", Map.of("cardId", "card-b"), true)),
                List.of(), false);

        List<AssistantArtifact> result = merger.merge(convId, List.of(art1, art2), store);

        assertThat(result).containsExactly(art1);
        assertThat(store.findById("card-a")).get().extracting(ConfirmationCard::getStatus)
                .isEqualTo(ConfirmationCard.STATUS_PENDING);
        assertThat(store.findById("card-b")).get().extracting(ConfirmationCard::getStatus)
                .isEqualTo(ConfirmationCard.STATUS_CANCELLED);
    }

    @Test
    void leavesSinglePendingOrNonPendingBookingCardsUnchanged() {
        InMemoryCardStore store = new InMemoryCardStore();
        UUID convId = UUID.randomUUID();
        AssistantArtifact pending = new AssistantArtifact(
                "c1", "BOOKING_CONFIRMATION", "request_booking_confirmation", "CONFIRMATION_PENDING",
                Map.of("cardId", "only-one"), List.of(), List.of(), List.of(), false);
        AssistantArtifact unavailable = new AssistantArtifact(
                "c2", "BOOKING_CONFIRMATION", "request_booking_confirmation", "UNAVAILABLE",
                Map.of("errorCode", "SLOT_WEATHER_UNSAFE"), List.of(), List.of(), List.of(), false);

        List<AssistantArtifact> input = List.of(pending, unavailable);
        assertThat(merger.merge(convId, input, store)).isEqualTo(input);

        AssistantArtifact searchList = new AssistantArtifact(
                "s1", "SERVICE_LIST", "ai_smart_search", "AVAILABLE",
                Map.of(), List.of(), List.of(), List.of(), false);
        AssistantArtifact detailCard = new AssistantArtifact(
                "d1", "SERVICE_DETAIL", "get_service_detail", "AVAILABLE",
                Map.of(), List.of(), List.of(), List.of(), false);
        AssistantArtifact policyCard = new AssistantArtifact(
                "p1", "POLICY", "get_policy", "AVAILABLE",
                Map.of(), List.of(), List.of(), List.of(), false);
        assertThat(merger.merge(convId, List.of(searchList, detailCard, policyCard, pending), store))
                .containsExactly(policyCard, pending);
    }
}
