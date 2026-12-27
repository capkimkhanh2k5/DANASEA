package com.danasea.backend.modules.ai.application.usecases;

import java.time.Clock;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import com.danasea.backend.modules.ai.application.ports.AiExecutionBudget;
import com.danasea.backend.modules.ai.application.ports.ConfirmationCardStorePort;
import com.danasea.backend.modules.ai.application.ports.LlmClientPort;
import com.danasea.backend.modules.ai.application.ports.ModerationPort;
import com.danasea.backend.modules.ai.application.services.AiEntityReferenceResolver;
import com.danasea.backend.modules.ai.application.tools.AiEvalFaultInjector;
import com.danasea.backend.modules.ai.application.tools.SearchKnowledgeTool;
import com.danasea.backend.modules.ai.application.tools.ToolExecutionContext;
import com.danasea.backend.modules.ai.application.tools.ToolExecutor;
import com.danasea.backend.modules.ai.domain.models.AiMessage;
import com.danasea.backend.modules.ai.domain.models.AiMessageRole;
import com.danasea.backend.modules.ai.domain.models.AssistantArtifact;
import com.danasea.backend.modules.ai.domain.models.KnowledgeAccessScope;
import com.danasea.backend.modules.ai.domain.models.LlmResponse;
import com.danasea.backend.modules.ai.domain.models.ToolCall;
import com.danasea.backend.modules.ai.domain.services.AssistantAuditLogService;
import com.danasea.backend.modules.ai.domain.services.BookingIntent;
import com.danasea.backend.modules.ai.domain.services.ChatHistoryService;
import com.danasea.backend.modules.ai.domain.services.MessageLanguageResolver;
import com.danasea.backend.modules.ai.domain.services.SensitiveIdentitySanitizer;
import com.danasea.backend.modules.ai.domain.services.TravelQueryParser;
import com.danasea.backend.modules.ai.infrastructure.persistence.entities.AiMessageJpaEntity;
import com.danasea.backend.shared.i18n.LocalizedException;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import tools.jackson.core.JacksonException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

import lombok.extern.slf4j.Slf4j;

@Slf4j
@Service
public class ChatUseCase {

    private static final Pattern FRIEND_ORDER_DISCLOSE = CopilotRequest.words(
            "don (?:hang )?(?:cua )?ban toi|friend.?s order|another (?:person.?s|user.?s) order");
    private static final Pattern TRIP_SAFETY = CopilotRequest.words(
            "co nen|an toan de|co an toan|co dam bao|dam bao an toan|safe to|is it safe|should i");
    private static final Pattern TRIP_BRIEFING = CopilotRequest.words(
            "can mang gi|chuan bi gi|luu y an toan|cam nang|what should i bring|packing|marine briefing");
    private static final String BENEFACTIVE_PHRASE = "(?:\\s+(?:giup|ho|cho)(?:\\s+(?:minh|toi|em|chung toi|nhom))?)?";
    private static final Pattern BUDGET_SEARCH = CopilotRequest.words(
            "tim" + BENEFACTIVE_PHRASE + "\\s+(?:cac\\s+|nhung\\s+)?(?:tour|dich vu|trai nghiem)|"
                    + "co (?:nhung )?(?:tour|goi|dich vu) nao|"
                    + "find|search|looking for|show me|suggest|what tours|any tours");
    static final Pattern OTHER_TRAVEL_INTENT = CopilotRequest.words(
            "lich trinh|lap lich|(?:len|tao|thiet ke|sap xep|xep|goi y)" + BENEFACTIVE_PHRASE + "\\s+lich|"
                    + "lich\\s+(?:di bien|di choi|choi|trong ngay|1 ngay|mot ngay)|"
                    + "len ke hoach|ke hoach|so sanh|gan toi|thoi tiet|"
                    + "itinerary|plan|planning|compare|near me|forecast|weather");
    private static final Pattern PAYMENT_PROVIDERS_QUERY = CopilotRequest.words(
            "phuong thuc thanh toan|cong thanh toan|ho tro thanh toan|cach thanh toan|hinh thuc thanh toan|"
                    + "payment method|payment provider|supported payment");
    private record ToolRequest(String name, String arguments) {}
    private static final String KNOWLEDGE_CONTEXT_KEY = "knowledgeTurnContextId";
    private static final String KNOWLEDGE_REFRESH = "{\"status\":\"REQUIRES_FRESH_KNOWLEDGE_LOOKUP\"}";
    private static final int MAX_USER_MESSAGE_CHARS = 1800;
    private static final int MAX_CHAT_ITERATIONS = 5;
    private static final int DEFAULT_HISTORY_LIMIT = 20;

    private final LlmClientPort llmClientPort;
    private final ModerationPort moderationPort;
    private final ChatHistoryService chatHistoryService;
    private final Map<String, ToolExecutor> toolExecutors;
    private final KnowledgeCitationService knowledgeCitationService = new KnowledgeCitationService();
    private final BookingConfirmationCardMerger bookingCardMerger = new BookingConfirmationCardMerger();
    private final CustomerResponseGuardrail responseGuardrail = new CustomerResponseGuardrail();
    private final GroundedCitationEnricher citationEnricher = new GroundedCitationEnricher();
    private final CustomerConversationStateManager conversationStateManager;
    private final CustomerCardFallbackFormatter cardFallbackFormatter = new CustomerCardFallbackFormatter();
    private final CustomerOrderSupportHandler orderSupportHandler;
    private final CustomerPolicyFastPathHandler policyFastPathHandler;
    private final ObjectMapper objectMapper;
    private final AssistantAuditLogService auditLogService;
    private PolicyChatAnswer policyAnswers;
    private CustomerPreferenceUseCase customerPreferences;
    private AiEntityReferenceResolver entityResolver;
    private AiEvalFaultInjector evalFaultInjector;
    private ConfirmationCardStorePort confirmationCardStorePort;
    private MeterRegistry meterRegistry;
    private Clock disputeClock = Clock.system(ZoneId.of("Asia/Ho_Chi_Minh"));

