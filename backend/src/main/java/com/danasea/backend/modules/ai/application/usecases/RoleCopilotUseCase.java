package com.danasea.backend.modules.ai.application.usecases;

import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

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
import com.danasea.backend.modules.ai.domain.models.KnowledgeAccessScope;
import com.danasea.backend.modules.ai.domain.services.MessageLanguageResolver;
import com.danasea.backend.modules.ai.infrastructure.knowledge.AiKnowledgeProperties;
import com.danasea.backend.modules.report.domain.models.TimeRange;
import com.danasea.backend.shared.i18n.LocalizedException;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import com.danasea.backend.shared.util.DisplayCodeFormatter;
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

    private static final Pattern REVIEW_DRAFT_FOLLOWUP = CopilotRequest.words(
            "viet lai|ngan hon|rut gon|sua lai|dieu chinh|giong|than thien|lich su|khong hua|"
                    + "rewrite|revise|edit|adjust|shorter|concise|tone|friendly|polite|no refund promise|do not promise");
    private static final Pattern SINGULAR_VENDOR_DEMONSTRATIVE = Pattern.compile(
            "\\b(?:nha cung cap|vendor|doi tac|partner|gian hang|shop)\\s+(?:nay|do|ay)\\b"
                    + "|\\b(?:this|that)\\s+(?:vendor|partner|shop)\\b");
    private static final Pattern LISTING_DEMONSTRATIVE_ONLY = Pattern.compile(
            "\\b(?:dich vu|bai dang|mo ta|listing|service)(?:\\s+(?:dich vu|bai dang))?\\s+(?:nay|do|ay)\\b"
                    + "|\\b(?:this|that)\\s+(?:service|listing|description)\\b");
    private static final Pattern LISTING_AUDIT_ONLY = CopilotRequest.words("thieu|con thieu|kiem tra|check|missing|audit");
    private static final Pattern LISTING_REWRITE_REQUEST = CopilotRequest.words(
            "viet lai|soan|tao mo ta|sua mo ta|cai thien|rewrite|draft|improve my|optimize my|score my");
    private static final Pattern CREATE_RISK_CASE = CopilotRequest.words(
            "tao case|lap case|danh gia moi|tao danh gia|create assessment|create case|run risk");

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
    private AiEntityReferenceResolver entityResolver;
    @Autowired(required = false)
    private AiEvalFaultInjector evalFaultInjector;
    private SearchKnowledgeTool searchKnowledgeTool;
    private AiKnowledgeProperties knowledgeProperties;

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
        return insightStore.listCopilotMessages(id);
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
        try (var budget = AiExecutionBudget.open(AiExecutionBudget.LLM_REQUEST_TIMEOUT, 6)) {
            return processWithinBudget(actorUserId, actorRole, vendorId, conversationId, messageContent,
                    contextType, contextId, contextLabel, language);
        }
    }

    private CopilotChatResponse processWithinBudget(
            UUID actorUserId, String actorRole, UUID vendorId, UUID conversationId,
            String messageContent, String contextType, UUID contextId, String contextLabel, SupportedLanguage language
    ) {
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
            throw new LocalizedException("AI_MODERATION_BLOCKED", "ai.moderation.blocked");
        }

        // 1. Get or create conversation (Multi-Session Thread)
        SupportedLanguage turnLanguage = MessageLanguageResolver.resolve(effectiveContent, effectiveLanguage);
        boolean isEn = turnLanguage == SupportedLanguage.EN;
        CopilotConversation conversation;
        if (conversationId != null) {
            conversation = requireConversationScope(conversationId, actorUserId, actorRole, vendorId);
        } else {
            conversation = insightStore.createCopilotConversation(
                    actorUserId, actorRole, vendorId, turnLanguage.code(),
                    null, contextType, contextId);
        }

        UUID convId = conversation.id();

        // 2. Auto-generate title if newly created or empty
        insightStore.autoGenerateCopilotTitleIfEmpty(convId, effectiveContent);

        // 3. Append User Message
        insightStore.appendCopilotMessage(convId, "USER", effectiveContent, null, null, true,
                contextType, contextId, contextLabel);

        List<Map<String, Object>> artifacts = new ArrayList<>();
        List<String> toolsUsed = new ArrayList<>();
        String[] routeHolder = {"fast_path"};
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

        return new CopilotChatResponse(
                "success",
                convId,
                assistantResponse,
                "ASSISTANT",
                artifacts,
                toolsUsed,
                false
        );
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
                facts = lookupKnowledgeFacts(strippedMessage, context, artifacts, toolsUsed);
                if (facts == null) {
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

        attachmentType = effectiveAttachmentType;
        attachmentId = effectiveAttachmentId;
        var args = mapper.createObjectNode();
        if ("admin_dispute_summarize".equals(tool)) {
            UUID disputeId = "DISPUTE".equalsIgnoreCase(attachmentType) && attachmentId != null
                    ? attachmentId
                    : (messageReference != null ? messageReference : entityAndToolResolver.resolveDisputeId(message, attachmentType, attachmentId));
            if (disputeId == null && entityResolver != null) {
                disputeId = entityResolver.resolveDisputeForAdmin(message).orElse(null);
            }
            if (disputeId == null) {
                if (KnowledgeCitationService.CHECKIN_CONFLICT.matcher(normalized).find() || CopilotEntityAndToolResolver.DISPUTE_SUMMARY.matcher(normalized).find()) {
                    return english
                            ? "Dispute conflict verification methodology (customer 'not served' claim vs vendor 'checked in' claim):\n"
                            + "1. Inspect QR check-in scan logs (HMAC-SHA256 signature), verified scan timestamp, scanning vendor device/account, and valid check-in window.\n"
                            + "2. Cross-check slot operational status, departure manifest, and when the customer filed the complaint.\n"
                            + "3. Collect corroborated evidence from both sides (messages, pier/beach pickup proof). NEVER side with either party or auto-refund without verified evidence. Attach the dispute case or provide its ID to extract the exact timeline."
                            : "Quy trình đối soát mâu thuẫn tranh chấp (khách báo chưa được phục vụ nhưng vendor báo đã check-in):\n"
                            + "1. Đối chiếu log quét mã QR check-in (chữ ký HMAC-SHA256), thời điểm quét check-in thực tế, tài khoản/thiết bị vendor thực hiện và cửa sổ check-in hợp lệ trước giờ khởi hành.\n"
                            + "2. Đối chiếu trạng thái vận hành của ca dịch vụ, danh sách hành khách/nhật ký xuất bến và thời điểm phát sinh khiếu nại.\n"
                            + "3. Thu thập bằng chứng từ cả hai phía (tin nhắn điều phối, hình ảnh/biên nhận điểm đón). Tuyệt đối KHÔNG tự động kết luận nghiêng về một bên hay tự động hoàn tiền khi chưa xác minh đủ bằng chứng. Hãy đính kèm hồ sơ tranh chấp hoặc cung cấp mã để tôi trích xuất timeline chi tiết.";
                }
                return english ? "Which dispute should I review? Attach it or provide its ID."
                        : "Bạn muốn xem hồ sơ tranh chấp nào? Hãy đính kèm hồ sơ hoặc cung cấp mã.";
            }
            args.put("disputeId", disputeId.toString());
        }
        if ("admin_order_risk_assessment".equals(tool)) {
            UUID caseId = ("RISK_CASE".equalsIgnoreCase(attachmentType)
                    || "ASSESSMENT_CASE".equalsIgnoreCase(attachmentType)
                    || "CASE".equalsIgnoreCase(attachmentType)) ? attachmentId : null;
            UUID orderId = "ORDER".equalsIgnoreCase(attachmentType) ? attachmentId : null;
            if (caseId == null && orderId == null && messageReference != null) {
                if (CopilotRequest.matches(CopilotRequest.words("case|ho so"), normalized)) {
                    caseId = messageReference;
                } else {
                    orderId = messageReference;
                }
            }
            if (caseId == null && orderId == null) {
                return english
                        ? "Which order or risk assessment case should I inspect? Attach the order/case or provide its ID so I can show verified observed facts, Velocity 3/5/3 signals, and limitations."
                        : "Bạn muốn xem căn cứ cảnh báo rủi ro của đơn hàng hoặc hồ sơ nào? Hãy đính kèm đơn/hồ sơ hoặc cung cấp mã ID để tôi hiển thị dữ liệu thực tế (observed), tín hiệu Velocity 3/5/3 và giới hạn đánh giá.";
            }
            if (orderId != null) {
                UUID resolvedMasterOrderId = adminAiData.getOrderDetail(orderId)
                        .map(AdminAiDataPort.AdminOrderDetail::masterOrderId)
                        .orElse(orderId);
                args.put("orderId", resolvedMasterOrderId.toString());
            }
            if (caseId != null) args.put("caseId", caseId.toString());
            args.put("createNewAssessment", CopilotRequest.matches(CREATE_RISK_CASE, normalized));
        }
        if ("admin_vendor_diagnostics".equals(tool)) {
            UUID targetVendorId = messageReference != null ? messageReference
                    : "VENDOR".equalsIgnoreCase(attachmentType) ? attachmentId : null;
            if (targetVendorId == null && "admin_vendor_diagnostics".equals(priorState.lastTool())
                    && priorState.lastVendorId() != null
                    && !CopilotRequest.isAllVendors(normalized)
                    && !CopilotRequest.isVendorRanking(normalized)
                    && !CopilotRequest.isVendorStats(normalized)) {
                targetVendorId = priorState.lastVendorId();
            }
            if (targetVendorId != null) args.put("vendorId", targetVendorId.toString());
        }
        if ("vendor_text_assessment".equals(tool) || "admin_text_assessment".equals(tool)) {
            args.put("persist", CopilotRequest.matches(CopilotEntityAndToolResolver.PERSIST_MODERATION, normalized));
            String quoted = entityAndToolResolver.extractQuotedText(message);
            if (!admin && "SERVICE".equalsIgnoreCase(attachmentType) && attachmentId != null) {
                var ownedService = vendorAiData.getService(vendorId, attachmentId);
                if (ownedService.isEmpty()) {
                    return english ? "The attached service is not found in your shop."
                            : "Không tìm thấy dịch vụ đính kèm thuộc gian hàng của bạn.";
                }
                if (quoted != null) {
                    args.put("text", quoted);
                } else if (CopilotRequest.matches(CopilotRequest.words("toi muon them|if i add|co duoc them"), normalized)) {
                    args.put("text", message);
                } else {
                    args.put("serviceId", attachmentId.toString());
                }
            } else {
                args.put("text", quoted != null ? quoted : message);
            }
        }
        if ("vendor_review_reply_draft".equals(tool)) {
            UUID reviewId = messageReference != null ? messageReference
                    : "REVIEW".equalsIgnoreCase(attachmentType) ? attachmentId : null;
            if (reviewId == null) {
                reviewId = entityAndToolResolver.findSingleMatchingReview(vendorId, normalized);
            }
            if (reviewId == null && priorState.lastReviewId() != null) {
                reviewId = priorState.lastReviewId();
            }
            if (reviewId == null) {
                String sop = attachRelevantSopIfNeeded(
                        "phan hoi danh gia review vendor",
                        false, "vendor_review_reply_draft", context, artifacts, toolsUsed);
                String ask = english ? "Provide the review ID, or open the draft action from that review."
                        : "Hãy cung cấp mã đánh giá hoặc mở nút soạn phản hồi ngay trên đánh giá đó.";
                return appendSopGuidanceNote(entityAndToolResolver.appendReviewSafetyCompliance(ask, intentNormalized, english), sop, english);
            }
            args.put("reviewId", reviewId.toString());
        }
        if (!admin && "vendor_service_detail".equals(tool)) {
            UUID serviceId = messageReference != null ? messageReference
                    : "SERVICE".equalsIgnoreCase(attachmentType) ? attachmentId : null;
            if (serviceId == null) {
                serviceId = entityAndToolResolver.findMentionedService(vendorId, normalized, message);
            }
            if (serviceId == null && priorState.lastServiceId() != null) {
                serviceId = priorState.lastServiceId();
            }
            if (serviceId == null) {
                var shopServices = vendorAiData.listAllOwnedServices(vendorId);
                if (shopServices == null || shopServices.isEmpty()) {
                    shopServices = vendorAiData.listServices(vendorId);
                }
                if (shopServices.size() == 1) {
                    serviceId = shopServices.getFirst().id();
                } else {
                    return english
                            ? "Which service would you like to inspect? Please attach the service or specify its ID/name."
                            : "Bạn muốn tra cứu chi tiết hoặc giá của dịch vụ nào? Hãy ghim dịch vụ đó hoặc nêu rõ mã/tên dịch vụ trong gian hàng.";
                }
            } else if (messageReference != null && vendorAiData.getServiceDetail(vendorId, serviceId).isEmpty()) {
                String srvDisplay = DisplayCodeFormatter.formatWithHash(serviceId, DisplayCodeFormatter.PREFIX_SERVICE);
                return english
                        ? "Service %s was not found in your shop or is outside your vendor scope.".formatted(srvDisplay)
                        : "Không tìm thấy dịch vụ %s trong gian hàng của bạn hoặc dịch vụ không thuộc phạm vi quản lý của bạn.".formatted(srvDisplay);
            }
            args.put("serviceId", serviceId.toString());
        }
        if (!admin && Set.of("vendor_review_coaching", "vendor_optimize_listing", "vendor_slot_advisor").contains(tool)) {
            UUID serviceId = messageReference != null ? messageReference
                    : "SERVICE".equalsIgnoreCase(attachmentType) ? attachmentId : null;
            if (serviceId == null && normalized.length() > 20) {
                serviceId = entityAndToolResolver.findMentionedService(vendorId, normalized, message);
            }
            if (serviceId == null && priorState.lastServiceId() != null
                    && ("vendor_optimize_listing".equals(tool) || LISTING_DEMONSTRATIVE_ONLY.matcher(intentNormalized).find())) {
                serviceId = priorState.lastServiceId();
            }
            if ("vendor_optimize_listing".equals(tool) && serviceId == null) {
                boolean questionWithoutRewrite = strippedMessage.endsWith("?")
                        && !LISTING_REWRITE_REQUEST.matcher(intentNormalized).find();
                if ((normalized.length() > 20 && LISTING_AUDIT_ONLY.matcher(intentNormalized).find())
                        || LISTING_DEMONSTRATIVE_ONLY.matcher(intentNormalized).find()
                        || questionWithoutRewrite) {
                    return english ? "Attach a service from your shop or provide its service ID/name so I can optimize its actual listing."
                            : "Hãy đính kèm dịch vụ thuộc gian hàng hoặc cung cấp mã/tên dịch vụ (hoặc dán tiêu đề và mô tả bản nháp) để tôi xem đúng nội dung bài đăng.";
                }
                if (normalized.length() > 20) {
                    args.put("title", strippedMessage);
                    args.put("description", strippedMessage);
                }
            }
            if (serviceId != null) args.put("serviceId", serviceId.toString());
        }
        LocalDate slotTargetDate = null;
        if ("vendor_slot_advisor".equals(tool)) {
            var horizon = CopilotEntityAndToolResolver.SLOT_HORIZON.matcher(intentNormalized);
            if (horizon.find()) {
                int days = Integer.parseInt(horizon.group(1));
                if (days < 1 || days > 14) return english ? "Choose a slot advisory period between 1 and 14 days."
                        : "Hãy chọn khoảng thời gian cố vấn từ 1 đến 14 ngày.";
                args.put("horizonDays", days);
            } else {
                slotTargetDate = CopilotRequest.slotTargetDate(strippedMessage, intentNormalized, today);
                if (slotTargetDate != null) {
                    long delta = ChronoUnit.DAYS.between(today, slotTargetDate);
                    if (delta < 0 || delta > 14) {
                        return english ? "Choose a slot advisory date within the next 14 days."
                                : "Hãy chọn ngày tra cứu ca trong vòng 14 ngày tới.";
                    }
                    args.put("horizonDays", Math.max(1, (int) delta + 1));
                    args.put("targetDate", slotTargetDate.toString());
                } else {
                    args.put("horizonDays", 7);
                }
            }
        }

        TimeRange period = null;
        if (Set.of("admin_revenue_timeseries", "vendor_dashboard_summary",
                "admin_booking_cancellation_breakdown", "admin_vendor_diagnostics").contains(tool)) {
            if (CopilotRequest.hasAmbiguousPeriodReference(message, normalized) && priorState.lastPeriod() == null) {
                return english
                        ? "Which exact month or date range would you like to analyze? Please specify the period (e.g. October 2026 or 2026-10-01 to 2026-10-31)."
                        : "Bạn muốn xem báo cáo cho tháng hoặc khoảng thời gian cụ thể nào? Vui lòng nêu rõ mốc thời gian (ví dụ: tháng 10/2026 hoặc từ 2026-10-01 đến 2026-10-31).";
            }
            if (!CopilotRequest.hasExplicitPeriod(message, normalized) && priorState.lastPeriod() != null) {
                period = priorState.lastPeriod();
            } else {
                try {
                    period = CopilotRequest.revenuePeriod(message, normalized, today);
                } catch (DateTimeException | IllegalArgumentException exception) {
                    return english ? "Please enter a valid reporting period."
                            : "Vui lòng nhập khoảng ngày báo cáo hợp lệ.";
                }
            }
            if ("admin_revenue_timeseries".equals(tool) && CopilotRequest.comparesMonths(normalized)) {
                trustedDeterministicGuard[0] = true;
                return turnExecutionEngine.compareAdminRevenue(today, english, tool, context, artifacts, toolsUsed);
            }
            args.put("from", period.getFrom().toString()).put("to", period.getTo().toString());

            if ("admin_vendor_diagnostics".equals(tool) && !args.has("vendorId")) {
                Integer limit = CopilotRequest.extractTopLimit(normalized);
                boolean isCompare = CopilotRequest.isVendorCompare(normalized);
                List<AdminAiDataPort.VendorDiagnosticItem> allVendors;
                try {
                    allVendors = adminAiData.getVendorDiagnostics(today, today, null);
                } catch (Exception e) {
                    allVendors = List.of();
                }
                List<AdminAiDataPort.VendorDiagnosticItem> matchedVendors = entityAndToolResolver.findMatchingVendors(normalized, allVendors);
                if (isCompare) {
                    if (matchedVendors.size() < 2) {
                        return english
                                ? "Please specify at least two vendor names to compare."
                                : "Vui lòng chỉ định rõ ít nhất hai đối tác cần so sánh doanh thu.";
                    }
                    var arr = args.putArray("vendorIds");
                    for (var v : matchedVendors) {
                        arr.add(v.vendorId().toString());
                    }
                } else if (matchedVendors.size() == 1 && limit == null && !CopilotRequest.isVendorStats(normalized)) {
                    args.put("vendorId", matchedVendors.get(0).vendorId().toString());
                } else if (matchedVendors.size() > 1 && limit == null
                        && !CopilotRequest.isVendorStats(normalized) && !CopilotRequest.isVendorRanking(normalized)) {
                    String names = matchedVendors.stream().map(AdminAiDataPort.VendorDiagnosticItem::businessName).limit(3).toList().toString();
                    return english
                            ? "Multiple matching vendors found: %s. Please specify the exact full name.".formatted(names)
                            : "Tìm thấy nhiều đối tác phù hợp: %s. Vui lòng nhập tên đầy đủ của đối tác.".formatted(names);
                } else if (matchedVendors.isEmpty() && SINGULAR_VENDOR_DEMONSTRATIVE.matcher(intentNormalized).find()
                        && limit == null && !CopilotRequest.isVendorStats(normalized) && !CopilotRequest.isAllVendors(normalized)) {
                    if (priorState.lastVendorId() != null) {
                        args.put("vendorId", priorState.lastVendorId().toString());
                    } else {
                        return english
                                ? "Which vendor would you like to diagnose? Please provide the vendor ID or business name."
                                : "Bạn muốn chẩn đoán nhà cung cấp nào? Vui lòng cung cấp mã đối tác (vendorId) hoặc tên doanh nghiệp cụ thể.";
                    }
                } else if (entityAndToolResolver.isExplicitVendorTargeted(normalized) && matchedVendors.isEmpty() && limit == null
                        && !CopilotRequest.isVendorStats(normalized)
                        && !CopilotRequest.isVendorRanking(normalized)
                        && !CopilotRequest.isAllVendors(normalized)) {
                    String candidate = entityAndToolResolver.extractVendorQueryName(message, normalized);
                    return english
                            ? "Vendor '%s' not found on the system. Please verify the vendor name.".formatted(candidate)
                            : "Không tìm thấy đối tác '%s' trên hệ thống. Vui lòng kiểm tra lại tên đối tác.".formatted(candidate);
                } else if (limit != null) {
                    args.put("limit", limit);
                }
            }
        }

        JsonNode data = runToolAndCollectArtifact(tool, args.toString(), admin ? adminToolMap : vendorToolMap,
                context, artifacts, toolsUsed);
        if (data == null) {
            if ("admin_order_risk_assessment".equals(tool) && args.hasNonNull("orderId")) {
                try {
                    UUID requestedOrderId = UUID.fromString(args.get("orderId").asText());
                    if (adminAiData.getOrderDetail(requestedOrderId).isEmpty()) {
                        String ordDisplay = DisplayCodeFormatter.formatWithHash(requestedOrderId, DisplayCodeFormatter.PREFIX_ORDER);
                        return english
                                ? "Order %s was not found in the platform database, so no risk assessment can be performed.".formatted(ordDisplay)
                                : "Không tìm thấy đơn hàng %s trên hệ thống nên không thể thực hiện đánh giá rủi ro.".formatted(ordDisplay);
                    }
                } catch (IllegalArgumentException ignored) {}
            }
            return CopilotReportAnswer.unavailable(english);
        }
        if (period != null) {
            artifacts.getLast().put("period", Map.of("from", period.getFrom().toString(), "to", period.getTo().toString()));
        }

        String sopContext = attachRelevantSopIfNeeded(
                intentNormalized, admin, tool, context, artifacts, toolsUsed);

        return switch (tool) {
            case "vendor_dashboard_summary" -> CopilotReportAnswer.vendorRevenue(data, period, normalized, english);
            case "admin_revenue_timeseries" -> {
                trustedDeterministicGuard[0] = true;
                yield appendSopGuidanceNote(
                        CopilotReportAnswer.adminRevenue(data, period, normalized, english), sopContext, english);
            }
            case "admin_booking_cancellation_breakdown" -> {
                trustedDeterministicGuard[0] = true;
                yield CopilotReportAnswer.adminCancellations(data, period, normalized, english);
            }
            case "admin_vendor_diagnostics" -> {
                trustedDeterministicGuard[0] = true;
                yield CopilotReportAnswer.adminVendorDiagnostics(data, period, message, normalized, english);
            }
            case "admin_order_risk_assessment" -> {
                trustedDeterministicGuard[0] = true;
                yield appendSopGuidanceNote(
                        CopilotReportAnswer.adminOrderRiskAssessment(data, english), sopContext, english);
            }
            case "admin_platform_dashboard" -> {
                trustedDeterministicGuard[0] = true;
                yield CopilotReportAnswer.adminPlatformDashboard(data, english);
            }
            case "admin_risk_and_support_queue_overview" -> {
                trustedDeterministicGuard[0] = true;
                yield CopilotReportAnswer.adminQueue(data, english);
            }
            case "admin_dispute_summarize" -> {
                trustedDeterministicGuard[0] = true;
                yield appendSopGuidanceNote(english
                        ? "Dispute evidence summary prepared below (MANUAL_REVIEW_REQUIRED — no refund percentage approved and no refund executed). An administrator must verify both parties' evidence and the applicable policy before deciding."
                        : "Bản tổng hợp bằng chứng tranh chấp ở bên dưới ở trạng thái MANUAL_REVIEW_REQUIRED (chưa duyệt tỷ lệ hoàn và chưa phát lệnh hoàn tiền). Quản trị viên có thẩm quyền phải đối chiếu bằng chứng hai bên và chính sách áp dụng trước khi quyết định.",
                        sopContext, english);
            }
            case "vendor_review_coaching" -> appendSopGuidanceNote(
                    CopilotReportAnswer.vendorReviewCoaching(data, intentNormalized, english), sopContext, english);
            case "vendor_slot_advisor" -> appendSopGuidanceNote(
                    CopilotReportAnswer.vendorSlotAdvisor(data, intentNormalized, slotTargetDate, english), sopContext, english);
            case "vendor_service_detail" -> CopilotReportAnswer.vendorServiceDetail(data, english);
            case "vendor_optimize_listing" -> appendSopGuidanceNote(
                    CopilotReportAnswer.vendorListingOptimization(data, english), sopContext, english);
            case "vendor_text_assessment", "admin_text_assessment" -> {
                if (admin) {
                    trustedDeterministicGuard[0] = true;
                }
                yield CopilotReportAnswer.contentAssessment(data, english);
            }
            case "vendor_review_reply_draft" -> appendSopGuidanceNote(
                    entityAndToolResolver.formatVendorReviewReplyDraft(data, intentNormalized, english), sopContext, english);
            case "vendor_service_count" -> CopilotReportAnswer.vendorServices(data,
                    CopilotRequest.isPublishedCount(intentNormalized), english);
            default -> english ? "I retrieved the operational data. See the details below."
                    : "Tôi đã tra cứu dữ liệu vận hành. Bạn có thể xem chi tiết bên dưới.";
        };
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