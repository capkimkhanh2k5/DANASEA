package com.danasea.backend.modules.ai.presentation.controllers;

import java.util.List;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.i18n.LocaleContextHolder;
import org.springframework.http.HttpStatus;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.danasea.backend.modules.ai.application.ports.ConfirmationOutcomePort;
import com.danasea.backend.modules.ai.application.ports.RateLimiterPort;
import com.danasea.backend.modules.ai.application.usecases.ChatUseCase;
import com.danasea.backend.modules.ai.application.usecases.ChatIdempotencyService;
import com.danasea.backend.modules.ai.application.usecases.ConfirmBookingUseCase;
import com.danasea.backend.modules.ai.domain.TrustTier;
import com.danasea.backend.modules.ai.domain.exceptions.AiConversationLocaleMismatchException;
import com.danasea.backend.modules.ai.domain.models.AiMessageRole;
import com.danasea.backend.modules.ai.domain.services.AssistantAuditLogService;
import com.danasea.backend.modules.ai.domain.services.ChatHistoryService;
import com.danasea.backend.modules.ai.domain.services.SensitiveIdentitySanitizer;
import com.danasea.backend.modules.ai.infrastructure.persistence.entities.AiConversationJpaEntity;
import com.danasea.backend.modules.ai.infrastructure.persistence.entities.AiMessageJpaEntity;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiConversationRepository;
import com.danasea.backend.modules.ai.presentation.dtos.ChatRequest;
import com.danasea.backend.security.infrastructure.SecurityUtils;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import com.danasea.backend.shared.presentation.ErrorResponse;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

@RestController
@RequestMapping("/api/assistant")
@RequiredArgsConstructor
public class AssistantController {

    private static final String DEFAULT_CLIENT_IP = "127.0.0.1";
    private static final String DEFAULT_SESSION_PREFIX = "session-";
    public static final int GUEST_FREE_MESSAGE_LIMIT = 5;

    private final ChatHistoryService chatHistoryService;
    private final ChatUseCase chatUseCase;
    private final ConfirmBookingUseCase confirmBookingUseCase;
    private final AssistantAuditLogService auditLogService;
    private final JpaAiConversationRepository conversationRepository;
    private final RateLimiterPort rateLimiter;
    private final LocalizedMessageService messages;
    private ChatIdempotencyService chatIdempotency;
    private ConfirmationOutcomePort confirmationOutcomePort;
    private ObjectMapper objectMapper;

    @Autowired
    public void setChatIdempotencyService(ChatIdempotencyService service) { this.chatIdempotency = service; }

    @Autowired(required = false)
    public void setConfirmationOutcomePort(ConfirmationOutcomePort confirmationOutcomePort) {
        this.confirmationOutcomePort = confirmationOutcomePort;
    }