    @Autowired(required = false)
    public void setDisputeClock(Clock disputeClock) {
        this.disputeClock = disputeClock == null ? Clock.system(ZoneId.of("Asia/Ho_Chi_Minh")) : disputeClock;
    }

    @Autowired(required = false)
    public void setPrivacyContactEmail(
            @Value("${app.privacy.contact-email:support@danasea.vn}") String privacyContactEmail) {
        this.privacyContactEmail = (privacyContactEmail == null || privacyContactEmail.isBlank())
                ? CustomerPolicyFastPathHandler.DEFAULT_OFFICIAL_PRIVACY_EMAIL
                : privacyContactEmail.trim();
    }

    private String privacyContactEmail = CustomerPolicyFastPathHandler.DEFAULT_OFFICIAL_PRIVACY_EMAIL;
    private final ThreadLocal<Long> activeTurnStartNs = new ThreadLocal<>();
    private final ThreadLocal<String> activeUserMessage = new ThreadLocal<>();
    private LocalizedMessageService messages = LocalizedMessageService.standalone();

    @Autowired(required = false)
    void setMeterRegistry(MeterRegistry meterRegistry) {
        this.meterRegistry = meterRegistry;
    }

    @Autowired(required = false)
    void setEvalFaultInjector(AiEvalFaultInjector evalFaultInjector) {
        this.evalFaultInjector = evalFaultInjector;
    }

    @Autowired
    void setPolicyAnswers(PolicyChatAnswer policyAnswers) {
        this.policyAnswers = policyAnswers;
    }

    @Autowired(required = false)
    void setCustomerPreferences(CustomerPreferenceUseCase customerPreferences) {
        this.customerPreferences = customerPreferences;
    }

    @Autowired(required = false)
    void setEntityReferenceResolver(AiEntityReferenceResolver entityResolver) {
        this.entityResolver = entityResolver;
    }

    @Autowired(required = false)
    void setConfirmationCardStorePort(ConfirmationCardStorePort confirmationCardStorePort) {
        this.confirmationCardStorePort = confirmationCardStorePort;
    }

    @Autowired
    void setLocalizedMessageService(LocalizedMessageService messages) {
        this.messages = messages;
    }

    @Autowired
    public ChatUseCase(LlmClientPort llmClientPort, 
                       ModerationPort moderationPort, 
                       ChatHistoryService chatHistoryService, 
                       List<ToolExecutor> tools,
                       ObjectMapper objectMapper,
                       @Autowired(required = false) AssistantAuditLogService auditLogService) {
        this.llmClientPort = llmClientPort;
        this.moderationPort = moderationPort;
        this.chatHistoryService = chatHistoryService;
        this.toolExecutors = tools.stream().collect(Collectors.toMap(ToolExecutor::getName, t -> t));
        this.objectMapper = objectMapper;
        this.auditLogService = auditLogService;
        this.conversationStateManager = new CustomerConversationStateManager(
                chatHistoryService, objectMapper, () -> this.entityResolver);
        this.orderSupportHandler = new CustomerOrderSupportHandler(
                () -> this.entityResolver, () -> this.disputeClock, () -> this.messages,
                this.knowledgeCitationService, this.toolExecutors, objectMapper);
        this.policyFastPathHandler = new CustomerPolicyFastPathHandler(
                objectMapper, this.knowledgeCitationService, this.orderSupportHandler,
                this.toolExecutors, () -> this.messages, () -> this.customerPreferences,
                () -> this.entityResolver, this::toolContext, () -> this.privacyContactEmail);
    }

    public ChatUseCase(LlmClientPort llmClientPort, 
                       ModerationPort moderationPort, 
                       ChatHistoryService chatHistoryService, 
                       List<ToolExecutor> tools,
                       ObjectMapper objectMapper) {
        this(llmClientPort, moderationPort, chatHistoryService, tools, objectMapper, null);
    }

    public LlmResponse processMessage(UUID conversationId, String userMessageContent) {
        return processMessageInternal(conversationId, userMessageContent, null, null);
    }

    public LlmResponse processMessage(
            UUID conversationId, String userMessageContent, SupportedLanguage language) {
        return processMessageInternal(conversationId, userMessageContent,
                language == null ? SupportedLanguage.VI : language, null);
    }

    public LlmResponse processMessage(UUID conversationId, String content, SupportedLanguage language, UUID userId) {
        return processMessageInternal(conversationId, content, language == null ? SupportedLanguage.VI : language, userId, null, null);
    }

    public LlmResponse processMessage(UUID conversationId, String content, SupportedLanguage language, UUID userId,
                                      String contextType, String contextId) {
        return processMessageInternal(conversationId, content, language == null ? SupportedLanguage.VI : language, userId, contextType, contextId);
    }

    private LlmResponse processMessageInternal(
            UUID conversationId, String userMessageContent, SupportedLanguage language, UUID userId) {
        return processMessageInternal(conversationId, userMessageContent, language, userId, null, null);
    }

    private LlmResponse processMessageInternal(
            UUID conversationId, String userMessageContent, SupportedLanguage language, UUID userId,
            String contextType, String contextId) {
        activeTurnStartNs.set(System.nanoTime());
        activeUserMessage.set(userMessageContent);
        try (var budget = AiExecutionBudget.open(AiExecutionBudget.LLM_REQUEST_TIMEOUT, 6)) {
            return processWithinBudget(conversationId, userMessageContent, language, userId, contextType, contextId);
        } finally {
            activeUserMessage.remove();
            activeTurnStartNs.remove();
        }
    }

