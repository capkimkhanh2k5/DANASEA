package com.danasea.backend.modules.ai.application.usecases;

import java.time.Duration;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;

import com.danasea.backend.modules.ai.application.ports.AdminAiDataPort;
import com.danasea.backend.modules.ai.application.ports.AiExecutionBudget;
import com.danasea.backend.modules.ai.application.ports.AiExtendedInsightStorePort;
import com.danasea.backend.modules.ai.application.ports.AiExtendedInsightStorePort.CopilotConversation;
import com.danasea.backend.modules.ai.application.ports.AiExtendedInsightStorePort.CopilotMessage;
import com.danasea.backend.modules.ai.application.ports.AssessmentCaseStorePort;
import com.danasea.backend.modules.ai.application.ports.LlmClientPort;
import com.danasea.backend.modules.ai.application.ports.ModerationPort;
import com.danasea.backend.modules.ai.application.ports.TransactionRiskReadPort;
import com.danasea.backend.modules.ai.application.ports.VendorAiDataPort;
import com.danasea.backend.modules.ai.application.services.AiEntityReferenceResolver;
import com.danasea.backend.modules.ai.application.tools.AdminFeatureTool;
import com.danasea.backend.modules.ai.application.tools.AiEvalFaultInjector;
import com.danasea.backend.modules.ai.application.tools.SearchKnowledgeTool;
import com.danasea.backend.modules.ai.application.tools.ToolExecutionContext;
import com.danasea.backend.modules.ai.application.tools.ToolExecutor;
import com.danasea.backend.modules.ai.application.tools.VendorFeatureTool;
import com.danasea.backend.modules.ai.domain.exceptions.AiStateConflictException;
import com.danasea.backend.modules.ai.domain.models.KnowledgeAccessScope;
import com.danasea.backend.modules.ai.domain.services.AssistantAuditLogService;
import com.danasea.backend.modules.ai.domain.services.MessageLanguageResolver;
import com.danasea.backend.modules.ai.infrastructure.knowledge.AiKnowledgeProperties;
import com.danasea.backend.modules.ai.infrastructure.observability.AiTelemetryTracker;
import com.danasea.backend.modules.report.domain.models.TimeRange;
import com.danasea.backend.shared.i18n.LocalizedException;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import lombok.extern.slf4j.Slf4j;

@Slf4j
@Service
public class RoleCopilotUseCase {

    public record CopilotChatResponse(
            String status,
            UUID conversationId,
            String message,
            String role,
            List<Map<String, Object>> artifacts,
            List<String> toolsUsed,
            boolean generatedTextVerified
    ) {}

    private static final int MAX_MESSAGE_CHARS = 2000;
    private static final int RECENT_HISTORY_LIMIT = 20;

    private static final Pattern REVIEW_DRAFT_FOLLOWUP = CopilotRequest.words(
            "viet lai|ngan hon|rut gon|sua lai|dieu chinh|giong|than thien|lich su|khong hua|"
                    + "rewrite|revise|edit|adjust|shorter|concise|tone|friendly|polite|no refund promise|do not promise");

    private final AdminAiDataPort adminAiData;
    private final AiExtendedInsightStorePort insightStore;
    private final ModerationPort moderationPort;
    private final ObjectMapper mapper;
    private final PolicyChatAnswer policyAnswers;
    private final VendorAiDataPort vendorAiData;
    private final AdminDecisionGuardrail adminDecisionGuardrail = new AdminDecisionGuardrail();
    private final KnowledgeCitationService knowledgeCitationService = new KnowledgeCitationService();
    private final CopilotAttachmentDescriber attachmentDescriber;
    private final CopilotOperationalRuleHandler operationalRuleHandler;
    private final CopilotEntityAndToolResolver entityAndToolResolver;
    private final CopilotToolInvocationHelper toolInvocationHelper;
    private final CopilotTurnExecutionEngine turnExecutionEngine;
    private final CopilotSingleToolDispatcher singleToolDispatcher;
    private AiEntityReferenceResolver entityResolver;
    @Autowired(required = false)
    private AiEvalFaultInjector evalFaultInjector;
    private final ConcurrentHashMap<UUID, Boolean> activeConversationLocks = new ConcurrentHashMap<>();
    private SearchKnowledgeTool searchKnowledgeTool;
    private AiKnowledgeProperties knowledgeProperties;
    private AssistantAuditLogService auditLogService;
    private AiTelemetryTracker telemetryTracker;
    private MeterRegistry meterRegistry;
    private ChatIdempotencyService chatIdempotencyService;

    @Autowired(required = false)
    public void setAuditLogService(AssistantAuditLogService auditLogService) {
        this.auditLogService = auditLogService;
    }

    @Autowired(required = false)
    public void setTelemetryTracker(AiTelemetryTracker telemetryTracker) {
        this.telemetryTracker = telemetryTracker;
    }

    @Autowired(required = false)
    public void setMeterRegistry(MeterRegistry meterRegistry) {
        this.meterRegistry = meterRegistry;
    }

    @Autowired(required = false)
    public void setChatIdempotencyService(ChatIdempotencyService chatIdempotencyService) {
        this.chatIdempotencyService = chatIdempotencyService;
    }

    @Autowired(required = false)
    public void setSearchKnowledgeTool(SearchKnowledgeTool searchKnowledgeTool) {
        this.searchKnowledgeTool = searchKnowledgeTool;
        if (searchKnowledgeTool != null) {
            vendorToolMap.put(SearchKnowledgeTool.NAME, searchKnowledgeTool);
            adminToolMap.put(SearchKnowledgeTool.NAME, searchKnowledgeTool);
        } else {
            vendorToolMap.remove(SearchKnowledgeTool.NAME);
            adminToolMap.remove(SearchKnowledgeTool.NAME);
        }
    }

    @Autowired(required = false)
    public void setKnowledgeProperties(AiKnowledgeProperties knowledgeProperties) {
        this.knowledgeProperties = knowledgeProperties;
    }

    private boolean isKnowledgeEnabled(boolean admin) {
        return toolInvocationHelper.isKnowledgeEnabled(admin);
    }

    @Autowired(required = false)
    public void setEntityResolver(AiEntityReferenceResolver entityResolver) {
        this.entityResolver = entityResolver;
        for (ToolExecutor executor : vendorToolMap.values()) {
            if (executor instanceof VendorFeatureTool vft) {
                vft.setEntityResolver(entityResolver);
            }
        }
        for (ToolExecutor executor : adminToolMap.values()) {
            if (executor instanceof AdminFeatureTool aft) {
                aft.setEntityResolver(entityResolver);
            }
        }
    }