    @Autowired(required = false)
    public void setObjectMapper(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    @PostMapping("/chat")
    public ResponseEntity<?> chat(@Valid @RequestBody ChatRequest request, HttpServletRequest httpRequest) {
        String clientIp = extractClientIp(httpRequest);
        Optional<UUID> currentUserIdOpt = SecurityUtils.getCurrentUserId();
        UUID userId = currentUserIdOpt.orElse(null);
        String userIdStr = userId != null ? userId.toString() : null;
        TrustTier tier = userId != null ? TrustTier.VERIFIED : TrustTier.UNVERIFIED;
        SupportedLanguage language = SupportedLanguage
                .fromTag(LocaleContextHolder.getLocale().toLanguageTag())
                .orElse(SupportedLanguage.VI);

        // Enforce rate limiting prior to calling chatUseCase
        if (!rateLimiter.isAllowed(userIdStr, clientIp, tier)) {
            return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                    .body(new ErrorResponse("RATE_LIMIT_EXCEEDED", messages.get("ai.rate_limit", language)));
        }

        String key = httpRequest == null ? null : httpRequest.getHeader("Idempotency-Key");
        ChatIdempotencyService.Claim claim = (userId == null || key == null || chatIdempotency == null) ? null
                : chatIdempotency.begin(userId, key, request.conversationId(), request.message(), language);
        if (claim != null && claim.replay()) return ResponseEntity.ok(claim.response());
        try {
            AiConversationJpaEntity conversation = chatHistoryService
                    .getOrCreateConversation(request.conversationId(), userId, language);
            SupportedLanguage conversationLanguage = SupportedLanguage
                    .fromTag(conversation.getLocale()).orElse(SupportedLanguage.VI);
            if (conversationLanguage != language) throw new AiConversationLocaleMismatchException();
            UUID conversationId = conversation.getId();
            long priorGuestTurns = 0;
            if (userId == null) {
                priorGuestTurns = chatHistoryService.countUserMessages(conversationId);
                if (priorGuestTurns >= GUEST_FREE_MESSAGE_LIMIT) {
                    return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                            .body(new ErrorResponse("GUEST_CHAT_LIMIT_REACHED",
                                    messages.get("ai.guest.limit_reached", conversationLanguage)));
                }
            }
            String sanitizedTitle = SensitiveIdentitySanitizer.sanitizeTitle(request.message());
            String sanitizedAuditMessage = SensitiveIdentitySanitizer.sanitizeForStorage(request.message());
            chatHistoryService.autoGenerateTitleIfEmpty(conversationId, sanitizedTitle);
            if (chatIdempotency != null && claim != null) chatIdempotency.bind(claim, conversationId);
            var response = chatUseCase.processMessage(conversationId, request.message(), conversationLanguage,
                    userId, request.contextType(), request.contextId());
            auditLogService.logChatAction(conversationId, userId, sanitizedAuditMessage, response.getContent(), response.getKeyMasked());
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("status", "success"); body.put("conversationId", conversationId.toString());
            body.put("message", response.getContent() == null ? "" : response.getContent());
            body.put("responseStatus", response.getResponseStatus()); body.put("cards", response.getCards());
            body.put("sources", response.getCards().stream().flatMap(card -> card.sources().stream()).toList());
            body.put("actions", response.getCards().stream().flatMap(card -> card.actions().stream()).toList());
            body.put("requiredInputs", response.getRequiredInputs()); body.put("context", response.getConversationContext());
            body.put("generatedTextVerified", false);
            if (userId == null) {
                int remaining = Math.max(0, GUEST_FREE_MESSAGE_LIMIT - (int) (priorGuestTurns + 1));
                body.put("guestRemainingTurns", remaining);
                body.put("guestLimit", GUEST_FREE_MESSAGE_LIMIT);
            }
            if (chatIdempotency != null && claim != null) chatIdempotency.complete(claim, body);
            return ResponseEntity.ok(body);
        } catch (RuntimeException exception) {
            if (chatIdempotency != null && claim != null) chatIdempotency.fail(claim);
            throw exception;
        }
    }

    private String extractClientIp(HttpServletRequest request) {
        if (request == null) {
            return DEFAULT_CLIENT_IP;
        }
        return request.getRemoteAddr() != null ? request.getRemoteAddr() : DEFAULT_CLIENT_IP;
    }

    @PostMapping("/conversations/{id}/confirm")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<?> confirmBooking(
            @PathVariable UUID id,
            @RequestBody Map<String, Object> request) {
        String cardId = (String) request.get("cardId");

        UUID userId = SecurityUtils.getCurrentUserId().orElseThrow(() -> new IllegalStateException("User not authenticated"));
        var conversationOpt = chatHistoryService.getConversationForUser(id, userId);
        if (conversationOpt.isEmpty()) {
            return ResponseEntity.notFound().build();
        }

        String sessionId = request.getOrDefault("sessionId", DEFAULT_SESSION_PREFIX + userId).toString();

        Map<String, Object> result = confirmBookingUseCase.execute(cardId, userId, sessionId, id);
        
        // Log confirmation action as tool call/chat action
        auditLogService.logToolCall(id, userId, "confirm_booking",
                "cardId=" + cardId,
                result.toString());

        return ResponseEntity.ok(result);
    }

    @PostMapping("/conversations/{id}/claim")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<AiConversationJpaEntity> claimGuestConversation(@PathVariable UUID id) {
        UUID userId = SecurityUtils.getCurrentUserId().orElseThrow(() -> new IllegalStateException("User not authenticated"));
        return chatHistoryService.claimGuestConversation(id, userId)
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }

    @GetMapping("/conversations/{id}")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<AiConversationJpaEntity> getConversation(@PathVariable UUID id) {
        UUID userId = SecurityUtils.getCurrentUserId().orElseThrow(() -> new IllegalStateException("User not authenticated"));
        return chatHistoryService.getConversationForUser(id, userId)
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }

    @GetMapping("/conversations/{id}/history")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<List<AiMessageJpaEntity>> getConversationHistory(
            @PathVariable UUID id,
            @RequestParam(defaultValue = "20") int limit) {
        UUID userId = SecurityUtils.getCurrentUserId().orElseThrow(() -> new IllegalStateException("User not authenticated"));
        return chatHistoryService.getRecentMessagesForUser(id, userId, limit)
                .map(historyMessages -> enrichBookingConfirmationOutcomes(id, userId, historyMessages))
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }

    private List<AiMessageJpaEntity> enrichBookingConfirmationOutcomes(
            UUID conversationId,
            UUID userId,
            List<AiMessageJpaEntity> historyMessages) {
        if (confirmationOutcomePort == null || objectMapper == null || historyMessages.isEmpty()) {
            return historyMessages;
        }
        boolean hasBookingConfirmation = historyMessages.stream().anyMatch(m ->
                m != null
                        && m.getRole() == AiMessageRole.ASSISTANT
                        && m.getResponsePayload() != null
                        && m.getResponsePayload().contains("BOOKING_CONFIRMATION"));
        if (!hasBookingConfirmation) {
            return historyMessages;
        }
        Map<String, Map<String, Object>> outcomes = confirmationOutcomePort.completedByConversation(conversationId, userId);
        if (outcomes == null || outcomes.isEmpty()) {
            return historyMessages;
        }
        return historyMessages.stream()
                .map(message -> enrichMessageWithOutcomes(message, outcomes))
                .toList();
    }

    private AiMessageJpaEntity enrichMessageWithOutcomes(
            AiMessageJpaEntity message,
            Map<String, Map<String, Object>> outcomes) {
        if (message == null
                || message.getRole() != AiMessageRole.ASSISTANT
                || message.getResponsePayload() == null
                || !message.getResponsePayload().contains("BOOKING_CONFIRMATION")) {
            return message;
        }
        try {
            JsonNode root = objectMapper.readTree(message.getResponsePayload());
            if (!(root instanceof ObjectNode rootObject) || !(rootObject.get("cards") instanceof ArrayNode cards)) {
                return message;
            }
            boolean modified = false;
            for (JsonNode cardNode : cards) {
                if (!(cardNode instanceof ObjectNode cardObject)) continue;
                if (!"BOOKING_CONFIRMATION".equals(cardObject.path("type").asText(""))) continue;
                String cardId = extractCardId(cardObject);
                if (cardId.isBlank()) continue;
                Map<String, Object> resolved = resolveFinalOutcome(cardId, outcomes);
                if (resolved != null) {
                    cardObject.set("confirmationOutcome", objectMapper.valueToTree(resolved));
                    modified = true;
                }
            }
            if (!modified) {
                return message;
            }
            AiMessageJpaEntity copy = new AiMessageJpaEntity();
            copy.setId(message.getId());
            copy.setConversationId(message.getConversationId());
            copy.setRole(message.getRole());
            copy.setContent(message.getContent());
            copy.setToolCalls(message.getToolCalls());
            copy.setCreatedAt(message.getCreatedAt());
            copy.setUpdatedAt(message.getUpdatedAt());
            copy.markNotNew();
            copy.setResponsePayload(objectMapper.writeValueAsString(rootObject));
            return copy;
        } catch (Exception ignored) {
            return message;
        }
    }

    private String extractCardId(ObjectNode cardObject) {
        String cardId = cardObject.path("facts").path("cardId").asText("");
        if (!cardId.isBlank()) return cardId;
        if (cardObject.get("actions") instanceof ArrayNode actions) {
            for (JsonNode action : actions) {
                if ("CONFIRM_BOOKING".equals(action.path("type").asText(""))) {
                    String paramCardId = action.path("parameters").path("cardId").asText("");
                    if (!paramCardId.isBlank()) return paramCardId;
                }
            }
        }
        return "";
    }

    private Map<String, Object> resolveFinalOutcome(String initialCardId, Map<String, Map<String, Object>> outcomes) {
        String currentId = initialCardId;
        Map<String, Object> latest = null;
        for (int depth = 0; depth < 3 && currentId != null && !currentId.isBlank(); depth++) {
            Map<String, Object> candidate = outcomes.get(currentId);
            if (candidate == null) break;
            latest = candidate;
            if (!"alternative_needed".equals(candidate.get("status"))) break;
            Object newCardObj = candidate.get("newCard");
            if (!(newCardObj instanceof Map<?, ?> newCardMap)) break;
            Object nextId = newCardMap.get("id");
            if (nextId == null) break;
            String nextIdStr = nextId.toString();
            if (nextIdStr.isBlank() || nextIdStr.equals(currentId)) break;
            currentId = nextIdStr;
        }
        return latest;
    }
    public record UpdateConversationMetaRequest(String title, Boolean pinned, Boolean archived) {}

    @GetMapping("/conversations")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<List<AiConversationJpaEntity>> listConversations(
            @RequestParam(required = false) Boolean archived,
            @RequestParam(defaultValue = "30") int limit) {
        UUID userId = SecurityUtils.getCurrentUserId().orElseThrow(() -> new IllegalStateException("User not authenticated"));
        return ResponseEntity.ok(chatHistoryService.listConversationsForUser(userId, archived, limit));
    }

    @PatchMapping("/conversations/{id}")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<AiConversationJpaEntity> updateConversationMeta(
            @PathVariable UUID id,
            @RequestBody UpdateConversationMetaRequest request) {
        UUID userId = SecurityUtils.getCurrentUserId().orElseThrow(() -> new IllegalStateException("User not authenticated"));
        String title = request != null ? request.title() : null;
        Boolean pinned = request != null ? request.pinned() : null;
        Boolean archived = request != null ? request.archived() : null;
        return ResponseEntity.ok(chatHistoryService.updateConversationMeta(id, userId, title, pinned, archived));
    }

    @DeleteMapping("/conversations/{id}")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<Void> deleteConversation(@PathVariable UUID id) {
        UUID userId = SecurityUtils.getCurrentUserId().orElseThrow(() -> new IllegalStateException("User not authenticated"));
        chatHistoryService.softDeleteConversation(id, userId);
        return ResponseEntity.noContent().build();
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ErrorResponse> invalidChatBody(HttpMessageNotReadableException exception) {
        return ResponseEntity.badRequest().body(new ErrorResponse("INVALID_INPUT", messages.get("error.invalid_input")));
    }

}