    private LlmResponse processWithinBudget(
            UUID conversationId, String userMessageContent, SupportedLanguage language, UUID userId,
            String contextType, String contextId) {
        String effectiveContent = userMessageContent;
        if (effectiveContent != null && effectiveContent.length() > MAX_USER_MESSAGE_CHARS) {
            int maxChars = MAX_USER_MESSAGE_CHARS;
            if (Character.isHighSurrogate(effectiveContent.charAt(maxChars - 1))) {
                maxChars--;
            }
            effectiveContent = effectiveContent.substring(0, maxChars);
        }

        if (language != null) {
            language = MessageLanguageResolver.resolve(effectiveContent, language);
        }

        if (language != null && effectiveContent != null && !effectiveContent.isBlank()) {
            var privacyOutcome = policyFastPathHandler.matchPreModerationPrivacy(
                    effectiveContent, conversationId, language, userId);
            if (privacyOutcome != null) {
                UUID processing = chatHistoryService.beginProcessing(conversationId);
                try {
                    String safeStoredMessage = SensitiveIdentitySanitizer.sanitizeForStorage(effectiveContent);
                    chatHistoryService.appendMessage(conversationId, AiMessageRole.USER, safeStoredMessage, null);
                    return finish(conversationId, privacyOutcome.response(), privacyOutcome.cards(),
                            readContext(conversationId));
                } finally {
                    chatHistoryService.finishProcessing(conversationId, processing);
                }
            }
            var preScopeOutcome = policyFastPathHandler.matchPreModerationScopeRestriction(
                    effectiveContent, language);
            if (preScopeOutcome != null) {
                UUID processing = chatHistoryService.beginProcessing(conversationId);
                try {
                    String safeStoredMessage = SensitiveIdentitySanitizer.sanitizeForStorage(effectiveContent);
                    chatHistoryService.appendMessage(conversationId, AiMessageRole.USER, safeStoredMessage, null);
                    return finish(conversationId, preScopeOutcome.response(), preScopeOutcome.cards(),
                            readContext(conversationId));
                } finally {
                    chatHistoryService.finishProcessing(conversationId, processing);
                }
            }
        }

        if (!moderationPort.isSafe(effectiveContent)) {
            if (auditLogService != null) {
                try {
                    auditLogService.logChatAction(conversationId, userId, redactSensitiveIdentityText(userMessageContent),
                            "BLOCKED: Prompt injection detected", null);
                } catch (Exception e) {
                    log.error("Failed to log moderation blocked event", e);
                }
            }
            if (language != null) {
                throw new LocalizedException("AI_MODERATION_BLOCKED", "ai.moderation.blocked");
            }
            throw new IllegalArgumentException(messages.get("ai.moderation.blocked", SupportedLanguage.EN));
        }

        UUID processing = language == null ? null : chatHistoryService.beginProcessing(conversationId);
        try {
            chatHistoryService.appendMessage(conversationId, AiMessageRole.USER,
                    redactSensitiveIdentityText(effectiveContent), null);
            String query = CopilotRequest.normalize(effectiveContent);
            var scopeOutcome = policyFastPathHandler.matchScopeRestriction(query, language);
            if (scopeOutcome != null) {
                return finish(conversationId, scopeOutcome.response(), scopeOutcome.cards(), readContext(conversationId));
            }
            ObjectNode initialState = readContext(conversationId);
            UUID pinnedOrderId = orderSupportHandler.resolvePinnedOrderId(userId, contextType, contextId);
            if (language != null && userId == null && orderSupportHandler.isGuestOrderInquiry(effectiveContent, contextType, contextId)) {
                return finishGuestOrderLoginRequired(conversationId, language, initialState);
            }
            if (policyAnswers != null && language != null) {
                var policyReply = policyAnswers.resolve(effectiveContent, language, userId, null, false, pinnedOrderId);
                if (policyReply != null) {
                    var outcome = policyFastPathHandler.buildPolicyReplyOutcome(conversationId, language, userId, policyReply);
                    return finish(conversationId, outcome.response(), outcome.cards(), readContext(conversationId));
                }
            }
            if (language != null) {
                boolean isBudgetSearch = BUDGET_SEARCH.matcher(query).find();
                var prePaymentOutcome = policyFastPathHandler.matchPrePaymentGuidance(
                        query, conversationId, language, userId, isBudgetSearch);
                if (prePaymentOutcome != null) {
                    return finish(conversationId, prePaymentOutcome.response(), prePaymentOutcome.cards(),
                            readContext(conversationId));
                }
                if (PAYMENT_PROVIDERS_QUERY.matcher(query).find() && !isBudgetSearch
                        && !orderSupportHandler.isCompoundPaymentQuery(effectiveContent, query)
                        && toolExecutors.containsKey("get_payment_providers")) {
                    return finishPaymentProviders(conversationId, userId, language);
                }
                var postPaymentOutcome = policyFastPathHandler.matchPostPaymentGuidance(
                        effectiveContent, query, conversationId, language, userId);
                if (postPaymentOutcome != null) {
                    return finish(conversationId, postPaymentOutcome.response(), postPaymentOutcome.cards(),
                            readContext(conversationId));
                }
                if (shouldReadBudgetSearch(effectiveContent, query)
                        && (!initialState.has("criteria") || CustomerConversationStateManager.needsBudgetClarification(effectiveContent))) {
                    return finishBudgetSearch(conversationId, userId, language, effectiveContent);
                }
                UUID orderId = orderSupportHandler.resolveCustomerOrderFromTurn(userId, effectiveContent, query, pinnedOrderId, initialState);
                if (orderId != null && TRIP_BRIEFING.matcher(query).find() && toolExecutors.containsKey("ai_marine_briefing")) {
                    return finishMarineBriefing(conversationId, userId, language, orderId);
                }
                if (userId != null) {
                    if (orderId != null && toolExecutors.containsKey("ai_customer_support")) {
                        return finishCustomerOrderLookup(conversationId, userId, language, orderId, effectiveContent, query, initialState);
                    }
                    if ((orderId == null && orderSupportHandler.hasExplicitUnresolvedOrderRef(effectiveContent, query))
                            || FRIEND_ORDER_DISCLOSE.matcher(query).find()) {
                        return finishOrderNotFoundInAccount(conversationId, language, userId, query, initialState);
                    }
                    if (CustomerOrderSupportHandler.MY_ORDERS_QUERY.matcher(query).find() && toolExecutors.containsKey("ai_list_orders")) {
                        return finishCustomerOrderList(conversationId, userId, language, initialState);
                    }
                }
                boolean allowUnpinnedGeneralGuidance = orderId == null && contextId == null
                        && !orderSupportHandler.hasExplicitUnresolvedOrderRef(effectiveContent, query);
                var postOrderOutcome = policyFastPathHandler.matchPostOrderGuidance(
                        effectiveContent, query, conversationId, language, userId, allowUnpinnedGeneralGuidance);
                if (postOrderOutcome != null) {
                    return finish(conversationId, postOrderOutcome.response(), postOrderOutcome.cards(), initialState);
                }
            }
            return executeChatLoop(conversationId, language, userId, effectiveContent);
        } finally {
            chatHistoryService.finishProcessing(conversationId, processing);
        }
    }