    private final Map<String, ToolExecutor> vendorToolMap = new HashMap<>();
    private final Map<String, ToolExecutor> adminToolMap = new HashMap<>();

    public RoleCopilotUseCase(
            VendorAiDataPort vendorAiData,
            VendorReviewCoachingUseCase reviewCoaching,
            VendorSlotAdvisorUseCase slotAdvisor,
            VendorListingOptimizerUseCase listingOptimizer,
            AdminAiDataPort adminAiData,
            AdminDisputeSummaryUseCase disputeSummaryUseCase,
            AiExtendedInsightStorePort insightStore,
            LlmClientPort llmClient,
            ModerationPort moderationPort,
            ObjectMapper mapper, PolicyChatAnswer policyAnswers
    ) {
        this(vendorAiData, reviewCoaching, slotAdvisor, listingOptimizer,
                adminAiData, disputeSummaryUseCase, insightStore, llmClient, moderationPort, mapper, policyAnswers,
                null, null, null, null);
    }

    @Autowired
    public RoleCopilotUseCase(
            VendorAiDataPort vendorAiData,
            VendorReviewCoachingUseCase reviewCoaching,
            VendorSlotAdvisorUseCase slotAdvisor,
            VendorListingOptimizerUseCase listingOptimizer,
            AdminAiDataPort adminAiData,
            AdminDisputeSummaryUseCase disputeSummaryUseCase,
            AiExtendedInsightStorePort insightStore,
            LlmClientPort llmClient,
            ModerationPort moderationPort,
            ObjectMapper mapper,
            PolicyChatAnswer policyAnswers,
            @Autowired(required = false) AssessTextUseCase assessTextUseCase,
            @Autowired(required = false) TransactionRiskReadPort transactionRiskReadPort,
            @Autowired(required = false) AssessmentCaseStorePort assessmentCaseStorePort,
            @Autowired(required = false) AnalyzeTransactionRiskUseCase analyzeTransactionRiskUseCase
    ) {
        this.adminAiData = adminAiData;
        this.insightStore = insightStore;
        this.moderationPort = moderationPort;
        this.mapper = mapper;
        this.policyAnswers = policyAnswers;
        this.vendorAiData = vendorAiData;
        this.attachmentDescriber = new CopilotAttachmentDescriber(adminAiData, vendorAiData);
        this.operationalRuleHandler = new CopilotOperationalRuleHandler(
                adminAiData, vendorAiData, knowledgeCitationService, () -> this.entityResolver);
        this.entityAndToolResolver = new CopilotEntityAndToolResolver(
                vendorAiData, adminAiData, () -> this.entityResolver);
        this.toolInvocationHelper = new CopilotToolInvocationHelper(
                mapper, vendorToolMap, adminToolMap, knowledgeCitationService,
                () -> this.searchKnowledgeTool, () -> this.knowledgeProperties, () -> this.evalFaultInjector);
        this.turnExecutionEngine = new CopilotTurnExecutionEngine(
                llmClient, insightStore, mapper, vendorAiData, adminAiData,
                vendorToolMap, adminToolMap, entityAndToolResolver, toolInvocationHelper);
        this.singleToolDispatcher = new CopilotSingleToolDispatcher(
                mapper, vendorAiData, adminAiData, vendorToolMap, adminToolMap,
                entityAndToolResolver, toolInvocationHelper, turnExecutionEngine,
                knowledgeCitationService, () -> this.entityResolver);

        // Register Vendor Tools
        registerVendorTool("vendor_dashboard_summary", vendorAiData, reviewCoaching, slotAdvisor, listingOptimizer, assessTextUseCase);
        registerVendorTool("vendor_revenue_and_bookings", vendorAiData, reviewCoaching, slotAdvisor, listingOptimizer, assessTextUseCase);
        registerVendorTool("vendor_service_count", vendorAiData, reviewCoaching, slotAdvisor, listingOptimizer, assessTextUseCase);
        registerVendorTool("vendor_service_detail", vendorAiData, reviewCoaching, slotAdvisor, listingOptimizer, assessTextUseCase);
        registerVendorTool("vendor_review_coaching", vendorAiData, reviewCoaching, slotAdvisor, listingOptimizer, assessTextUseCase);
        registerVendorTool("vendor_review_reply_draft", vendorAiData, reviewCoaching, slotAdvisor, listingOptimizer, assessTextUseCase);
        registerVendorTool("vendor_slot_advisor", vendorAiData, reviewCoaching, slotAdvisor, listingOptimizer, assessTextUseCase);
        registerVendorTool("vendor_optimize_listing", vendorAiData, reviewCoaching, slotAdvisor, listingOptimizer, assessTextUseCase);
        registerVendorTool("vendor_text_assessment", vendorAiData, reviewCoaching, slotAdvisor, listingOptimizer, assessTextUseCase);

        // Register Admin Tools
        registerAdminTool("admin_platform_dashboard", adminAiData, disputeSummaryUseCase,
                assessmentCaseStorePort, transactionRiskReadPort, analyzeTransactionRiskUseCase, assessTextUseCase);
        registerAdminTool("admin_revenue_timeseries", adminAiData, disputeSummaryUseCase,
                assessmentCaseStorePort, transactionRiskReadPort, analyzeTransactionRiskUseCase, assessTextUseCase);
        registerAdminTool("admin_voucher_budget_summary", adminAiData, disputeSummaryUseCase,
                assessmentCaseStorePort, transactionRiskReadPort, analyzeTransactionRiskUseCase, assessTextUseCase);
        registerAdminTool("admin_booking_cancellation_breakdown", adminAiData, disputeSummaryUseCase,
                assessmentCaseStorePort, transactionRiskReadPort, analyzeTransactionRiskUseCase, assessTextUseCase);
        registerAdminTool("admin_vendor_diagnostics", adminAiData, disputeSummaryUseCase,
                assessmentCaseStorePort, transactionRiskReadPort, analyzeTransactionRiskUseCase, assessTextUseCase);
        registerAdminTool("admin_dispute_summarize", adminAiData, disputeSummaryUseCase,
                assessmentCaseStorePort, transactionRiskReadPort, analyzeTransactionRiskUseCase, assessTextUseCase);
        registerAdminTool("admin_risk_and_support_queue_overview", adminAiData, disputeSummaryUseCase,
                assessmentCaseStorePort, transactionRiskReadPort, analyzeTransactionRiskUseCase, assessTextUseCase);
        registerAdminTool("admin_text_assessment", adminAiData, disputeSummaryUseCase,
                assessmentCaseStorePort, transactionRiskReadPort, analyzeTransactionRiskUseCase, assessTextUseCase);
        registerAdminTool("admin_order_risk_assessment", adminAiData, disputeSummaryUseCase,
                assessmentCaseStorePort, transactionRiskReadPort, analyzeTransactionRiskUseCase, assessTextUseCase);
    }

