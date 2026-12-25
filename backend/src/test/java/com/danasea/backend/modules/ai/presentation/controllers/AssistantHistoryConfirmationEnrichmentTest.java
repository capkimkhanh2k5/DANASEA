package com.danasea.backend.modules.ai.presentation.controllers;

import com.danasea.backend.modules.ai.application.ports.ConfirmationOutcomePort;
import com.danasea.backend.modules.ai.application.ports.RateLimiterPort;
import com.danasea.backend.modules.ai.application.usecases.ChatUseCase;
import com.danasea.backend.modules.ai.application.usecases.ConfirmBookingUseCase;
import com.danasea.backend.modules.ai.domain.models.AiMessageRole;
import com.danasea.backend.modules.ai.domain.services.AssistantAuditLogService;
import com.danasea.backend.modules.ai.domain.services.ChatHistoryService;
import com.danasea.backend.modules.ai.infrastructure.persistence.entities.AiConversationJpaEntity;
import com.danasea.backend.modules.ai.infrastructure.persistence.entities.AiMessageJpaEntity;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiConversationRepository;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiMessageRepository;
import com.danasea.backend.modules.ai.presentation.dtos.MessageResponse;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class AssistantHistoryConfirmationEnrichmentTest {

    @Mock
    private JpaAiConversationRepository conversationRepository;

    @Mock
    private JpaAiMessageRepository messageRepository;

    @Mock
    private ChatUseCase chatUseCase;

    @Mock
    private ConfirmBookingUseCase confirmBookingUseCase;

    @Mock
    private AssistantAuditLogService auditLogService;

    @Mock
    private RateLimiterPort rateLimiter;

    @Mock
    private ConfirmationOutcomePort confirmationOutcomePort;

    private final ObjectMapper objectMapper = JsonMapper.builder().build();
    private AssistantController controller;
    private UUID userId;
    private UUID conversationId;

    @BeforeEach
    void setUp() {
        userId = UUID.randomUUID();
        conversationId = UUID.randomUUID();

        ChatHistoryService chatHistoryService = new ChatHistoryService(conversationRepository, messageRepository);
        controller = new AssistantController(
                chatHistoryService,
                chatUseCase,
                confirmBookingUseCase,
                auditLogService,
                rateLimiter,
                LocalizedMessageService.standalone()
        );
        controller.setConfirmationOutcomePort(confirmationOutcomePort);
        controller.setObjectMapper(objectMapper);

        AiConversationJpaEntity conv = new AiConversationJpaEntity();
        conv.setId(conversationId);
        conv.setUserId(userId);
        conv.setLocale("vi");
        conv.setStartedAt(OffsetDateTime.now());
        when(conversationRepository.findById(conversationId)).thenReturn(Optional.of(conv));

        var auth = new UsernamePasswordAuthenticationToken(
                userId.toString(),
                "n/a",
                List.of(new SimpleGrantedAuthority("ROLE_CUSTOMER"))
        );
        SecurityContext context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(auth);
        SecurityContextHolder.setContext(context);
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void historyEnrichesBookingConfirmationCardWithoutMutatingOriginalEntity() throws Exception {
        String bookingId = UUID.randomUUID().toString();
        String originalPayload = """
                {
                  "responseStatus": "ANSWERED",
                  "cards": [
                    {
                      "id": "tool-call-1",
                      "type": "BOOKING_CONFIRMATION",
                      "status": "CONFIRMATION_PENDING",
                      "facts": { "cardId": "card-1" },
                      "actions": [
                        { "type": "CONFIRM_BOOKING", "parameters": { "cardId": "card-1" } }
                      ]
                    }
                  ]
                }
                """;
        AiMessageJpaEntity original = assistantMessage(originalPayload);
        when(messageRepository.findVisibleByConversationIdOrderByCreatedAtDesc(eq(conversationId), any(PageRequest.class)))
                .thenReturn(List.of(original));
        when(confirmationOutcomePort.completedByConversation(conversationId, userId))
                .thenReturn(Map.of("card-1", Map.of(
                        "status", "success",
                        "cardId", "card-1",
                        "bookingId", bookingId,
                        "bookingStatus", "CONFIRMED",
                        "holdExpiresAt", "2026-12-06T07:00:00Z",
                        "totalAmount", 280000
                )));

        ResponseEntity<List<MessageResponse>> response = controller.getConversationHistory(conversationId, 20);

        assertThat(response.getStatusCode().is2xxSuccessful()).isTrue();
        List<MessageResponse> body = response.getBody();
        assertThat(body).hasSize(1);
        assertThat(body.get(0).responsePayload()).isNotEqualTo(original.getResponsePayload());
        assertThat(original.getResponsePayload()).doesNotContain("confirmationOutcome");

        JsonNode parsed = objectMapper.readTree(body.get(0).responsePayload());
        JsonNode outcomeNode = parsed.path("cards").get(0).path("confirmationOutcome");
        assertThat(outcomeNode.path("status").asText()).isEqualTo("success");
        assertThat(outcomeNode.path("bookingId").asText()).isEqualTo(bookingId);
        assertThat(outcomeNode.path("bookingStatus").asText()).isEqualTo("CONFIRMED");
        assertThat(outcomeNode.path("totalAmount").asInt()).isEqualTo(280000);
    }

    @Test
    void historyResolvesAlternativeNeededChainToFinalSuccessOutcome() throws Exception {
        String bookingId = UUID.randomUUID().toString();
        String payload = """
                {
                  "cards": [
                    {
                      "id": "tool-call-2",
                      "type": "BOOKING_CONFIRMATION",
                      "status": "CONFIRMATION_PENDING",
                      "facts": { "cardId": "card-1" }
                    }
                  ]
                }
                """;
        AiMessageJpaEntity original = assistantMessage(payload);
        when(messageRepository.findVisibleByConversationIdOrderByCreatedAtDesc(eq(conversationId), any(PageRequest.class)))
                .thenReturn(List.of(original));
        when(confirmationOutcomePort.completedByConversation(conversationId, userId))
                .thenReturn(Map.of(
                        "card-1", Map.of(
                                "status", "alternative_needed",
                                "oldCardId", "card-1",
                                "newCard", Map.of("id", "card-2")
                        ),
                        "card-2", Map.of(
                                "status", "success",
                                "cardId", "card-2",
                                "bookingId", bookingId,
                                "bookingStatus", "HOLD",
                                "totalAmount", 320000
                        )
                ));

        ResponseEntity<List<MessageResponse>> response = controller.getConversationHistory(conversationId, 20);
        JsonNode parsed = objectMapper.readTree(response.getBody().get(0).responsePayload());
        JsonNode outcomeNode = parsed.path("cards").get(0).path("confirmationOutcome");

        assertThat(outcomeNode.path("status").asText()).isEqualTo("success");
        assertThat(outcomeNode.path("cardId").asText()).isEqualTo("card-2");
        assertThat(outcomeNode.path("bookingId").asText()).isEqualTo(bookingId);
        assertThat(outcomeNode.path("bookingStatus").asText()).isEqualTo("HOLD");
    }

    @Test
    void historySkipsOutcomeLookupWhenNoBookingConfirmationCardExists() {
        String payload = """
                {
                  "cards": [
                    { "id": "c1", "type": "WEATHER", "status": "AVAILABLE", "facts": {} }
                  ]
                }
                """;
        AiMessageJpaEntity original = assistantMessage(payload);
        when(messageRepository.findVisibleByConversationIdOrderByCreatedAtDesc(eq(conversationId), any(PageRequest.class)))
                .thenReturn(List.of(original));

        ResponseEntity<List<MessageResponse>> response = controller.getConversationHistory(conversationId, 20);

        assertThat(response.getBody()).containsExactly(MessageResponse.from(original));
        verify(confirmationOutcomePort, never()).completedByConversation(any(), any());
    }

    @Test
    void historyFiltersOutToolAndIntermediateEmptyAssistantRows() {
        AiMessageJpaEntity userMsg = new AiMessageJpaEntity();
        userMsg.setId(UUID.randomUUID());
        userMsg.setConversationId(conversationId);
        userMsg.setRole(AiMessageRole.USER);
        userMsg.setContent("Đề xuất hoạt động ngày 2/1/2027");
        userMsg.setCreatedAt(OffsetDateTime.now());

        AiMessageJpaEntity intermediateToolCallMsg = new AiMessageJpaEntity();
        intermediateToolCallMsg.setId(UUID.randomUUID());
        intermediateToolCallMsg.setConversationId(conversationId);
        intermediateToolCallMsg.setRole(AiMessageRole.ASSISTANT);
        intermediateToolCallMsg.setContent(null);
        intermediateToolCallMsg.setToolCalls("[{\"id\":\"call_1\",\"name\":\"ai_smart_search\"}]");
        intermediateToolCallMsg.setCreatedAt(OffsetDateTime.now());

        AiMessageJpaEntity blankAssistantMsg = new AiMessageJpaEntity();
        blankAssistantMsg.setId(UUID.randomUUID());
        blankAssistantMsg.setConversationId(conversationId);
        blankAssistantMsg.setRole(AiMessageRole.ASSISTANT);
        blankAssistantMsg.setContent("   ");
        blankAssistantMsg.setCreatedAt(OffsetDateTime.now());

        AiMessageJpaEntity toolMsg = new AiMessageJpaEntity();
        toolMsg.setId(UUID.randomUUID());
        toolMsg.setConversationId(conversationId);
        toolMsg.setRole(AiMessageRole.TOOL);
        toolMsg.setContent("{\"status\":\"AVAILABLE\"}");
        toolMsg.setCreatedAt(OffsetDateTime.now());

        AiMessageJpaEntity blankPayloadAssistant = new AiMessageJpaEntity();
        blankPayloadAssistant.setId(UUID.randomUUID());
        blankPayloadAssistant.setConversationId(conversationId);
        blankPayloadAssistant.setRole(AiMessageRole.ASSISTANT);
        blankPayloadAssistant.setContent("   ");
        blankPayloadAssistant.setResponsePayload("{\"responseStatus\":\"ANSWERED\",\"cards\":[]}");
        blankPayloadAssistant.setCreatedAt(OffsetDateTime.now());

        AiMessageJpaEntity emptyArrayToolCallsMsg = new AiMessageJpaEntity();
        emptyArrayToolCallsMsg.setId(UUID.randomUUID());
        emptyArrayToolCallsMsg.setConversationId(conversationId);
        emptyArrayToolCallsMsg.setRole(AiMessageRole.ASSISTANT);
        emptyArrayToolCallsMsg.setContent("Xin chào! Tôi có thể hỗ trợ gì cho bạn?");
        emptyArrayToolCallsMsg.setToolCalls("[]");
        emptyArrayToolCallsMsg.setCreatedAt(OffsetDateTime.now());

        AiMessageJpaEntity cardOnlyAssistant = new AiMessageJpaEntity();
        cardOnlyAssistant.setId(UUID.randomUUID());
        cardOnlyAssistant.setConversationId(conversationId);
        cardOnlyAssistant.setRole(AiMessageRole.ASSISTANT);
        cardOnlyAssistant.setContent("");
        cardOnlyAssistant.setResponsePayload("{\"cards\":[{\"id\":\"c1\",\"type\":\"SERVICE_LIST\"}]}");
        cardOnlyAssistant.setCreatedAt(OffsetDateTime.now());

        AiMessageJpaEntity realAssistant = assistantMessage("{\"cards\":[]}");

        when(messageRepository.findVisibleByConversationIdOrderByCreatedAtDesc(eq(conversationId), any(PageRequest.class)))
                .thenReturn(List.of(realAssistant, cardOnlyAssistant, emptyArrayToolCallsMsg, blankPayloadAssistant, toolMsg, blankAssistantMsg, intermediateToolCallMsg, userMsg));

        ResponseEntity<List<MessageResponse>> response = controller.getConversationHistory(conversationId, 20);

        assertThat(response.getStatusCode().is2xxSuccessful()).isTrue();
        assertThat(response.getBody()).containsExactly(
                MessageResponse.from(realAssistant),
                MessageResponse.from(cardOnlyAssistant),
                MessageResponse.from(emptyArrayToolCallsMsg),
                MessageResponse.from(userMsg));
    }

    private AiMessageJpaEntity assistantMessage(String payload) {
        AiMessageJpaEntity msg = new AiMessageJpaEntity();
        msg.setId(UUID.randomUUID());
        msg.setConversationId(conversationId);
        msg.setRole(AiMessageRole.ASSISTANT);
        msg.setContent("Thẻ giữ chỗ của bạn");
        msg.setResponsePayload(payload);
        msg.setCreatedAt(OffsetDateTime.now());
        msg.setUpdatedAt(OffsetDateTime.now());
        return msg;
    }
}