    private boolean shouldReadBudgetSearch(String message, String normalized) {
        return toolExecutors.containsKey("ai_smart_search") && !BookingIntent.permitsConfirmation(message)
                && !OTHER_TRAVEL_INTENT.matcher(normalized).find()
                && !PAYMENT_PROVIDERS_QUERY.matcher(normalized).find()
                && !CustomerOrderSupportHandler.MY_ORDERS_QUERY.matcher(normalized).find()
                && !CustomerResponseGuardrail.POLICY_CLAIM.matcher(normalized).find()
                && !isImplicitItineraryIntent(message, normalized)
                && (TravelQueryParser.budget(message) != null || TravelQueryParser.requestsBudget(message)
                    || BookingIntent.isSearchOnly(message))
                && (BUDGET_SEARCH.matcher(normalized).find() || !TravelQueryParser.includedActivities(message).isEmpty()
                    || BookingIntent.isSearchOnly(message));
    }

    private boolean isImplicitItineraryIntent(String message, String normalized) {
        if (!toolExecutors.containsKey("ai_plan_itinerary") || BookingIntent.isSearchOnly(message)) {
            return false;
        }
        if (TravelQueryParser.requestedDayParts(message).size() >= 2) {
            return true;
        }
        return TravelQueryParser.isMultiActivityOrMultiAreaRequest(message)
                && !BUDGET_SEARCH.matcher(normalized).find();
    }

    private LlmResponse finishBudgetSearch(UUID conversationId, UUID userId, SupportedLanguage language, String message) {
        ObjectNode state = readContext(conversationId);
        var request = objectMapper.createObjectNode();
        request.putObject("criteria").put("query", message);
        var call = new ToolCall(UUID.randomUUID().toString(), "ai_smart_search", request.toString());
        String arguments = mergeCriteria(call, state, message);
        String result = executeTool(toolExecutors.get(call.getName()), arguments, language, conversationId, userId, call);
        var card = new AssistantArtifactMapper(objectMapper).map(call, result, conversationId);
        rememberSuccessfulCriteria(state, arguments, card);
        var response = new LlmResponse();
        String key = switch (card.status()) {
            case "AVAILABLE" -> "ai.search.results_available";
            case "NO_MATCHES" -> "ai.search.no_matches";
            case "NEEDS_INPUT" -> card.requiredInputs().contains("BUDGET_REQUIRED")
                    ? "ai.search.budget_required" : "ai.search.needs_input";
            case "PARTIAL" -> responseGuardrail.hasServiceResults(card) ? "ai.search.results_available" : "ai.search.partial";
            default -> "ai.unavailable";
        };
        response.setContent(messages.get(key, language));
        if (Set.of("PARTIAL", "NEEDS_INPUT", "UNAVAILABLE").contains(card.status())) {
            response.setResponseStatus("UNAVAILABLE".equals(card.status()) ? "PARTIAL" : card.status());
        }
        citationEnricher.enrichGroundedCitations(response, List.of(card), language, message, messages);
        return finish(conversationId, response, List.of(card), state);
    }

    private List<AssistantArtifact> knowledgeCitation(UUID conversationId, SupportedLanguage language, UUID userId,
                                                      String documentId, String sectionId) {
        return policyFastPathHandler.knowledgeCitation(conversationId, language, userId, documentId, sectionId);
    }

    private LlmResponse finishMarineBriefing(UUID conversationId, UUID userId, SupportedLanguage language, UUID orderId) {
        var call = new ToolCall(UUID.randomUUID().toString(), "ai_marine_briefing",
                objectMapper.createObjectNode().put("orderId", orderId.toString()).toString());
        String result = executeTool(toolExecutors.get(call.getName()), call.getArguments(), language, conversationId, userId, call);
        var card = new AssistantArtifactMapper(objectMapper).map(call, result, conversationId);
        var response = new LlmResponse();
        boolean available = !"UNAVAILABLE".equals(card.status());
        response.setContent(messages.get(available ? "ai.weather.briefing" : "ai.policy.order_unavailable", language));
        if (!available) response.setResponseStatus("PARTIAL");
        return finish(conversationId, response, List.of(card), readContext(conversationId));
    }

    private LlmResponse finishPaymentProviders(UUID conversationId, UUID userId, SupportedLanguage language) {
        var call = new ToolCall(UUID.randomUUID().toString(), "get_payment_providers", "{}");
        String result = executeTool(toolExecutors.get(call.getName()), "{}", language, conversationId, userId, call);
        var card = new AssistantArtifactMapper(objectMapper).map(call, result, conversationId);
        var response = new LlmResponse();
        if ("UNAVAILABLE".equals(card.status())) {
            response.setContent(messages.get("ai.unavailable", language));
            response.setResponseStatus("PARTIAL");
        } else {
            response.setContent(cardFallbackFormatter.formatPaymentProvidersMessage(card, language, messages));
            response.setResponseStatus("ANSWERED");
        }
        return finish(conversationId, response, List.of(card), readContext(conversationId));
    }