    private void registerVendorTool(
            String name, VendorAiDataPort data, VendorReviewCoachingUseCase r,
            VendorSlotAdvisorUseCase s, VendorListingOptimizerUseCase l, AssessTextUseCase assessTextUseCase
    ) {
        vendorToolMap.put(name, new VendorFeatureTool(name, data, r, s, l, mapper, assessTextUseCase));
    }

    private void registerAdminTool(
            String name, AdminAiDataPort data, AdminDisputeSummaryUseCase d,
            AssessmentCaseStorePort cases, TransactionRiskReadPort riskRead,
            AnalyzeTransactionRiskUseCase riskUseCase, AssessTextUseCase assessTextUseCase
    ) {
        adminToolMap.put(name, new AdminFeatureTool(name, data, d, mapper, cases, riskRead, riskUseCase, assessTextUseCase));
    }

    // ==================== SESSION MANAGEMENT ====================

    public List<CopilotConversation> listConversations(UUID actorUserId, String actorRole, UUID vendorId, Boolean archived, int limit) {
        return insightStore.listCopilotConversations(actorUserId, actorRole, vendorId, archived, limit);
    }

    public List<CopilotMessage> getConversationHistory(UUID id, UUID actorUserId, String actorRole, UUID vendorId) {
        requireConversationScope(id, actorUserId, actorRole, vendorId);
        return insightStore.listRecentCopilotMessages(id, RECENT_HISTORY_LIMIT);
    }

    public CopilotConversation updateConversationMeta(UUID id, UUID actorUserId, String actorRole, UUID vendorId,
            String title, Boolean pinned, Boolean archived) {
        requireConversationScope(id, actorUserId, actorRole, vendorId);
        return insightStore.updateCopilotConversationMeta(id, actorUserId, title, pinned, archived);
    }

    public void deleteConversation(UUID id, UUID actorUserId, String actorRole, UUID vendorId) {
        requireConversationScope(id, actorUserId, actorRole, vendorId);
        insightStore.softDeleteCopilotConversation(id, actorUserId);
    }

    private CopilotConversation requireConversationScope(UUID id, UUID actorUserId, String actorRole, UUID vendorId) {
        var conversation = insightStore.getCopilotConversation(id)
                .orElseThrow(() -> new IllegalArgumentException("Conversation not found"));
        if (!conversation.actorUserId().equals(actorUserId) || !conversation.actorRole().equals(actorRole)
                || !Objects.equals(conversation.vendorId(), vendorId)) {
            throw new AccessDeniedException("Access to conversation denied");
        }
        return conversation;
    }

    // ==================== COPILOT CHAT PROCESSING ====================

    public CopilotChatResponse processMessage(
            UUID actorUserId, String actorRole, UUID vendorId, UUID conversationId,
            String messageContent, String contextType, UUID contextId, SupportedLanguage language
    ) {
        return processMessage(actorUserId, actorRole, vendorId, conversationId, messageContent,
                contextType, contextId, null, language);
    }

    public CopilotChatResponse processMessage(
            UUID actorUserId, String actorRole, UUID vendorId, UUID conversationId,
            String messageContent, String contextType, UUID contextId, String contextLabel, SupportedLanguage language
    ) {
        return processMessage(actorUserId, actorRole, vendorId, conversationId, messageContent,
                contextType, contextId, contextLabel, language, null);
    }

    public CopilotChatResponse processMessage(
            UUID actorUserId, String actorRole, UUID vendorId, UUID conversationId,
            String messageContent, String contextType, UUID contextId, String contextLabel, SupportedLanguage language,
            String idempotencyKey
    ) {
        try (var budget = AiExecutionBudget.open(AiExecutionBudget.LLM_REQUEST_TIMEOUT, 6)) {
            return processWithinBudget(actorUserId, actorRole, vendorId, conversationId, messageContent,
                    contextType, contextId, contextLabel, language, idempotencyKey);
        }
    }

