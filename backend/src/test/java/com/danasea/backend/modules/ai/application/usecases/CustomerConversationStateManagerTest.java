package com.danasea.backend.modules.ai.application.usecases;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.danasea.backend.modules.ai.application.services.AiEntityReferenceResolver;
import com.danasea.backend.modules.ai.domain.models.AssistantArtifact;
import com.danasea.backend.modules.ai.domain.models.ToolCall;
import com.danasea.backend.modules.ai.domain.services.ChatHistoryService;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

class CustomerConversationStateManagerTest {

    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    void mergesAndResetsSearchCriteriaCorrectly() throws Exception {
        var manager = new CustomerConversationStateManager(
                mock(ChatHistoryService.class), mapper, () -> null);

        ObjectNode state = mapper.createObjectNode();
        state.putObject("criteria").put("totalBudget", 900000).put("partySize", 3);

        var searchCall = new ToolCall("c1", "ai_smart_search", "{\"criteria\":{\"query\":\"chèo SUP\"}}");
        String mergedJson = manager.mergeCriteria(searchCall, state, "chèo SUP");
        JsonNode mergedCriteria = mapper.readTree(mergedJson).get("criteria");
        assertThat(mergedCriteria.path("totalBudget").asInt()).isEqualTo(900000);
        assertThat(mergedCriteria.path("partySize").asInt()).isEqualTo(3);

        String resetJson = manager.mergeCriteria(searchCall, state, "xoa bo loc tim lai kayak");
        JsonNode resetCriteria = mapper.readTree(resetJson).get("criteria");
        assertThat(resetCriteria.has("totalBudget")).isFalse();
        assertThat(state.has("criteria")).isFalse();
    }

    @Test
    void remembersBookingCandidateAndProducesDeterministicCanonicalJson() {
        var manager = new CustomerConversationStateManager(
                mock(ChatHistoryService.class), mapper, () -> null);

        ObjectNode state = mapper.createObjectNode();
        UUID serviceId = UUID.randomUUID();
        var detailCard = new AssistantArtifact(
                "d1", "SERVICE_DETAIL", "get_service_detail", "AVAILABLE",
                Map.of(
                        "serviceId", serviceId.toString(),
                        "name", "SUP Mỹ Khê",
                        "options", List.of(Map.of(
                                "id", "opt-1",
                                "slots", List.of(Map.of("id", "slot-1", "date", "2026-12-22"))))),
                List.of(), List.of(), List.of(), false);

        manager.rememberBookingCandidate(state, detailCard);
        assertThat(state.path("selectedBookingCandidate").path("slotId").asText()).isEqualTo("slot-1");
        assertThat(state.path("selectedBookingCandidate").path("serviceName").asText()).isEqualTo("SUP Mỹ Khê");

        String canonicalA = manager.canonicalJson("{\"b\":2,\"a\":{\"y\":1,\"x\":0}}");
        String canonicalB = manager.canonicalJson("{\"a\":{\"x\":0,\"y\":1},\"b\":2}");
        assertThat(canonicalA).isEqualTo(canonicalB);
    }

    @Test
    void routesKnownSlotUuidToWeatherSlotAndLeavesKnownServiceIntact() {
        AiEntityReferenceResolver resolver = mock(AiEntityReferenceResolver.class);
        UUID slotId = UUID.randomUUID();
        UUID serviceId = UUID.randomUUID();
        when(resolver.isKnownSlotUuid(slotId)).thenReturn(true);
        when(resolver.isKnownServiceUuid(slotId)).thenReturn(false);
        when(resolver.isKnownSlotUuid(serviceId)).thenReturn(false);
        when(resolver.isKnownServiceUuid(serviceId)).thenReturn(true);

        var manager = new CustomerConversationStateManager(
                mock(ChatHistoryService.class), mapper, () -> resolver);

        ToolCall slotCall = new ToolCall("t1", "get_service_detail", "{\"service_id\":\"" + slotId + "\"}");
        ToolCall rerouted = manager.maybeRouteSlotWeatherCall(slotCall);
        assertThat(rerouted.getName()).isEqualTo("ai_weather_slot");
        assertThat(rerouted.getArguments()).contains(slotId.toString());

        ToolCall serviceCall = new ToolCall("t2", "get_service_detail", "{\"service_id\":\"" + serviceId + "\"}");
        ToolCall unchanged = manager.maybeRouteSlotWeatherCall(serviceCall);
        assertThat(unchanged.getName()).isEqualTo("get_service_detail");
    }

    @Test
    void extractsDatesOnFirstTurnWhenSavedCriteriaIsNull() throws Exception {
        var manager = new CustomerConversationStateManager(
                mock(ChatHistoryService.class), mapper, () -> null);

        ObjectNode state = mapper.createObjectNode();
        var detailCall = new ToolCall("d1", "get_service_detail", "{\"service_id\":\"#SRV-CD0C7A8D\"}");

        String mergedJson = manager.mergeCriteria(detailCall, state, "Kiểm tra dịch vụ #SRV-CD0C7A8D ngày 25/01/2027");
        JsonNode mergedCriteria = mapper.readTree(mergedJson).path("criteria");

        assertThat(mergedCriteria.path("from").asText()).isEqualTo("2027-01-25");
        assertThat(mergedCriteria.path("to").asText()).isEqualTo("2027-01-25");
    }

    @Test
    void doesNotLeakLocationOrSlotTimesAcrossMultiServiceSearchCalls() throws Exception {
        var manager = new CustomerConversationStateManager(
                mock(ChatHistoryService.class), mapper, () -> null);

        String prompt = "Tôi muốn đặt cùng lúc 2 dịch vụ vào ngày 31/12/2026 cho 2 người: "
                + "Chèo SUP Mân Thái – Go N Chill (suất 05:00) và Kayak kết hợp trải nghiệm biển – DNOA (suất 08:00).";

        ObjectNode state = mapper.createObjectNode();
        state.putObject("criteria")
                .put("query", "Chèo SUP Mân Thái")
                .put("dayStart", "05:00")
                .put("dayEnd", "08:00")
                .put("partySize", 2);

        var secondCall = new ToolCall(
                "s2",
                "ai_smart_search",
                "{\"criteria\":{\"query\":\"Kayak kết hợp trải nghiệm biển DNOA\",\"from\":\"2026-12-31\",\"to\":\"2026-12-31\",\"partySize\":2}}");

        String mergedJson = manager.mergeCriteria(secondCall, state, prompt);
        JsonNode mergedCriteria = mapper.readTree(mergedJson).path("criteria");

        assertThat(mergedCriteria.path("query").asText()).isEqualTo("Kayak kết hợp trải nghiệm biển DNOA");
        assertThat(mergedCriteria.path("query").asText()).doesNotContain("man thai");
        assertThat(mergedCriteria.has("dayStart")).isFalse();
        assertThat(mergedCriteria.has("dayEnd")).isFalse();
        assertThat(mergedCriteria.path("partySize").asInt()).isEqualTo(2);
    }
}