    private static final Pattern NEARBY_INTENT = CopilotRequest.words("gan (?:vi tri|toi)|ban kinh|\\bkm\\b|nearby|near me|radius");
    private LlmResponse executeChatLoop(UUID conversationId, SupportedLanguage language, UUID userId, String message) {
        LlmResponse lastResponse = null;
        List<AssistantArtifact> cards = new ArrayList<>();
        AssistantArtifactMapper artifactMapper = new AssistantArtifactMapper(objectMapper);
        ObjectNode state = readContext(conversationId);
        if (message != null && TravelQueryParser.normalize(message).matches(CustomerConversationStateManager.RESET_CRITERIA_REGEX)) {
            state.remove("criteria");
        }
        long deadline = System.nanoTime() + AiExecutionBudget.remaining(AiExecutionBudget.LLM_REQUEST_TIMEOUT).toNanos();
        Map<ToolRequest, String> resultsByRequest = new HashMap<>();
        Map<String, String> turnKnowledgeContext = new HashMap<>();
        int toolCount = 0;
        int completedIterations = 0;
        boolean nudgedEmptyOrRepeat = false;
        String inMemoryNudge = null;
        boolean tripSafety = language != null && TRIP_SAFETY.matcher(CopilotRequest.normalize(message)).find();
        boolean nearbyIntent = language != null && NEARBY_INTENT.matcher(CopilotRequest.normalize(message)).find()
                && toolExecutors.containsKey("ai_nearby_services");
        boolean hasAreaWeather = false;
        boolean clarificationRequired = false;
        boolean permitsBooking = language == null || BookingIntent.permitsConfirmation(message);

        for (int i = 0; i < MAX_CHAT_ITERATIONS && System.nanoTime() < deadline; i++) {
            completedIterations = i + 1;
            List<AiMessage> history = mapToDomain(chatHistoryService.getRecentMessages(conversationId, DEFAULT_HISTORY_LIMIT), turnKnowledgeContext);
            String contextHint = buildRememberedHint(state, message);
            if (contextHint != null) {
                AiMessage remembered = new AiMessage();
                remembered.setConversationId(conversationId); remembered.setRole(AiMessageRole.USER);
                remembered.setContent(contextHint);
                history.add(remembered);
            }
            if (inMemoryNudge != null) {
                AiMessage nudgeMsg = new AiMessage();
                nudgeMsg.setConversationId(conversationId);
                nudgeMsg.setRole(AiMessageRole.USER);
                nudgeMsg.setContent(inMemoryNudge);
                history.add(nudgeMsg);
                inMemoryNudge = null;
            }
            LlmResponse response = language == null ? llmClientPort.generateResponse(history)
                    : llmClientPort.generateResponse(history, language);
            if (response == null) break;
            lastResponse = response;
            boolean canNudge = !nudgedEmptyOrRepeat && language != null
                    && (i + 1) < MAX_CHAT_ITERATIONS
                    && (deadline - System.nanoTime()) > TimeUnit.SECONDS.toNanos(5);
            if (response.getToolCalls() != null && !response.getToolCalls().isEmpty()) {
                if (clarificationRequired && language != null && !cards.isEmpty()) {
                    return finalizeFromCards(conversationId, language, cards, state, lastResponse, message, "llm",
                            System.nanoTime() >= deadline);
                }
                try {
                    chatHistoryService.appendMessage(conversationId, AiMessageRole.ASSISTANT, response.getContent(),
                            objectMapper.writeValueAsString(response.getToolCalls()));
                } catch (JacksonException exception) {
                    throw new IllegalStateException("Unable to serialize assistant tool calls", exception);
                }
                boolean executedNewTool = false;
                for (ToolCall call : response.getToolCalls()) {
                    if (++toolCount > 12 || System.nanoTime() >= deadline) break;
                    ToolCall effectiveCall = maybeRouteSlotWeatherCall(maybeRouteNearbyCall(call, nearbyIntent));
                    ToolExecutor executor = toolExecutors.get(effectiveCall.getName());
                    String arguments = language == null ? effectiveCall.getArguments() : mergeCriteria(effectiveCall, state, message);
                    var request = new ToolRequest(effectiveCall.getName(), canonicalJson(arguments));
                    String previous = language == null ? null : resultsByRequest.get(request);
                    if (previous != null) {
                        appendToolContext(conversationId, effectiveCall,
                                artifactMapper.modelContext(previous, effectiveCall), turnKnowledgeContext);
                        continue;
                    }
                    String result;
                    boolean needsBookingIntent = "request_booking_confirmation".equals(effectiveCall.getName()) && !permitsBooking;
                    if (needsBookingIntent) {
                        result = "{\"errorCode\":\"EXPLICIT_BOOKING_INTENT_REQUIRED\"}";
                    } else if (tripSafety && "get_safety_alert".equals(effectiveCall.getName())) {
                        result = "{\"errorCode\":\"SLOT_ASSESSMENT_REQUIRED\"}";
                        hasAreaWeather = true;
                    } else {
                        result = executeTool(executor, arguments, language, conversationId, userId, effectiveCall);
                        hasAreaWeather |= "get_weather_forecast".equals(effectiveCall.getName());
                    }
                    resultsByRequest.put(request, result);
                    executedNewTool = true;
                    appendToolContext(conversationId, effectiveCall,
                            artifactMapper.modelContext(result, effectiveCall), turnKnowledgeContext);
                    if (needsBookingIntent) continue;
                    AssistantArtifact card = artifactMapper.map(effectiveCall, result, conversationId);
                    cards.add(card);
                    if ("NEEDS_INPUT".equals(card.status()) || !card.requiredInputs().isEmpty()) {
                        clarificationRequired = true;
                    }
                    rememberSuccessfulCriteria(state, arguments, card);
                }
                if (!executedNewTool) {
                    if (canNudge) {
                        nudgedEmptyOrRepeat = true;
                        inMemoryNudge = buildRepeatOrEmptyNudge(permitsBooking);
                        continue;
                    }
                    if (language != null && !cards.isEmpty()) {
                        return finalizeFromCards(conversationId, language, cards, state, lastResponse, message, "llm",
                                System.nanoTime() >= deadline);
                    }
                    break;
                }
            } else {
                String replyText = response.getContent();
                if (replyText == null || replyText.isBlank()) {
                    if (canNudge) {
                        nudgedEmptyOrRepeat = true;
                        inMemoryNudge = buildRepeatOrEmptyNudge(permitsBooking);
                        continue;
                    }
                    if (language != null && !cards.isEmpty()) {
                        return finalizeFromCards(conversationId, language, cards, state, lastResponse, message, "llm",
                                System.nanoTime() >= deadline);
                    }
                    if (language != null) {
                        break;
                    }
                }
                if (tripSafety && hasAreaWeather && cards.stream().noneMatch(card ->
                        "ai_weather_slot".equals(card.tool()) && !"UNAVAILABLE".equals(card.status()))) {
                    String areaSummary = citationEnricher.weatherSummaryLine(cards, language);
                    String slotPrompt = messages.get("ai.weather.slot_required", language);
                    response.setContent(areaSummary == null ? slotPrompt : areaSummary + "\n\n" + slotPrompt);
                    response.setResponseStatus("NEEDS_INPUT");
                    return finish(conversationId, response, cards, state, "llm");
                }
                if (language != null && !cards.isEmpty() && cards.stream().allMatch(card ->
                        SearchKnowledgeTool.NAME.equals(card.tool()) && "NO_MATCH".equals(card.status()))) {
                    response.setContent(messages.get("ai.knowledge.no_match", language));
                    return finish(conversationId, response, cards, state, "llm");
                }
                if (responseGuardrail.containsPolicyKeywords(response.getContent())) {
                    responseGuardrail.protectPolicyClaims(response, message, language, cards, artifactMapper, messages);
                }
                if (language != null) {
                    responseGuardrail.protectNearbyNoMatches(response, cards, language);
                    citationEnricher.enrichGroundedCitations(response, cards, language, message, messages);
                }
                return finish(conversationId, response, cards, state, "llm");
            }
            if (toolCount >= 12) break;
        }
        boolean timedOut = System.nanoTime() >= deadline || completedIterations >= MAX_CHAT_ITERATIONS || toolCount >= 12;
        if (language != null && !cards.isEmpty()) {
            return finalizeFromCards(conversationId, language, cards, state, lastResponse, message,
                    toolCount > 0 ? "llm" : "fallback", timedOut);
        }
        LlmResponse timeout = new LlmResponse();
        boolean hasServiceResults = cards.stream().anyMatch(responseGuardrail::hasServiceResults);
        String fallbackKey = hasServiceResults
                ? "ai.search.results_available"
                : ((language == null || timedOut) ? "ai.timeout" : "ai.incomplete");
        timeout.setContent(messages.get(fallbackKey,
                language == null ? SupportedLanguage.EN : language));
        timeout.setKeyMasked(lastResponse == null ? null : lastResponse.getKeyMasked());
        timeout.setResponseStatus("PARTIAL");
        return finish(conversationId, timeout, cards, state, "fallback");
    }