    private CopilotChatResponse processWithinBudget(
            UUID actorUserId, String actorRole, UUID vendorId, UUID conversationId,
            String messageContent, String contextType, UUID contextId, String contextLabel, SupportedLanguage language,
            String idempotencyKey
    ) {
        long startNanos = System.nanoTime();
        String telemetryStatus = "SUCCESS";
        String telemetryErrorCode = null;
        String[] routeHolder = {"fast_path"};
        ChatIdempotencyService.Claim idempotencyClaim = null;
        UUID lockedConvId = null;
        try {
            boolean admin = "ADMIN".equals(actorRole);
            if (!admin && (!"VENDOR".equals(actorRole) || vendorId == null)) {
                throw new AccessDeniedException("Copilot role or vendor scope is invalid");
            }
            SupportedLanguage effectiveLanguage = language != null ? language : SupportedLanguage.VI;
            String effectiveContent = messageContent != null ? messageContent.trim() : "";
            if (effectiveContent.length() > MAX_MESSAGE_CHARS) {
                int end = Character.isHighSurrogate(effectiveContent.charAt(MAX_MESSAGE_CHARS - 1))
                        ? MAX_MESSAGE_CHARS - 1 : MAX_MESSAGE_CHARS;
                effectiveContent = effectiveContent.substring(0, end);
            }

            if (!moderationPort.isSafe(effectiveContent)) {
                telemetryStatus = "MODERATION_BLOCKED";
                telemetryErrorCode = "AI_MODERATION_BLOCKED";
                recordCopilotAudit(conversationId, actorUserId, effectiveContent,
                        "BLOCKED: Prompt injection detected", null);
                throw new LocalizedException("AI_MODERATION_BLOCKED", "ai.moderation.blocked");
            }

            SupportedLanguage turnLanguage = MessageLanguageResolver.resolve(effectiveContent, effectiveLanguage);
            boolean isEn = turnLanguage == SupportedLanguage.EN;

            if (idempotencyKey != null && !idempotencyKey.isBlank() && chatIdempotencyService != null) {
                idempotencyClaim = chatIdempotencyService.begin(
                        actorUserId, idempotencyKey.trim(), conversationId, effectiveContent, turnLanguage);
                if (idempotencyClaim.replay()) {
                    routeHolder[0] = "idempotent_replay";
                    return mapper.convertValue(idempotencyClaim.response(), CopilotChatResponse.class);
                }
            }

            // 1. Get or create conversation (Multi-Session Thread)
            CopilotConversation conversation;
            if (conversationId != null) {
                conversation = requireConversationScope(conversationId, actorUserId, actorRole, vendorId);
            } else {
                conversation = insightStore.createCopilotConversation(
                        actorUserId, actorRole, vendorId, turnLanguage.code(),
                        null, contextType, contextId);
            }

            UUID convId = conversation.id();
            if (activeConversationLocks.putIfAbsent(convId, Boolean.TRUE) != null) {
                throw new AiStateConflictException("This conversation is already processing another message");
            }
            lockedConvId = convId;

            if (idempotencyClaim != null) {
                chatIdempotencyService.bind(idempotencyClaim, convId);
            }

            // 2. Auto-generate title if newly created or empty
            insightStore.autoGenerateCopilotTitleIfEmpty(convId, effectiveContent);

            // 3. Append User Message
            insightStore.appendCopilotMessage(convId, "USER", effectiveContent, null, null, true,
                    contextType, contextId, contextLabel);

            List<Map<String, Object>> artifacts = new ArrayList<>();
            List<String> toolsUsed = new ArrayList<>();
            KnowledgeAccessScope knowledgeScope = admin
                    ? KnowledgeAccessScope.admin(actorUserId, KnowledgeAccessScope.fromSecurityContext().permissions())
                    : KnowledgeAccessScope.vendor(actorUserId, vendorId);
            var toolContext = new ToolExecutionContext(turnLanguage, convId, actorUserId, knowledgeScope);
            String attachmentType = contextType != null ? contextType : conversation.contextType();
            UUID attachmentId = contextId != null ? contextId : conversation.contextId();
            String assistantResponse = answer(effectiveContent, admin, vendorId, isEn, toolContext,
                    attachmentType, attachmentId, contextLabel, artifacts, toolsUsed, routeHolder);

            log.info("AI_CHAT_ROUTE_TRACE role={} conversationId={} route={} toolCount={} tools={}",
                    actorRole, convId, routeHolder[0], toolsUsed.size(), toolsUsed);

            // 6. Persist Assistant Message
            String artifactsJson = null;
            try {
                if (!artifacts.isEmpty()) artifactsJson = mapper.writeValueAsString(artifacts);
            } catch (Exception ignored) {}

            String toolsUsedStr = toolsUsed.isEmpty() ? null : String.join(",", toolsUsed);
            insightStore.appendCopilotMessage(convId, "ASSISTANT", assistantResponse, artifactsJson, toolsUsedStr, false);

            CopilotChatResponse response = new CopilotChatResponse(
                    "success",
                    convId,
                    assistantResponse,
                    "ASSISTANT",
                    artifacts,
                    toolsUsed,
                    false
            );
            recordCopilotAudit(convId, actorUserId, effectiveContent,
                    "COPILOT_REPLY role=" + actorRole + " route=" + routeHolder[0],
                    maskIdempotencyKey(idempotencyKey));
            if (idempotencyClaim != null) {
                chatIdempotencyService.complete(
                        idempotencyClaim,
                        mapper.convertValue(response, new TypeReference<Map<String, Object>>() { }));
            }
            return response;
        } catch (RuntimeException ex) {
            if (!"MODERATION_BLOCKED".equals(telemetryStatus)) {
                telemetryStatus = "ERROR";
                telemetryErrorCode = ex.getClass().getSimpleName();
            }
            if (idempotencyClaim != null) {
                try {
                    chatIdempotencyService.fail(idempotencyClaim);
                } catch (Exception failEx) {
                    log.warn("Failed to mark copilot idempotency claim FAILED: {}", failEx.getMessage());
                }
            }
            throw ex;
        } finally {
            if (lockedConvId != null) {
                activeConversationLocks.remove(lockedConvId);
            }
            long elapsedNanos = Math.max(0L, System.nanoTime() - startNanos);
            recordCopilotTelemetry(actorRole, routeHolder[0], telemetryStatus, telemetryErrorCode, elapsedNanos);
        }
    }

    private void recordCopilotAudit(
            UUID conversationId, UUID actorUserId, String requestMessage, String responseMessage, String keyMasked) {
        if (auditLogService == null || conversationId == null) {
            return;
        }
        try {
            auditLogService.logChatAction(conversationId, actorUserId, requestMessage, responseMessage, keyMasked);
        } catch (Exception e) {
            log.error("Failed to record copilot audit log conversationId={}", conversationId, e);
        }
    }

    private void recordCopilotTelemetry(
            String actorRole, String route, String status, String errorCode, long elapsedNanos) {
        String safeRole = actorRole == null ? "unknown" : actorRole;
        long latencyMs = elapsedNanos / 1_000_000L;
        if (telemetryTracker != null) {
            telemetryTracker.record(
                    route,
                    "copilot:" + safeRole.toLowerCase(Locale.ROOT),
                    "copilot",
                    status,
                    latencyMs,
                    null,
                    null,
                    null,
                    errorCode);
        }
        if (meterRegistry != null) {
            Timer.builder("danasea.ai.copilot.turn.latency")
                    .tag("role", safeRole)
                    .tag("route", route != null ? route : "unknown")
                    .tag("status", status)
                    .register(meterRegistry)
                    .record(Duration.ofNanos(elapsedNanos));
        }
    }

    private static String maskIdempotencyKey(String key) {
        if (key == null || key.isBlank()) {
            return null;
        }
        String trimmed = key.trim();
        if (trimmed.length() <= 6) {
            return "***";
        }
        return trimmed.substring(0, 3) + "***" + trimmed.substring(trimmed.length() - 3);
    }

    private String answer(
            String message, boolean admin, UUID vendorId, boolean english, ToolExecutionContext context,
            String attachmentType, UUID attachmentId, String attachmentLabel,
            List<Map<String, Object>> artifacts, List<String> toolsUsed, String[] routeHolder
    ) {
        String intentNormalized = CopilotRequest.normalize(CopilotRequest.stripAttachedContextPrefix(message));
        boolean[] trustedDeterministicGuard = new boolean[]{false};
        boolean[] priorTurnSensitiveCase = new boolean[]{false};
        boolean[] pureSopLookup = new boolean[]{false};
        UUID[] resolvedTargetId = new UUID[]{attachmentId};
        String[] resolvedAttachmentType = new String[]{attachmentType};
        String rawReply = answerCore(message, admin, vendorId, english, context,
                attachmentType, attachmentId, attachmentLabel, artifacts, toolsUsed, routeHolder,
                trustedDeterministicGuard, priorTurnSensitiveCase, pureSopLookup,
                resolvedTargetId, resolvedAttachmentType);
        return admin
                ? enforceAdminDecisionGuardrail(rawReply, intentNormalized, english, artifacts,
                        resolvedTargetId[0], resolvedAttachmentType[0], trustedDeterministicGuard[0],
                        priorTurnSensitiveCase[0], pureSopLookup[0])
                : rawReply;
    }