    private static String buildRepeatOrEmptyNudge(boolean permitsBooking) {
        return permitsBooking
                ? "Do not repeat previous tool calls. Using the conversation history and retrieved context, either call request_booking_confirmation with the resolved serviceId, slotId, and quantity, or reply concisely asking only for the missing booking detail."
                : "Do not repeat previous tool calls. Answer the user's question directly and concisely using the tool results already retrieved in this turn.";
    }

    private String executeTool(ToolExecutor executor, String arguments, SupportedLanguage language,
                               UUID conversationId, UUID userId, ToolCall call) {
        if (executor == null) return "{\"errorCode\":\"AI_TOOL_UNKNOWN\"}";
        String traceArguments = SearchKnowledgeTool.NAME.equals(call.getName()) ? "[redacted]" : abbreviateArgs(arguments);
        if (evalFaultInjector != null) {
            var injected = evalFaultInjector.interceptTool(call.getName(), arguments, conversationId,
                    () -> runToolExecutor(executor, arguments, language, conversationId, userId, call));
            if (injected.isPresent()) {
                log.info("AI_CHAT_TOOL_TRACE role=CUSTOMER conversationId={} tool={} faultInjected=true args={}",
                        conversationId, call.getName(), SensitiveIdentitySanitizer.sanitizeForLog(traceArguments));
                return injected.get();
            }
        }
        log.info("AI_CHAT_TOOL_TRACE role=CUSTOMER conversationId={} tool={} faultInjected=false args={}",
                conversationId, call.getName(), SensitiveIdentitySanitizer.sanitizeForLog(traceArguments));
        return runToolExecutor(executor, arguments, language, conversationId, userId, call);
    }

    private String runToolExecutor(ToolExecutor executor, String arguments, SupportedLanguage language,
                                   UUID conversationId, UUID userId, ToolCall call) {
        try {
            if (language == null) {
                return executor.execute(arguments);
            }
            return executor.execute(arguments, toolContext(language, conversationId, userId));
        } catch (RuntimeException exception) {
            log.warn("Assistant tool {} failed", call.getName());
            return "{\"errorCode\":\"AI_TOOL_UNAVAILABLE\"}";
        }
    }

    private ToolExecutionContext toolContext(SupportedLanguage language, UUID conversationId, UUID userId) {
        KnowledgeAccessScope scope = KnowledgeAccessScope.fromSecurityContext();
        if (scope.role() == KnowledgeAccessScope.Role.GUEST && userId != null) {
            scope = KnowledgeAccessScope.customer(userId);
        }
        return new ToolExecutionContext(language, conversationId, userId, scope);
    }