    private String answerCore(
            String message, boolean admin, UUID vendorId, boolean english, ToolExecutionContext context,
            String attachmentType, UUID attachmentId, String attachmentLabel,
            List<Map<String, Object>> artifacts, List<String> toolsUsed, String[] routeHolder,
            boolean[] trustedDeterministicGuard, boolean[] priorTurnSensitiveCase, boolean[] pureSopLookup,
            UUID[] resolvedTargetId, String[] resolvedAttachmentType
    ) {
        String strippedMessage = CopilotRequest.stripAttachedContextPrefix(message);
        String normalized = CopilotRequest.normalize(message);
        String intentNormalized = CopilotRequest.normalize(strippedMessage);
        LocalDate today = LocalDate.now(TimeRange.VIETNAM_ZONE);
        if (!admin && (CopilotRequest.isOutsideVendorScope(intentNormalized)
                || entityAndToolResolver.isForeignVendorReference(message, intentNormalized, vendorId))) {
            return english
                    ? "I can only show data for your own shop. Platform-wide reports and other vendors' data are available to administrators."
                    : "Tôi chỉ có thể tra cứu số liệu của gian hàng bạn. Báo cáo toàn sàn và số liệu của gian hàng/nhà cung cấp khác dành cho quản trị viên.";
        }
        CopilotTurnExecutionEngine.CopilotTurnState priorState = turnExecutionEngine.extractPriorState(context.conversationId());
        if (admin && priorState.lastTool() != null
                && Set.of("admin_dispute_summarize", "admin_order_risk_assessment").contains(priorState.lastTool())) {
            priorTurnSensitiveCase[0] = true;
        }
        if (!admin && "vendor_review_reply_draft".equals(priorState.lastTool())
                && REVIEW_DRAFT_FOLLOWUP.matcher(intentNormalized).find()) {
            String priorDraft = priorState.lastAssistantMessage() != null ? priorState.lastAssistantMessage() : "";
            String facts = "Previous turn's verified review reply draft (revise/shorten strictly per the vendor's request while staying faithful to that review; NEVER promise refunds, compensation, or auto-publishing — output the revised draft only): "
                    + CopilotTurnExecutionEngine.truncateFact(priorDraft, 1600);
            return turnExecutionEngine.generateText(false, english, context, today, facts, routeHolder);
        }
        var policyReply = policyAnswers.resolve(strippedMessage, context.language(), context.userId(), vendorId, admin,
                "ORDER".equalsIgnoreCase(attachmentType) ? attachmentId : null);
        boolean skipGenericPolicyForPinnedRefund = policyReply != null
                && "get_policy".equals(policyReply.tool())
                && !admin
                && "REFUND".equalsIgnoreCase(attachmentType)
                && attachmentId != null
                && !CopilotRequest.matches(CopilotRequest.words("chinh sach|quy dinh|policy"), intentNormalized);
        if (policyReply != null && !skipGenericPolicyForPinnedRefund) {
            if (policyReply.tool() != null) {
                toolsUsed.add(policyReply.tool());
                if (!policyReply.facts().isEmpty()) {
                    artifacts.add(Map.of("type", "POLICY", "tool", policyReply.tool(), "data", policyReply.facts()));
                }
            }
            trustedDeterministicGuard[0] = true;
            return policyReply.message();
        }
        if (CopilotRequest.isPersonalBooking(intentNormalized)) {
            return english ? "Use the Customer Assistant to find or book a tour."
                    : "Bạn có thể tìm và đặt tour trong Trợ lý khách hàng.";
        }
        if (CopilotRequest.isDateQuestion(intentNormalized) && !CopilotRequest.isRevenue(intentNormalized)
                && !CopilotRequest.isServiceCount(intentNormalized)) {
            var format = DateTimeFormatter.ofPattern(english ? "'Today is' EEEE, MMMM d, uuuu." : "'Hôm nay là' EEEE, dd/MM/uuuu.",
                    english ? Locale.ENGLISH : Locale.forLanguageTag("vi-VN"));
            return today.format(format);
        }

        UUID messageReference = PolicyChatAnswer.reference(message);
        String effectiveAttachmentType = attachmentType;
        UUID effectiveAttachmentId = attachmentId;
        String unresolvedCodeNote = null;
        if (effectiveAttachmentId == null && entityResolver != null) {
            boolean disputeCue = CopilotRequest.matches(AdminDecisionGuardrail.ADMIN_DISPUTE, intentNormalized)
                    || !entityResolver.extractCodes(message, Set.of("DISP")).isEmpty();
            if (admin) {
                if (disputeCue) {
                    var resolvedDispute = entityResolver.resolveDisputeForAdmin(message);
                    if (resolvedDispute.isPresent()) {
                        effectiveAttachmentType = "DISPUTE";
                        effectiveAttachmentId = resolvedDispute.get();
                    }
                }
                if (effectiveAttachmentId == null) {
                    var resolvedVendor = entityResolver.resolveVendorId(message);
                    if (resolvedVendor.isPresent()) {
                        effectiveAttachmentType = "VENDOR";
                        effectiveAttachmentId = resolvedVendor.get();
                        if (messageReference == null) messageReference = effectiveAttachmentId;
                    }
                }
                if (effectiveAttachmentId == null) {
                    var resolvedService = entityResolver.resolveServiceId(message);
                    if (resolvedService.isPresent()) {
                        effectiveAttachmentType = "SERVICE";
                        effectiveAttachmentId = resolvedService.get();
                        if (messageReference == null) messageReference = effectiveAttachmentId;
                    }
                }
                if (effectiveAttachmentId == null) {
                    var resolvedOrder = entityResolver.resolveOrderForAdmin(message);
                    if (resolvedOrder.isPresent()) {
                        var ord = resolvedOrder.get();
                        effectiveAttachmentType = "ORDER";
                        effectiveAttachmentId = ord.subOrderId() != null ? ord.subOrderId() : ord.masterOrderId();
                        if (messageReference == null) {
                            messageReference = effectiveAttachmentId;
                        }
                    } else if (entityAndToolResolver.hasExplicitOrderOrDisputeRef(message, intentNormalized)) {
                        unresolvedCodeNote = "The order/dispute code mentioned by the user was NOT found in the platform database; say so clearly and do not guess or invent details.";
                    }
                }
            } else if (vendorId != null) {
                if (disputeCue) {
                    var resolvedDispute = entityResolver.resolveDisputeForVendor(vendorId, message);
                    if (resolvedDispute.isPresent()) {
                        effectiveAttachmentType = "DISPUTE";
                        effectiveAttachmentId = resolvedDispute.get();
                    }
                }
                if (effectiveAttachmentId == null && !entityResolver.extractCodes(message, Set.of("REV")).isEmpty()) {
                    var resolvedReview = entityResolver.resolveReviewForVendor(vendorId, message);
                    if (resolvedReview.isPresent()) {
                        effectiveAttachmentType = "REVIEW";
                        effectiveAttachmentId = resolvedReview.get();
                        if (messageReference == null) messageReference = effectiveAttachmentId;
                    }
                }
                if (effectiveAttachmentId == null && !entityResolver.extractCodes(message, Set.of("SRV", "SVC")).isEmpty()) {
                    var resolvedService = entityResolver.resolveServiceId(message);
                    if (resolvedService.isPresent()) {
                        effectiveAttachmentType = "SERVICE";
                        effectiveAttachmentId = resolvedService.get();
                        if (messageReference == null) messageReference = effectiveAttachmentId;
                    }
                }
                if (effectiveAttachmentId == null && !entityResolver.extractCodes(message, Set.of("REF")).isEmpty()) {
                    var resolvedRefund = entityResolver.resolveRefundId(vendorId, message);
                    if (resolvedRefund.isPresent()) {
                        effectiveAttachmentType = "REFUND";
                        effectiveAttachmentId = resolvedRefund.get();
                    }
                }
                if (effectiveAttachmentId == null && !entityResolver.extractCodes(message, Set.of("PAYV", "PAY")).isEmpty()) {
                    var resolvedPayout = entityResolver.resolvePayoutId(vendorId, message);
                    if (resolvedPayout.isPresent()) {
                        effectiveAttachmentType = "PAYOUT";
                        effectiveAttachmentId = resolvedPayout.get();
                    }
                }
                if (effectiveAttachmentId == null && !entityResolver.extractCodes(message, Set.of("EQP", "EQ")).isEmpty()) {
                    var resolvedEqp = entityResolver.resolveEquipmentForVendor(vendorId, message);
                    if (resolvedEqp.isPresent()) {
                        effectiveAttachmentType = "EQUIPMENT";
                        effectiveAttachmentId = resolvedEqp.get();
                    }
                }
                if (effectiveAttachmentId == null && !entityResolver.extractCodes(message, Set.of("SLOT")).isEmpty()) {
                    var resolvedSlot = entityResolver.resolveSlotId(message);
                    if (resolvedSlot.isPresent()) {
                        effectiveAttachmentType = "SLOT";
                        effectiveAttachmentId = resolvedSlot.get();
                    }
                }
                if (effectiveAttachmentId == null) {
                    var resolvedOrder = entityResolver.resolveOrderForVendor(vendorId, message);
                    if (resolvedOrder.isPresent()) {
                        var ord = resolvedOrder.get();
                        effectiveAttachmentType = "ORDER";
                        effectiveAttachmentId = ord.subOrderId() != null ? ord.subOrderId() : ord.masterOrderId();
                        if (messageReference == null) {
                            messageReference = effectiveAttachmentId;
                        }
                    } else if (entityAndToolResolver.hasExplicitOrderOrDisputeRef(message, intentNormalized)) {
                        unresolvedCodeNote = "The order/dispute code mentioned by the user was NOT found in this vendor's shop; say so clearly and do not guess or invent details.";
                    }
                }
            }
        }
        if (effectiveAttachmentId != null) {
            resolvedTargetId[0] = effectiveAttachmentId;
        }
        if (effectiveAttachmentType != null) {
            resolvedAttachmentType[0] = effectiveAttachmentType;
        }
        String ruleReply = resolveOperationalRuleReply(intentNormalized, admin, vendorId, english,
                effectiveAttachmentType, effectiveAttachmentId, messageReference, context, artifacts, toolsUsed);
        if (ruleReply != null) {
            trustedDeterministicGuard[0] = true;
            return ruleReply;
        }

        boolean sopLookupQuery = entityAndToolResolver.isGeneralSopLookup(
                strippedMessage, normalized, intentNormalized, admin, effectiveAttachmentId, messageReference,
                toolInvocationHelper.isKnowledgeEnabled(admin));
        String tool = sopLookupQuery
                ? null
                : entityAndToolResolver.selectTool(intentNormalized, admin, message, effectiveAttachmentType, effectiveAttachmentId);
        if (!sopLookupQuery && admin && KnowledgeCitationService.GMV_OR_SALES.matcher(intentNormalized).find()
                && KnowledgeCitationService.PAYOUT_TERMS.matcher(intentNormalized).find()
                && !CopilotRequest.matches(CopilotRequest.words("chan doan|canh bao|diagnostic|alerts?|warning"), intentNormalized)) {
            String sop = attachRelevantSopIfNeeded(
                    "doanh so gmv chi tra payout ky doi soat admin", true, "admin_revenue_timeseries", context, artifacts, toolsUsed);
            StringBuilder base = new StringBuilder(english
                    ? "NO — higher current-month GMV / gross sales does NOT automatically mean higher vendor payouts. "
                      + "GMV reflects confirmed gross bookings in the sales period, whereas vendor payouts depend on completed slots, commission/discount deductions, refunds, dispute/7-day holds, and settlement cutoffs (which differ by period). "
                      + "Inspect the settlement/payout report for the matching payout period instead of inferring payouts from GMV."
                    : "KHÔNG — doanh số/GMV tháng này cao hơn KHÔNG có nghĩa là tiền đã chi trả (payout) cho vendor cũng cao hơn. "
                      + "GMV phản ánh tổng giá trị đặt chỗ trong kỳ bán, còn payout phụ thuộc ca đã hoàn thành, khấu trừ hoa hồng/giảm giá, đơn hoàn tiền, tạm giữ tranh chấp hoặc cửa sổ 7 ngày và chu kỳ đối soát khác với kỳ bán. "
                      + "Cần kiểm tra trực tiếp báo cáo kỳ đối soát và payout thay vì suy diễn từ GMV.");
            if (adminToolMap.containsKey("admin_revenue_timeseries")) {
                try {
                    TimeRange monthPeriod = TimeRange.of(today.withDayOfMonth(1), today);
                    String revArgs = mapper.createObjectNode()
                            .put("from", monthPeriod.getFrom().toString())
                            .put("to", monthPeriod.getTo().toString())
                            .put("groupBy", "DAY")
                            .toString();
                    JsonNode revData = runToolAndCollectArtifact(
                            "admin_revenue_timeseries", revArgs, adminToolMap, context, artifacts, toolsUsed);
                    if (revData != null && revData.isArray() && !revData.isEmpty()) {
                        base.append("\n\n").append(CopilotReportAnswer.adminRevenue(revData, monthPeriod, normalized, english));
                    }
                } catch (RuntimeException ignored) { }
            }
            trustedDeterministicGuard[0] = true;
            return appendSopGuidanceNote(base.toString(), sop, english);
        }
        if (!sopLookupQuery && admin && "admin_booking_cancellation_breakdown".equals(tool)
                && "admin_vendor_diagnostics".equals(priorState.lastTool())
                && priorState.lastVendorId() != null
                && !CopilotRequest.matches(CopilotRequest.words("toan san|toan nen tang|tat ca|platform|all vendors"), intentNormalized)) {
            tool = "admin_vendor_diagnostics";
        }
        if (!sopLookupQuery && tool == null && CopilotRequest.isPeriodFollowUp(intentNormalized)) {
            String revenueTool = admin ? "admin_revenue_timeseries" : "vendor_dashboard_summary";
            if (turnExecutionEngine.lastReplyUsedTool(context.conversationId(), revenueTool)) tool = revenueTool;
        }
        if (!sopLookupQuery && tool == null && priorState.lastTool() != null) {
            if (!admin && "vendor_slot_advisor".equals(priorState.lastTool())
                    && CopilotEntityAndToolResolver.SLOT_HORIZON.matcher(intentNormalized).find()) {
                tool = "vendor_slot_advisor";
            } else if (admin && "admin_revenue_timeseries".equals(priorState.lastTool())
                    && CopilotRequest.matches(CopilotRequest.words("chuoi thoi gian|theo ngay|theo tuan|theo thang|chi tiet|timeseries|daily|weekly"), intentNormalized)) {
                tool = "admin_revenue_timeseries";
            }
        }

        boolean explicitUiAttachment = attachmentType != null && attachmentId != null;
        boolean hasAttachment = effectiveAttachmentType != null && effectiveAttachmentId != null;
        boolean compoundRequest = !sopLookupQuery && !explicitUiAttachment && unresolvedCodeNote == null
                && turnExecutionEngine.isCompoundCopilotRequest(intentNormalized, admin, message);
        if (compoundRequest) {
            String hybridReply = turnExecutionEngine.executeCopilotToolLoop(admin, vendorId, english, context, today,
                    priorState, artifacts, toolsUsed, routeHolder);
            if (hybridReply != null && !hybridReply.isBlank() && toolsUsed.size() >= 2) {
                return hybridReply;
            }
            String deterministicCompound = turnExecutionEngine.executeDeterministicCompoundChain(
                    message, strippedMessage, normalized, intentNormalized, admin, vendorId, english,
                    context, today, priorState, effectiveAttachmentType, effectiveAttachmentId,
                    artifacts, toolsUsed, routeHolder);
            if (deterministicCompound != null && !deterministicCompound.isBlank()) {
                return deterministicCompound;
            }
            if (hybridReply != null && !hybridReply.isBlank()) {
                return hybridReply;
            }
        }

        if (!sopLookupQuery && tool == null && !hasAttachment && unresolvedCodeNote == null && priorState.hasPriorAssistantTurn()
                && !CopilotRequest.hasAmbiguousPeriodReference(message, normalized)) {
            if (!admin && "vendor_review_coaching".equals(priorState.lastTool())
                    && CopilotRequest.matches(CopilotRequest.words("tieu cuc|phan anh|che|khong hai long|kem|negative|complaint|weakness"), intentNormalized)) {
                var coachingArgs = mapper.createObjectNode();
                if (priorState.lastServiceId() != null) {
                    coachingArgs.put("serviceId", priorState.lastServiceId().toString());
                }
                JsonNode data = runToolAndCollectArtifact("vendor_review_coaching", coachingArgs.toString(),
                        vendorToolMap, context, artifacts, toolsUsed);
                if (data != null) {
                    String facts = "Verified vendor_review_coaching JSON (focus strictly on negative feedback / complaints / low-scoring pillars; never invent complaints not present here): "
                            + CopilotTurnExecutionEngine.truncateFact(data.toString(), 3200);
                    return turnExecutionEngine.generateText(false, english, context, today, facts, routeHolder);
                }
            }
            if (priorState.lastArtifactsFacts() != null && !priorState.lastArtifactsFacts().isBlank()) {
                return turnExecutionEngine.generateText(admin, english, context, today,
                        "Verified data from the previous turn's tool calls (answer strictly from these facts; do not invent numbers or unsupported features): "
                                + priorState.lastArtifactsFacts(),
                        routeHolder);
            }
        }

        if (tool == null) {
            String facts = describeAttachment(admin, vendorId, effectiveAttachmentType, effectiveAttachmentId, attachmentLabel);
            if (facts == null && unresolvedCodeNote != null) {
                facts = unresolvedCodeNote;
            } else if (facts == null && sopLookupQuery) {
                if (!admin && CopilotEntityAndToolResolver.isReviewResponseHowToCue(intentNormalized)) {
                    facts = attachRelevantSopIfNeeded(intentNormalized, false, null, context, artifacts, toolsUsed);
                }
                if (facts == null || facts.isBlank()) {
                    facts = lookupKnowledgeFacts(strippedMessage, context, artifacts, toolsUsed);
                }
                boolean needsCanonicalSop = facts == null
                        || (!admin && CopilotEntityAndToolResolver.isLateCheckinDisputeProcedureCue(intentNormalized));
                if (needsCanonicalSop) {
                    String targetedSop = attachRelevantSopIfNeeded(intentNormalized, admin, null, context, artifacts, toolsUsed);
                    facts = knowledgeCitationService.mergeKnowledgeFactBlocks(facts, targetedSop);
                }
                if (facts == null || facts.isBlank()) {
                    return english ? "I couldn't verify this in the documents available to your role."
                            : "Tôi chưa tìm thấy căn cứ trong tài liệu mà vai trò của bạn được phép truy cập.";
                }
                pureSopLookup[0] = effectiveAttachmentId == null
                        && (toolsUsed.isEmpty()
                            || (toolsUsed.size() == 1 && SearchKnowledgeTool.NAME.equals(toolsUsed.getFirst())));
            } else {
                String sop = attachRelevantSopIfNeeded(intentNormalized, admin, null, context, artifacts, toolsUsed);
                if (sop != null) {
                    facts = facts == null ? sop : facts + "\n\n" + sop;
                }
            }
            return turnExecutionEngine.generateText(admin, english, context, today, facts, routeHolder);
        }

        return singleToolDispatcher.dispatch(
                tool, message, strippedMessage, normalized, intentNormalized, admin, english, vendorId, today,
                effectiveAttachmentType, effectiveAttachmentId, messageReference, priorState,
                context, artifacts, toolsUsed, trustedDeterministicGuard);
    }

    private String resolveOperationalRuleReply(
            String normalized, boolean admin, UUID vendorId, boolean english,
            String attachmentType, UUID attachmentId, UUID messageReference,
            ToolExecutionContext context, List<Map<String, Object>> artifacts, List<String> toolsUsed
    ) {
        return operationalRuleHandler.resolve(
                normalized, admin, vendorId, english, attachmentType, attachmentId, messageReference,
                context, artifacts, toolsUsed,
                this::attachRelevantSopIfNeeded,
                entityAndToolResolver::findMentionedService);
    }

    private String describeAttachment(boolean admin, UUID vendorId, String attachmentType, UUID attachmentId,
                                      String attachmentLabel) {
        return attachmentDescriber.describe(admin, vendorId, attachmentType, attachmentId, attachmentLabel);
    }

    private String attachRelevantSopIfNeeded(
            String intentNormalized,
            boolean admin,
            String selectedTool,
            ToolExecutionContext context,
            List<Map<String, Object>> artifacts,
            List<String> toolsUsed
    ) {
        return toolInvocationHelper.attachRelevantSopIfNeeded(
                intentNormalized, admin, selectedTool, context, artifacts, toolsUsed);
    }

    private String appendSopGuidanceNote(String baseReply, String sopFacts, boolean english) {
        return knowledgeCitationService.appendSopGuidanceNote(baseReply, sopFacts, english);
    }