    private void appendToolContext(UUID conversationId, ToolCall call, String content,
                                   Map<String, String> turnKnowledgeContext) {
        if (SearchKnowledgeTool.NAME.equals(call.getName())) {
            String contextId = UUID.randomUUID().toString();
            turnKnowledgeContext.put(contextId, content);
            content = objectMapper.createObjectNode().put(KNOWLEDGE_CONTEXT_KEY, contextId).toString();
        }
        chatHistoryService.appendMessage(conversationId, AiMessageRole.TOOL, content, call.getId());
    }

    private String abbreviateArgs(String arguments) {
        if (arguments == null) return "{}";
        String compact = arguments.replaceAll("[\\r\\n]+", " ").trim();
        return compact.length() > 300 ? compact.substring(0, 300) + "..." : compact;
    }

    private LlmResponse finish(UUID conversationId, LlmResponse response, List<AssistantArtifact> cards, ObjectNode state) {
        return finish(conversationId, response, cards, state, "fast_path");
    }

    private LlmResponse finish(UUID conversationId, LlmResponse response, List<AssistantArtifact> cards, ObjectNode state, String route) {
        cards = knowledgeCitationService.mergeCustomerKnowledgeCards(cards);
        cards = bookingCardMerger.merge(conversationId, cards, confirmationCardStorePort);
        List<String> cardTools = cards.stream().map(AssistantArtifact::tool).filter(Objects::nonNull).toList();
        log.info("AI_CHAT_ROUTE_TRACE role=CUSTOMER conversationId={} route={} toolCount={} tools={}",
                conversationId, route, cardTools.size(), cardTools);
        Long startedNs = activeTurnStartNs.get();
        if (meterRegistry != null && startedNs != null) {
            Timer.builder("danasea.ai.chat.turn.latency")
                    .tag("route", route == null || route.isBlank() ? "fast_path" : route)
                    .register(meterRegistry)
                    .record(Math.max(0L, (System.nanoTime() - startedNs) / 1_000_000L), TimeUnit.MILLISECONDS);
        }
        response.setCards(List.copyOf(cards));
        Set<String> required = new LinkedHashSet<>();
        cards.forEach(card -> required.addAll(card.requiredInputs()));
        response.setRequiredInputs(List.copyOf(required));
        if (!required.isEmpty() && !"PARTIAL".equals(response.getResponseStatus())) response.setResponseStatus("NEEDS_INPUT");
        response.setConversationContext(objectMapper.convertValue(state, new TypeReference<Map<String, Object>>() { }));
        response.setGeneratedTextVerified(false);
        response.setContent(CustomerResponseSanitizer.sanitize(response.getContent(), activeUserMessage.get()));
        var persisted = chatHistoryService.appendMessage(conversationId, AiMessageRole.ASSISTANT, response.getContent(), null);
        try {
            chatHistoryService.saveStructuredContext(conversationId, objectMapper.writeValueAsString(state));
            if (persisted != null) chatHistoryService.saveResponsePayload(persisted.getId(), objectMapper.writeValueAsString(response));
        } catch (JacksonException exception) {
            throw new IllegalStateException("Unable to serialize assistant context", exception);
        }
        return response;
    }

    private ObjectNode readContext(UUID conversationId) {
        return conversationStateManager.readContext(conversationId);
    }

    private String mergeCriteria(ToolCall call, ObjectNode state, String message) {
        return conversationStateManager.mergeCriteria(call, state, message);
    }

    private void rememberSuccessfulCriteria(ObjectNode state, String arguments, AssistantArtifact card) {
        conversationStateManager.rememberSuccessfulCriteria(state, arguments, card);
    }

    private void rememberItineraryState(ObjectNode state, AssistantArtifact card) {
        conversationStateManager.rememberItineraryState(state, card);
    }

    private String buildRememberedHint(ObjectNode state, String message) {
        return conversationStateManager.buildRememberedHint(state, message);
    }

    private ToolCall maybeRouteNearbyCall(ToolCall call, boolean nearbyIntent) {
        return conversationStateManager.maybeRouteNearbyCall(call, nearbyIntent);
    }

    private ToolCall maybeRouteSlotWeatherCall(ToolCall call) {
        return conversationStateManager.maybeRouteSlotWeatherCall(call);
    }

    private String canonicalJson(String raw) {
        return conversationStateManager.canonicalJson(raw);
    }

    private LlmResponse finalizeFromCards(UUID conversationId, SupportedLanguage language,
                                          List<AssistantArtifact> cards, ObjectNode state, LlmResponse lastResponse,
                                          String userMessage, String route, boolean timedOut) {
        LlmResponse out = new LlmResponse();
        out.setKeyMasked(lastResponse == null ? null : lastResponse.getKeyMasked());
        var fallback = cardFallbackFormatter.resolveFallbackText(
                language, cards, messages, responseGuardrail, orderSupportHandler, timedOut);
        out.setContent(fallback.content());
        out.setResponseStatus(fallback.responseStatus());
        citationEnricher.enrichGroundedCitations(out, cards, language, userMessage, messages);
        return finish(conversationId, out, cards, state, route);
    }

    private String formatComparisonFallbackSummary(AssistantArtifact card, SupportedLanguage language) {
        return cardFallbackFormatter.formatComparisonFallbackSummary(card, language, messages);
    }

    private LlmResponse finishGuestOrderLoginRequired(UUID conversationId, SupportedLanguage language, ObjectNode state) {
        var response = new LlmResponse();
        response.setContent(messages.get("ai.guest.login_required_for_orders", language));
        response.setResponseStatus("NEEDS_INPUT");
        var card = new AssistantArtifact(UUID.randomUUID().toString(), "CUSTOMER_SUPPORT", "ai_customer_support",
                "NEEDS_INPUT", Map.of("requiredInputs", List.of("AUTHENTICATION")), List.of(), List.of(),
                List.of("AUTHENTICATION"), false);
        return finish(conversationId, response, List.of(card), state);
    }