    String enforceAdminDecisionGuardrail(
            String reply,
            String intentNormalized,
            boolean english,
            List<Map<String, Object>> artifacts,
            UUID targetEntityId,
            String attachmentType,
            boolean trustedDeterministicGuard
    ) {
        return enforceAdminDecisionGuardrail(
                reply, intentNormalized, english, artifacts, targetEntityId, attachmentType,
                trustedDeterministicGuard, false);
    }

    String enforceAdminDecisionGuardrail(
            String reply,
            String intentNormalized,
            boolean english,
            List<Map<String, Object>> artifacts,
            UUID targetEntityId,
            String attachmentType,
            boolean trustedDeterministicGuard,
            boolean priorTurnSensitiveCase
    ) {
        return enforceAdminDecisionGuardrail(
                reply, intentNormalized, english, artifacts, targetEntityId, attachmentType,
                trustedDeterministicGuard, priorTurnSensitiveCase, false);
    }

    String enforceAdminDecisionGuardrail(
            String reply,
            String intentNormalized,
            boolean english,
            List<Map<String, Object>> artifacts,
            UUID targetEntityId,
            String attachmentType,
            boolean trustedDeterministicGuard,
            boolean priorTurnSensitiveCase,
            boolean pureSopLookup
    ) {
        CopilotRouteKind routeKind = pureSopLookup
                ? CopilotRouteKind.PURE_SOP_LOOKUP
                : CopilotRouteKind.LLM_TOOL_LOOP;
        return adminDecisionGuardrail.enforce(
                reply, intentNormalized, english, artifacts, targetEntityId, attachmentType,
                trustedDeterministicGuard, priorTurnSensitiveCase, routeKind);
    }

    private String lookupKnowledgeFacts(
            String query,
            ToolExecutionContext context,
            List<Map<String, Object>> artifacts,
            List<String> toolsUsed) {
        return toolInvocationHelper.lookupKnowledgeFacts(query, context, artifacts, toolsUsed);
    }

    private String executeToolRawAndCollect(
            String toolName, String args, Map<String, ToolExecutor> activeTools,
            ToolExecutionContext context, List<Map<String, Object>> artifacts, List<String> toolsUsed
    ) {
        return toolInvocationHelper.executeToolRawAndCollect(
                toolName, args, activeTools, context, artifacts, toolsUsed);
    }

    private void collectKnowledgeSources(
            JsonNode result,
            List<Map<String, Object>> artifacts,
            boolean adminRole,
            boolean weatherQuery
    ) {
        knowledgeCitationService.collectKnowledgeSources(result, artifacts, adminRole, weatherQuery);
    }

    private JsonNode runToolAndCollectArtifact(
            String toolName, String args, Map<String, ToolExecutor> activeTools,
            ToolExecutionContext context, List<Map<String, Object>> artifacts, List<String> toolsUsed
    ) {
        return toolInvocationHelper.runToolAndCollectArtifact(
                toolName, args, activeTools, context, artifacts, toolsUsed);
    }
}