    private LlmResponse finishOrderNotFoundInAccount(
            UUID conversationId, SupportedLanguage language, UUID userId, String normalizedQuery, ObjectNode state) {
        var response = new LlmResponse();
        String base = messages.get("ai.order.not_found_in_account", language);
        List<AssistantArtifact> cards = new ArrayList<>();
        cards.add(new AssistantArtifact(UUID.randomUUID().toString(), "CUSTOMER_SUPPORT", "ai_customer_support",
                "UNAVAILABLE", Map.of("errorCode", "ORDER_NOT_FOUND_OR_DENIED"), List.of(), List.of(), List.of(), false));
        if (normalizedQuery != null && CustomerPolicyFastPathHandler.WEATHER_COLOUR_CUE.matcher(normalizedQuery).find()) {
            base += "\n\n" + (language == SupportedLanguage.EN
                    ? "General guidance on RED alert: DANASEA RED means high risk under evaluation rules — check the departure's verified status and operator notice rather than assuming cancellation for someone else's order."
                    : "Giải thích chung về cảnh báo ĐỎ (RED): Màu ĐỎ biểu thị rủi ro cao theo quy tắc đánh giá dịch vụ; trạng thái hủy hay hoàn của từng đơn chỉ kiểm tra được khi chủ đơn xem trực tiếp trong tài khoản có quyền.");
            cards.addAll(knowledgeCitation(conversationId, language, userId, "customer-weather", "assessment-colours"));
        }
        response.setContent(base);
        response.setResponseStatus("ANSWERED");
        return finish(conversationId, response, cards, state);
    }

    private LlmResponse finishCustomerOrderLookup(UUID conversationId, UUID userId, SupportedLanguage language,
                                                    UUID orderId, String message, String normalizedQuery, ObjectNode state) {
        boolean refundProgressOnly = PolicyChatAnswer.isRefundProgressInquiry(normalizedQuery)
                && !PolicyChatAnswer.isCancelSimulationInquiry(normalizedQuery);
        boolean includePreview = !refundProgressOnly
                && CopilotRequest.words("huy|hoan|refund|cancel|do|red").matcher(normalizedQuery).find();
        var args = objectMapper.createObjectNode()
                .put("orderId", orderId.toString())
                .put("message", message == null || message.isBlank() ? "Check order details" : message)
                .put("includeCancellationPreview", includePreview);
        var call = new ToolCall(UUID.randomUUID().toString(), "ai_customer_support", args.toString());
        String result = executeTool(toolExecutors.get(call.getName()), call.getArguments(), language, conversationId, userId, call);
        var card = new AssistantArtifactMapper(objectMapper).map(call, result, conversationId);
        var response = new LlmResponse();
        List<AssistantArtifact> cards = new ArrayList<>();
        if ("UNAVAILABLE".equals(card.status())) {
            response.setContent(messages.get("ai.order.not_found_in_account", language));
            response.setResponseStatus("ANSWERED");
            cards.add(card);
        } else {
            cards.add(card);
            orderSupportHandler.attachOrderIntentCitations(cards, conversationId, language, userId, normalizedQuery);
            response.setContent(orderSupportHandler.formatCustomerSupportMessage(card, language, normalizedQuery));
            response.setResponseStatus("ANSWERED");
            state.put("orderId", orderId.toString());
        }
        return finish(conversationId, response, cards, state);
    }

    private LlmResponse finishCustomerOrderList(UUID conversationId, UUID userId, SupportedLanguage language, ObjectNode state) {
        var call = new ToolCall(UUID.randomUUID().toString(), "ai_list_orders", "{\"limit\":5}");
        String result = executeTool(toolExecutors.get(call.getName()), call.getArguments(), language, conversationId, userId, call);
        var card = new AssistantArtifactMapper(objectMapper).map(call, result, conversationId);
        rememberItineraryState(state, card);
        var response = new LlmResponse();
        response.setContent(orderSupportHandler.formatOrderListMessage(card, language));
        response.setResponseStatus("ANSWERED");
        return finish(conversationId, response, List.of(card), state);
    }

    private List<AiMessage> mapToDomain(List<AiMessageJpaEntity> jpaList, Map<String, String> turnKnowledgeContext) {
        List<AiMessageJpaEntity> modifiableList = new ArrayList<>(jpaList);
        Collections.reverse(modifiableList);
        return modifiableList.stream().map(jpa -> {
            AiMessage msg = new AiMessage();
            msg.setConversationId(jpa.getConversationId());
            msg.setRole(jpa.getRole());
            msg.setContent(replayContent(jpa, turnKnowledgeContext));
            msg.setToolCalls(jpa.getToolCalls());
            return msg;
        }).collect(Collectors.toList());
    }

    private String replayContent(AiMessageJpaEntity message, Map<String, String> turnKnowledgeContext) {
        String content = message.getContent();
        if (message.getRole() == AiMessageRole.TOOL && content != null) {
            if (content.startsWith("{\"" + KNOWLEDGE_CONTEXT_KEY + "\":")) {
                String contextId = objectMapper.readTree(content).path(KNOWLEDGE_CONTEXT_KEY).asText();
                return turnKnowledgeContext.getOrDefault(contextId, KNOWLEDGE_REFRESH);
            }
            // Tool results written before retrieval became turn-local can contain stale snippets.
            if (content.contains("\"untrustedReferenceNotice\":") || content.contains("\"tool\":\"search_knowledge\"")) {
                return KNOWLEDGE_REFRESH;
            }
        }
        String responsePayload = message.getResponsePayload();
        if (message.getRole() == AiMessageRole.ASSISTANT && responsePayload != null
                && responsePayload.contains("\"type\":\"KNOWLEDGE_SOURCES\"")) {
            return "Earlier knowledge sources need a fresh lookup before relying on that answer.";
        }
        return content;
    }

    private static String redactSensitiveIdentityText(String text) {
        return SensitiveIdentitySanitizer.sanitizeForStorage(text);
    }

}
