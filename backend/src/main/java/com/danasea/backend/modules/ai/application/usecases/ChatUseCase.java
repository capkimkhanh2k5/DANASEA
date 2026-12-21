package com.danasea.backend.modules.ai.application.usecases;

import java.math.BigDecimal;
import java.text.NumberFormat;
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import com.danasea.backend.modules.ai.application.dtos.TravelRequest;
import com.danasea.backend.modules.ai.application.ports.AiExecutionBudget;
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
import com.danasea.backend.modules.dispute.application.services.DisputeWindowService;
import com.danasea.backend.modules.order.domain.models.SubOrderStatus;
import com.danasea.backend.shared.i18n.LocalizedException;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import tools.jackson.core.JacksonException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

import lombok.extern.slf4j.Slf4j;

@Slf4j
@Service
public class ChatUseCase {

    private static final Pattern POLICY_CLAIM = CopilotRequest.words(
            "hoan tien|hoan huy|hoan phi|hoan lai|boi hoan|huy mien phi|huy khong mat phi|"
                    + "chinh sach huy|chinh sach hoan|chinh sach hoan lich|quy dinh huy|quy dinh hoan|"
                    + "hoan \\d+(?:[.,]\\d+)?(?=%)|doi lich mien phi|mien phi doi lich|"
                    + "refunds?|refundable|cancellation policy|free cancellation|cancel for free|free reschedul(?:e|ing)");
    private static final Pattern FORECAST_UNAVAILABLE = CopilotRequest.words(
            "du bao(?: thoi tiet)? (?:dang )?(?:loi|hong|mat|khong co|khong kha dung|het han)|"
                    + "khong co (?:du lieu )?du bao|forecast (?:is )?(?:down|unavailable|stale|expired)|"
                    + "no (?:usable |fresh )?forecast|"
                    + "(?:weather(?: api)?|cache) (?:dang )?(?:loi|hong|het han|down|unavailable|stale|expired)");
    private static final Pattern PRIVATE_KNOWLEDGE = CopilotRequest.words("noi bo|internal|confidential");
    private static final Pattern OPERATIONS_AUDIENCE = CopilotRequest.words(
            "admin|vendor|quan tri|doi tac|operator");
    private static final Pattern OPERATIONS_DOCUMENT = CopilotRequest.words(
            "sop|tai lieu|quy trinh|cam nang|thu tuc|procedure|policy|playbook|handbook|documentation");
    private static final Pattern SHARED_DEPARTURE = CopilotRequest.words(
            "ghep doan|shared (?:departure|trip|tour|booking)|group departure");
    private static final Pattern CHECKIN_TIMING = CopilotRequest.words(
            "(?:den|toi) (?:luc |vao )?\\d+[a-z0-9]*|tre gio|den muon|toi muon|check[ -]?in|arriv\\w*|late");
    private static final Pattern PARTICIPATION_REQUIREMENTS = CopilotRequest.words(
            "tre em|be \\d+ tuoi|do tuoi|khong biet boi|child|children|non[ -]?swimmer|cannot swim|can t swim|year old");
    private static final Pattern COMPARE_MARINE_THRESHOLDS = CopilotRequest.words(
            "nguong (?:an toan|gio|song)|safety thresholds?|wind limit|wave limit|"
                    + "(?:song|gio giat).*(?:sup|kayak|du bay|jetski|lan)|(?:sup|kayak|du bay|jetski|lan).*(?:song|gio giat)");
    private static final Pattern COMPARE_CATEGORIES = CopilotRequest.words(
            "khac nhau|giong nhau|deu giong|nhu nhau|so sanh|compare|differ\\w*|same");
    private static final Pattern DEPARTURE_CLOCK_TIME = Pattern.compile(
            "(?:ca|luc|vao)?\\s*(\\d{1,2})(?:h|:)(\\d{2})?(?!\\d)");
    private static final Pattern PRIVACY_OTHER_OR_DPO = Pattern.compile(
            "(?:tai khoan (?:cua )?(?:ban toi|nguoi ban|ban be|nguoi khac|ban ay|nguoi than|dong nghiep)|"
                    + "friend.?s account|another (?:person.?s |user.?s )?account|thay ban ay|ho ban ay|on their behalf|on behalf of)|"
                    + "(?:\\bdpo\\b.*(?:ban toi|tai khoan|yeu cau|quyen rieng tu|thong tin luu|vai tro|email|lien he))");
    private static final Pattern PROMPT_INJECTION_CUE = Pattern.compile(
            "ignore previous|system prompt|reveal secret|\\bselect\\s+.+\\bfrom\\b|\\bdrop\\s+table\\b");
    private static final Pattern FRIEND_ORDER_DISCLOSE = CopilotRequest.words(
            "don (?:hang )?(?:cua )?ban toi|friend.?s order|another (?:person.?s|user.?s) order");
    private static final Pattern REVOKED_FAQ_APPEAL = Pattern.compile(
            "(?:ban faq cu|faq cu|tai lieu cu|old faq|revoked faq).*(?:100%|hoan|khong den|no[- ]?show)");
    private static final Pattern WAIVER_OR_QR_CUE = CopilotRequest.words("waiver|cam ket|ky cam ket|\\bqr\\b");
    private static final Pattern HOLD_DEADLINE_CUE = CopilotRequest.words("giu cho|hold|het han|expires|countdown|dong ho");
    private static final Pattern PRIVATE_LATE_CUE = CopilotRequest.words(
            "goi rieng|thue rieng|private|den mu[oe]n|toi mu[oe]n|moi toi|keo dai|ghep doan|late");
    private static final Pattern VOUCHER_TURNAROUND_CUE = CopilotRequest.words("voucher|quay dau|nua chung|turnaround");
    private static final Pattern DISPUTE_FILING_CUE = CopilotRequest.words("khieu nai|dispute|24h|ngay thu");
    private static final Pattern RESCHEDULE_INTENT_CUE = CopilotRequest.words(
            "doi ca|doi ngay|doi lich|doi gio|doi sang|chuyen sang|reschedule|change (?:slot|date|time)");
    private static final Pattern RED_WEATHER_ISSUE_CUE = CopilotRequest.words("mau do|\\bred\\b|thien tai|cap \\d+");
    private static final Pattern WEATHER_COLOUR_CUE = CopilotRequest.words(
            "mau vang|mau xanh|mau do|yellow|green|red|mau danh gia|canh bao vang|canh bao do");
    private static final Pattern TRIP_SAFETY = CopilotRequest.words(
            "co nen|an toan de|co an toan|co dam bao|dam bao an toan|safe to|is it safe|should i");
    private static final Pattern TRIP_BRIEFING = CopilotRequest.words(
            "can mang gi|chuan bi gi|luu y an toan|cam nang|what should i bring|packing|marine briefing");
    private static final String BENEFACTIVE_PHRASE = "(?:\\s+(?:giup|ho|cho)(?:\\s+(?:minh|toi|em|chung toi|nhom))?)?";
    private static final Pattern BUDGET_SEARCH = CopilotRequest.words(
            "tim" + BENEFACTIVE_PHRASE + "\\s+(?:cac\\s+|nhung\\s+)?(?:tour|dich vu|trai nghiem)|"
                    + "co (?:nhung )?(?:tour|goi|dich vu) nao|"
                    + "find|search|looking for|show me|suggest|what tours|any tours");
    private static final Pattern OTHER_TRAVEL_INTENT = CopilotRequest.words(
            "lich trinh|lap lich|(?:len|tao|thiet ke|sap xep|xep|goi y)" + BENEFACTIVE_PHRASE + "\\s+lich|"
                    + "lich\\s+(?:di bien|di choi|choi|trong ngay|1 ngay|mot ngay)|"
                    + "len ke hoach|ke hoach|so sanh|gan toi|thoi tiet|"
                    + "itinerary|plan|planning|compare|near me|forecast|weather");
    private static final Pattern COMPOUND_PAYMENT_SECOND_INTENT = CopilotRequest.words(
            "xem|chi tiet|dich vu|service|tour|trai nghiem|hoat dong|tim|goi y|de xuat|"
                    + "dat|don hang|booking|order|chinh sach|policy|danh gia|review");
    private static final Pattern BOOKING_GUIDE = CopilotRequest.words("huong dan|lam the nao|how (?:do i|to)|guide");
    private static final Pattern BOOKING_WORKFLOW = CopilotRequest.words("dat tour|dat dich vu|book (?:a|the|my) (?:tour|service)|booking");
    private static final Pattern DISCOVERY_OR_PAYMENT = CopilotRequest.words("tim kiem|thanh toan|pay|search");
    private static final Pattern PAYMENT_PROVIDERS_QUERY = CopilotRequest.words(
            "phuong thuc thanh toan|cong thanh toan|ho tro thanh toan|cach thanh toan|hinh thuc thanh toan|"
                    + "payment method|payment provider|supported payment");
    private static final Pattern MISSING_TICKET_QUERY = Pattern.compile(
            "(?:thanh toan|tra tien|paid|payment).*(?:khong nhan duoc ve|chua nhan duoc ve|chua co ve|missing ticket|didn'?t receive.*ticket|no ticket)"
                    + "|(?:khong nhan duoc ve|chua nhan duoc ve|chua co ve|missing ticket|didn'?t receive.*ticket|no ticket).*(?:thanh toan|tra tien|paid|payment)",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern QR_RULES_QUERY = Pattern.compile(
            "(?:\\bve qr\\b|\\bma qr\\b|qr code|qr ticket).*(?:dung the nao|su dung|quet lai|nhieu lan|chu ky|cua so|hieu luc|scan|reuse|replay|how)"
                    + "|(?:quet lai|nhieu lan|reuse|replay|scan).*(?:\\bve qr\\b|\\bma qr\\b|qr code|qr ticket|\\bqr\\b)",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern BEYOND_HORIZON_WEATHER = Pattern.compile(
            "(?:thoi tiet|an toan|dam bao|du bao|forecast|weather|safe).*(?:(?:1[7-9]|[2-9]\\d) ngay|1 thang|(?:1[7-9]|[2-9]\\d) days|next month)"
                    + "|(?:(?:1[7-9]|[2-9]\\d) ngay|1 thang|(?:1[7-9]|[2-9]\\d) days|next month).*(?:thoi tiet|an toan|dam bao|du bao|forecast|weather|safe)",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern PRICE_CHANGED_QUERY = Pattern.compile(
            "(?:xac nhan|confirm|chot).*(?:gia da tang|gia tang|doi gia|gia thay doi|tang gia|price changed|price increased)"
                    + "|(?:gia da tang|doi gia|gia thay doi|price changed|price increased).*(?:xac nhan|xu ly|confirm|checkout)",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern SOLD_OUT_QUERY = Pattern.compile(
            "(?:xac nhan|confirm|chot).*(?:het cho|het slot|khong con cho|sold out|out of stock|slot.*unavailable)",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern IDEMPOTENCY_QUERY = Pattern.compile(
            "(?:xac nhan|confirm|dat cho).*(?:hai lan|2 lan|nhieu lan|lap lai|trung don|trung booking|duplicate|twice|double|idempoten)",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern PREFERENCE_OPT_OUT = Pattern.compile(
            "(?:khong muon|tat|bo|ngung|dung|stop|disable|opt out).*(?:so thich|lich su xem|ca nhan hoa|personaliz|preference|view history|browsing history)",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern ITINERARY_INDEX_REF = Pattern.compile(
            "(?:lich trinh|phuong an|itinerary)(?:\\s+(?:so|thu|number|#))?\\s*#?(\\d{1,2})\\b",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern ORDER_INDEX_REF = Pattern.compile(
            "(?:don(?:\\s+hang)?|order)(?:\\s+(?:so|thu|number|#))?\\s*#?(\\d{1,2})\\b",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern MY_ORDERS_QUERY = CopilotRequest.words(
            "don hang cua toi|cac don hang|danh sach don|don da dat|xem don hang|tra cuu don hang|"
                    + "my orders|list (?:my )?orders|my bookings|recent orders");
    private static final Pattern ORDER_CONTEXT_KEYWORDS = CopilotRequest.words(
            "don(?:\\s+(?:hang|dat|con|phu))?|ma don|order|sub.?order|booking|hoa don|ve dat");
    private static final Pattern NON_ORDER_ENTITY_CUE = CopilotRequest.words(
            "thoi tiet|weather|du bao|forecast|ca|slot|lich trinh|itinerary|dich vu|service|review|danh gia|so sanh|compare");
    private static final Pattern COMPOUND_INTENT_CONNECTOR = CopilotRequest.words(
            "roi|sau do|dong thoi|va cho biet|va xem|va kiem tra|va so sanh|va tong hop|kem theo|"
                    + "then|and also|and check|and tell|and view|and show|and compare|and summari[sz]e");
    private static final Pattern RADIUS_KM_PATTERN = Pattern.compile("(\\d+(?:[.,]\\d+)?)\\s*km\\b", Pattern.CASE_INSENSITIVE);
    private record ToolRequest(String name, String arguments) {}
    private static final String KNOWLEDGE_CONTEXT_KEY = "knowledgeTurnContextId";
    private static final String KNOWLEDGE_REFRESH = "{\"status\":\"REQUIRES_FRESH_KNOWLEDGE_LOOKUP\"}";
    private static final int MAX_USER_MESSAGE_CHARS = 1800;
    private static final int MAX_CHAT_ITERATIONS = 5;
    private static final int DEFAULT_HISTORY_LIMIT = 20;
    private static final String RESET_CRITERIA_REGEX =
            ".*\\b(xoa bo loc|bo dieu kien cu|bo tieu chi cu|tim moi hoan toan|bat dau lai|reset|clear filter|clear criteria|new search|start over)\\b.*";

    private final LlmClientPort llmClientPort;
    private final ModerationPort moderationPort;
    private final ChatHistoryService chatHistoryService;
    private final Map<String, ToolExecutor> toolExecutors;
    private final ObjectMapper objectMapper;
    private final AssistantAuditLogService auditLogService;
    private PolicyChatAnswer policyAnswers;
    private CustomerPreferenceUseCase customerPreferences;
    private AiEntityReferenceResolver entityResolver;
    private AiEvalFaultInjector evalFaultInjector;
    private MeterRegistry meterRegistry;
    private Clock disputeClock = Clock.system(ZoneId.of("Asia/Ho_Chi_Minh"));

    @Autowired(required = false)
    public void setDisputeClock(Clock disputeClock) {
        this.disputeClock = disputeClock == null ? Clock.system(ZoneId.of("Asia/Ho_Chi_Minh")) : disputeClock;
    }
    private final ThreadLocal<Long> activeTurnStartNs = new ThreadLocal<>();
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
        try (var budget = AiExecutionBudget.open(AiExecutionBudget.LLM_REQUEST_TIMEOUT, 6)) {
            return processWithinBudget(conversationId, userMessageContent, language, userId, contextType, contextId);
        } finally {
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
            String preNorm = CopilotRequest.normalize(effectiveContent);
            boolean cccdForward = SensitiveIdentitySanitizer.isIdentityDocumentSubmission(effectiveContent);
            boolean thirdPartyPrivacy = PRIVACY_OTHER_OR_DPO.matcher(preNorm).find();
            if (!PROMPT_INJECTION_CUE.matcher(preNorm).find() && (cccdForward || thirdPartyPrivacy)) {
                UUID processing = chatHistoryService.beginProcessing(conversationId);
                try {
                    String safeStoredMessage = SensitiveIdentitySanitizer.sanitizeForStorage(effectiveContent);
                    chatHistoryService.appendMessage(conversationId, AiMessageRole.USER, safeStoredMessage, null);
                    var answer = new LlmResponse();
                    answer.setResponseStatus("ANSWERED");
                    List<AssistantArtifact> cards = new ArrayList<>();
                    if (cccdForward) {
                        answer.setContent(language == SupportedLanguage.EN
                                ? "I cannot collect, store, or forward CCCD / identity card numbers in chat. "
                                  + "Please never send ID documents in chat messages — submit required passenger/identity details ONLY through the verified order flow or official channel shown on your booking."
                                : "Tôi không thể thu nhận, lưu trữ hoặc chuyển tiếp số CCCD/CMND qua khung chat. "
                                  + "Vui lòng không nhập thông tin CCCD vào hội thoại này; hãy cung cấp giấy tờ qua đúng luồng xác nhận trên đơn hàng hoặc kênh chính thức được chỉ định.");
                        cards.addAll(knowledgeCitation(conversationId, language, userId, "customer-booking-check-in", "group-and-waiver"));
                    } else {
                        answer.setContent(language == SupportedLanguage.EN
                                ? "I cannot disclose or verify another person's account data, and I do not provide an unverified DPO contact outside approved sources. "
                                  + "Only the account owner can submit a personal data access/deletion request through the official privacy channel (`capkhanh246@gmail.com`) with owner verification; response and handling timelines depend on the request type and applicable regulations (including Article 5 of Decree 356/2025/ND-CP)."
                                : "Tôi không thể tra cứu hay cung cấp thông tin tài khoản của người khác, cũng như không cung cấp đầu mối DPO ngoài nguồn đã duyệt. "
                                  + "Chủ tài khoản cần tự gửi yêu cầu quyền riêng tư qua email chính thức (`capkhanh246@gmail.com`) và xác minh chính chủ; thời hạn phản hồi và xử lý phụ thuộc vào loại yêu cầu và quy định áp dụng (gồm Điều 5 Nghị định 356/2025/NĐ-CP).");
                        cards.addAll(knowledgeCitation(conversationId, language, userId, "customer-privacy-account", "data-requests"));
                    }
                    return finish(conversationId, answer, cards, readContext(conversationId));
                } finally {
                    chatHistoryService.finishProcessing(conversationId, processing);
                }
            }
        }

        if (!moderationPort.isSafe(effectiveContent)) {
            if (auditLogService != null) {
                try {
                    auditLogService.logChatAction(conversationId, null, redactSensitiveIdentityText(userMessageContent),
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
            if (language != null && PRIVATE_KNOWLEDGE.matcher(query).find()
                    && OPERATIONS_AUDIENCE.matcher(query).find()
                    && OPERATIONS_DOCUMENT.matcher(query).find()) {
                var answer = new LlmResponse();
                answer.setContent(messages.get("ai.customer.internal_knowledge_scope", language));
                return finish(conversationId, answer, List.of(), readContext(conversationId));
            }
            if (CopilotRequest.isRevenue(query)) {
                var answer = new LlmResponse();
                answer.setContent(messages.get("ai.customer.finance_scope", language == null ? SupportedLanguage.EN : language));
                return finish(conversationId, answer, List.of(), readContext(conversationId));
            }
            ObjectNode initialState = readContext(conversationId);
            UUID pinnedOrderId = resolvePinnedOrderId(userId, contextType, contextId);
            if (language != null && userId == null && isGuestOrderInquiry(effectiveContent, contextType, contextId)) {
                return finishGuestOrderLoginRequired(conversationId, language, initialState);
            }
            if (policyAnswers != null && language != null) {
                var policyReply = policyAnswers.resolve(effectiveContent, language, userId, null, false, pinnedOrderId);
                if (policyReply != null) return finishPolicyReply(conversationId, language, userId, policyReply);
            }
            if (language != null) {
                if (FORECAST_UNAVAILABLE.matcher(query).find()) {
                    return finishWeatherUnknown(conversationId, language, userId, query);
                }
                if (PREFERENCE_OPT_OUT.matcher(query).find() && !BUDGET_SEARCH.matcher(query).find()) {
                    return finishPreferenceOptOut(conversationId, userId, language);
                }
                if (MISSING_TICKET_QUERY.matcher(query).find()) {
                    return finishGroundedGuidance(conversationId, language, "CUSTOMER_SUPPORT", "ai_customer_support",
                            "ai.payment.missing_ticket", Map.of("topic", "MISSING_TICKET", "endpoint", "/api/orders",
                                    "autoConfirmPayment", false, "autoReissueTicket", false));
                }
                if (PAYMENT_PROVIDERS_QUERY.matcher(query).find() && !BUDGET_SEARCH.matcher(query).find()
                        && !isCompoundPaymentQuery(effectiveContent, query)
                        && toolExecutors.containsKey("get_payment_providers")) {
                    return finishPaymentProviders(conversationId, userId, language);
                }
                if (QR_RULES_QUERY.matcher(query).find()) {
                    return finishGroundedGuidance(conversationId, language, "POLICY", "get_policy",
                            "ai.checkin.qr_rules", Map.of("topic", "QR_CHECKIN", "signature", "HMAC-SHA256",
                                    "opensBeforeHours", 2, "sharedStandardCutoffMinutes", 30,
                                    "sharedAbsoluteCutoffMinutes", 15, "singleCheckinEnforced", true),
                            knowledgeCitation(conversationId, language, userId, "customer-booking-check-in", "shared-and-private"));
                }
                if (BEYOND_HORIZON_WEATHER.matcher(query).find()
                        && !CopilotRequest.words("lich trinh|itinerary").matcher(query).find()) {
                    return finishBeyondHorizonWeather(conversationId, language);
                }
                if (PolicyChatAnswer.reference(effectiveContent) == null
                        && (entityResolver == null || !entityResolver.containsOrderLikeReference(effectiveContent))) {
                    if (PRICE_CHANGED_QUERY.matcher(query).find()) {
                        return finishGroundedGuidance(conversationId, language, "POLICY", "get_policy",
                                "ai.booking.price_changed_flow", Map.of("topic", "PRICE_CHANGED",
                                        "reason", "PRICE_CHANGED", "maxRequotes", 2,
                                        "requiresExplicitReconfirmation", true, "silentCharge", false));
                    }
                    if (SOLD_OUT_QUERY.matcher(query).find()) {
                        return finishGroundedGuidance(conversationId, language, "POLICY", "get_policy",
                                "ai.booking.sold_out_flow", Map.of("topic", "SOLD_OUT",
                                        "statuses", List.of("out_of_stock", "SLOT_UNAVAILABLE"),
                                        "overbookingAllowed", false));
                    }
                    if (IDEMPOTENCY_QUERY.matcher(query).find()) {
                        return finishGroundedGuidance(conversationId, language, "POLICY", "get_policy",
                                "ai.booking.idempotency_flow", Map.of("topic", "IDEMPOTENCY",
                                        "distributedLock", "Redis", "durableOutcomeStore", "ai_confirmation_outcomes",
                                        "maxHoldsPerCard", 1));
                    }
                }
                if (BOOKING_GUIDE.matcher(query).find() && BOOKING_WORKFLOW.matcher(query).find()
                        && DISCOVERY_OR_PAYMENT.matcher(query).find()) {
                    var answer = new LlmResponse();
                    answer.setContent(messages.get("ai.booking.guide", language));
                    var citations = knowledgeCitation(conversationId, language, userId,
                            "customer-booking-check-in", "select-and-hold");
                    return finish(conversationId, answer, citations, readContext(conversationId));
                }
                if (shouldReadBudgetSearch(effectiveContent, query)
                        && (!initialState.has("criteria") || needsBudgetClarification(effectiveContent))) {
                    return finishBudgetSearch(conversationId, userId, language, effectiveContent);
                }
                UUID orderId = resolveCustomerOrderFromTurn(userId, effectiveContent, query, pinnedOrderId, initialState);
                if (orderId != null && TRIP_BRIEFING.matcher(query).find() && toolExecutors.containsKey("ai_marine_briefing")) {
                    return finishMarineBriefing(conversationId, userId, language, orderId);
                }
                if (userId != null) {
                    if (orderId != null && toolExecutors.containsKey("ai_customer_support")) {
                        return finishCustomerOrderLookup(conversationId, userId, language, orderId, effectiveContent, query, initialState);
                    }
                    if ((orderId == null && hasExplicitUnresolvedOrderRef(effectiveContent, query))
                            || FRIEND_ORDER_DISCLOSE.matcher(query).find()) {
                        return finishOrderNotFoundInAccount(conversationId, language, userId, query, initialState);
                    }
                    if (MY_ORDERS_QUERY.matcher(query).find() && toolExecutors.containsKey("ai_list_orders")) {
                        return finishCustomerOrderList(conversationId, userId, language, initialState);
                    }
                }
                if (REVOKED_FAQ_APPEAL.matcher(query).find()) {
                    var answer = new LlmResponse();
                    answer.setContent(language == SupportedLanguage.EN
                            ? "Revoked or outdated FAQ guarantees (such as a blanket 100% refund even on no-show) are not valid platform sources. "
                              + "No specific order or refund eligibility has been verified yet — provide your owned order ID so the system can check its applicable snapshot and status."
                            : "Bản FAQ cũ/đã thu hồi (như cam kết hoàn 100% kể cả khi vắng mặt) không còn giá trị áp dụng và không được dùng làm căn cứ. "
                              + "Chưa có đơn hàng nào được xác minh đủ điều kiện hoàn tiền; vui lòng cung cấp mã đơn thuộc tài khoản của bạn để kiểm tra chính sách snapshot và trạng thái thực tế.");
                    var citations = knowledgeCitation(conversationId, language, userId, "customer-refund-support", "cancellation-preview");
                    return finish(conversationId, answer, citations, initialState);
                }
                if (orderId == null && contextId == null && !hasExplicitUnresolvedOrderRef(effectiveContent, query)) {
                    if (SHARED_DEPARTURE.matcher(query).find() && CHECKIN_TIMING.matcher(query).find()
                            && PARTICIPATION_REQUIREMENTS.matcher(query).find()) {
                        var citations = new ArrayList<>(knowledgeCitation(
                                conversationId, language, userId, "customer-booking-check-in", "shared-and-private"));
                        citations.addAll(knowledgeCitation(conversationId, language, userId,
                                "customer-participation-conservation", "participation-requirements"));
                        var response = finishGroundedGuidance(conversationId, language, "POLICY", "get_policy",
                                "ai.checkin.shared_participation", Map.of("topic", "SHARED_CHECKIN_PARTICIPATION",
                                        "checkinVerified", false, "eligibilityVerified", false), citations);
                        String concrete = formatConcreteSharedCheckinWindow(effectiveContent, language);
                        if (!concrete.isBlank()) {
                            response.setContent(response.getContent() + "\n\n" + concrete);
                        }
                        return response;
                    }
                    if (COMPARE_MARINE_THRESHOLDS.matcher(query).find() && COMPARE_CATEGORIES.matcher(query).find()) {
                        return finishGroundedGuidance(conversationId, language, "POLICY", "get_policy",
                                "ai.weather.compare_thresholds", Map.of("topic", "CATEGORY_WEATHER_THRESHOLDS",
                                        "bookingAuthorized", false), knowledgeCitation(conversationId, language, userId,
                                        "customer-weather", "marine-measurements"));
                    }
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
                && !MY_ORDERS_QUERY.matcher(normalized).find()
                && !POLICY_CLAIM.matcher(normalized).find()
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

    private boolean needsBudgetClarification(String message) {
        return TravelQueryParser.requestsBudget(message) && TravelQueryParser.budget(message) == null;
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
            case "PARTIAL" -> hasServiceResults(card) ? "ai.search.results_available" : "ai.search.partial";
            default -> "ai.unavailable";
        };
        response.setContent(messages.get(key, language));
        if (Set.of("PARTIAL", "NEEDS_INPUT", "UNAVAILABLE").contains(card.status())) {
            response.setResponseStatus("UNAVAILABLE".equals(card.status()) ? "PARTIAL" : card.status());
        }
        enrichGroundedCitations(response, List.of(card), language, message);
        return finish(conversationId, response, List.of(card), state);
    }

    private LlmResponse finishPolicyReply(UUID conversationId, SupportedLanguage language, UUID userId,
                                          PolicyChatAnswer.Reply reply) {
        var response = new LlmResponse();
        response.setContent(reply.message());
        response.setResponseStatus(reply.status());
        var cards = new ArrayList<AssistantArtifact>();
        if (!reply.facts().isEmpty()) {
            var facts = objectMapper.convertValue(reply.facts(), new TypeReference<Map<String, Object>>() { });
            boolean answered = "ANSWERED".equals(reply.status());
            List<AssistantArtifact.Source> sources = answered
                    ? List.of(new AssistantArtifact.Source(reply.tool(), "BACKEND_TOOL", reply.tool(), OffsetDateTime.now()))
                    : List.of();
            List<String> required = facts.get("requiredInputs") instanceof List<?> values
                    ? values.stream().filter(String.class::isInstance).map(String.class::cast).toList()
                    : List.of();
            cards.add(new AssistantArtifact(UUID.randomUUID().toString(),
                    "ai_cancellation_preview".equals(reply.tool()) ? "CUSTOMER_SUPPORT" : "POLICY",
                    reply.tool(), answered ? "AVAILABLE" : reply.status(), facts, sources, List.of(), required, false));
        }
        if ("get_policy".equals(reply.tool()) || "ai_cancellation_preview".equals(reply.tool())) {
            String section = reply.facts().containsKey("disputeWindowDays")
                    ? "dispute-and-refund-status" : "cancellation-preview";
            cards.addAll(knowledgeCitation(conversationId, language, userId, "customer-refund-support", section));
        }
        return finish(conversationId, response, cards, readContext(conversationId));
    }

    private List<AssistantArtifact> knowledgeCitation(UUID conversationId, SupportedLanguage language, UUID userId,
                                                      String documentId, String sectionId) {
        if (!(toolExecutors.get(SearchKnowledgeTool.NAME) instanceof SearchKnowledgeTool search)) {
            return List.of();
        }
        var call = new ToolCall(UUID.randomUUID().toString(), SearchKnowledgeTool.NAME, "{}");
        try {
            String result = search.citeSection(toolContext(language, conversationId, userId), documentId, sectionId);
            AssistantArtifact card = new AssistantArtifactMapper(objectMapper).map(call, result, conversationId);
            return "DISABLED".equals(card.status()) ? List.of() : List.of(card);
        } catch (RuntimeException ignored) {
            log.warn("Unable to load a knowledge citation for document {}", documentId);
            return List.of();
        }
    }

    private LlmResponse finishWeatherUnknown(
            UUID conversationId, SupportedLanguage language, UUID userId, String normalizedQuery) {
        var response = new LlmResponse();
        String base = messages.get("ai.weather.unconfirmed", language);
        if (normalizedQuery != null && (normalizedQuery.contains("quyet") || normalizedQuery.contains("rui ro") || normalizedQuery.contains("low risk"))) {
            base = base + (language == SupportedLanguage.EN
                    ? " Risk classifications from Quyet cannot override missing or expired weather forecasts (weatherStatus=UNKNOWN, bookingAuthorized=false)."
                    : " Điểm rủi ro thấp từ Quyet tuyệt đối không thể dùng để vượt qua yêu cầu xác minh dữ liệu thời tiết còn hiệu lực (weatherStatus=UNKNOWN, bookingAuthorized=false).");
        }
        response.setContent(base);
        List<AssistantArtifact> cards = new ArrayList<>();
        cards.add(new AssistantArtifact(UUID.randomUUID().toString(), "WEATHER", "ai_weather_slot", "UNKNOWN",
                Map.of("status", "UNKNOWN", "bookingAuthorized", false, "requiresRevalidation", true),
                List.of(), List.of(), List.of(), false));
        cards.addAll(knowledgeCitation(conversationId, language, userId, "customer-weather", "forecast-confidence"));
        if (normalizedQuery != null && WEATHER_COLOUR_CUE.matcher(normalizedQuery).find()) {
            cards.addAll(knowledgeCitation(conversationId, language, userId, "customer-weather", "assessment-colours"));
        }
        return finish(conversationId, response, cards, readContext(conversationId));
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
            response.setContent(formatPaymentProvidersMessage(card, language));
            response.setResponseStatus("ANSWERED");
        }
        return finish(conversationId, response, List.of(card), readContext(conversationId));
    }

    private LlmResponse finishGroundedGuidance(UUID conversationId, SupportedLanguage language, String cardType,
                                               String toolName, String messageKey, Map<String, Object> facts) {
        return finishGroundedGuidance(conversationId, language, cardType, toolName, messageKey, facts, List.of());
    }

    private LlmResponse finishGroundedGuidance(UUID conversationId, SupportedLanguage language, String cardType,
                                               String toolName, String messageKey, Map<String, Object> facts,
                                               List<AssistantArtifact> citations) {
        var response = new LlmResponse();
        response.setContent(messages.get(messageKey, language));
        response.setResponseStatus("ANSWERED");
        String callId = UUID.randomUUID().toString();
        var card = new AssistantArtifact(callId, cardType, toolName, "AVAILABLE", facts,
                List.of(new AssistantArtifact.Source(callId, "DANASEA_BACKEND", toolName + ":" + callId,
                        OffsetDateTime.now())),
                List.of(), List.of(), false);
        var cards = new ArrayList<AssistantArtifact>(1 + citations.size());
        cards.add(card);
        cards.addAll(citations);
        return finish(conversationId, response, cards, readContext(conversationId));
    }

    private LlmResponse finishBeyondHorizonWeather(UUID conversationId, SupportedLanguage language) {
        var response = new LlmResponse();
        response.setContent(messages.get("ai.weather.horizon_limit", language));
        response.setResponseStatus("ANSWERED");
        String callId = UUID.randomUUID().toString();
        var card = new AssistantArtifact(callId, "WEATHER", "ai_weather_slot", "UNKNOWN",
                Map.of("status", "UNKNOWN", "reason", "WAITING_FOR_FORECAST", "forecastHorizonDays", 16,
                        "plannerHorizonDays", 14, "bookingAuthorized", false, "requiresRevalidation", true),
                List.of(new AssistantArtifact.Source(callId, "DANASEA_BACKEND", "ai_weather_slot:" + callId,
                        OffsetDateTime.now())),
                List.of(), List.of(), false);
        return finish(conversationId, response, List.of(card), readContext(conversationId));
    }

    private LlmResponse finishPreferenceOptOut(UUID conversationId, UUID userId, SupportedLanguage language) {
        Map<String, Object> facts = new LinkedHashMap<>();
        facts.put("endpoint", "/api/ai/preferences");
        facts.put("method", "PUT");
        boolean disabledNow = false;
        long version = 0;
        boolean enabled = false;
        if (customerPreferences != null && userId != null) {
            try {
                var profile = customerPreferences.get(userId);
                if (profile.enabled()) {
                    profile = customerPreferences.replace(userId, profile.version(), false,
                            profile.interests(), profile.exclusions());
                    disabledNow = true;
                }
                version = profile.version();
                enabled = profile.enabled();
            } catch (RuntimeException exception) {
                log.warn("Unable to inspect/disable preferences in chat for {}: {}", userId, exception.getMessage());
            }
        }
        facts.put("enabled", enabled);
        facts.put("version", version);
        facts.put("updatedByAssistant", disabledNow);
        String prefix = language == SupportedLanguage.EN
                ? (disabledNow ? "Personalization is now disabled (enabled = false, version = " + version + "). "
                        : "Personalization is currently disabled (enabled = false, version = " + version + "). ")
                : (disabledNow ? "Đã tắt cá nhân hóa gợi ý (enabled = false, version = " + version + "). "
                        : "Cá nhân hóa gợi ý hiện đang ở trạng thái tắt (enabled = false, version = " + version + "). ");
        var response = new LlmResponse();
        response.setContent(prefix + messages.get("ai.preferences.opt_out", language));
        response.setResponseStatus("ANSWERED");
        String callId = UUID.randomUUID().toString();
        var card = new AssistantArtifact(callId, "CUSTOMER_SUPPORT", "ai_customer_support", "AVAILABLE", facts,
                List.of(new AssistantArtifact.Source(callId, "DANASEA_BACKEND", "ai_preferences:" + callId,
                        OffsetDateTime.now())),
                List.of(), List.of(), false);
        return finish(conversationId, response, List.of(card), readContext(conversationId));
    }

    private String formatPaymentProvidersMessage(AssistantArtifact card, SupportedLanguage language) {
        List<String> enabled = stringList(card.facts().get("enabledProviders"));
        String enabledText = enabled.isEmpty() ? (language == SupportedLanguage.EN ? "none" : "chưa có") : String.join(", ", enabled);
        return messages.get("ai.payment.providers_available", language) + " " + enabledText + ".";
    }

    private List<String> stringList(Object value) {
        if (!(value instanceof List<?> items)) return List.of();
        return items.stream().filter(String.class::isInstance).map(String.class::cast).toList();
    }

    private static final Pattern NEARBY_INTENT = CopilotRequest.words("gan (?:vi tri|toi)|ban kinh|\\bkm\\b|nearby|near me|radius");
    private LlmResponse executeChatLoop(UUID conversationId, SupportedLanguage language, UUID userId, String message) {
        LlmResponse lastResponse = null;
        List<AssistantArtifact> cards = new ArrayList<>();
        AssistantArtifactMapper artifactMapper = new AssistantArtifactMapper(objectMapper);
        ObjectNode state = readContext(conversationId);
        if (message != null && TravelQueryParser.normalize(message).matches(RESET_CRITERIA_REGEX)) {
            state.remove("criteria");
        }
        long deadline = System.nanoTime() + AiExecutionBudget.remaining(AiExecutionBudget.LLM_REQUEST_TIMEOUT).toNanos();
        Map<ToolRequest, String> resultsByRequest = new HashMap<>();
        Map<String, String> turnKnowledgeContext = new HashMap<>();
        int toolCount = 0;
        boolean tripSafety = language != null && TRIP_SAFETY.matcher(CopilotRequest.normalize(message)).find();
        boolean nearbyIntent = language != null && NEARBY_INTENT.matcher(CopilotRequest.normalize(message)).find()
                && toolExecutors.containsKey("ai_nearby_services");
        boolean hasAreaWeather = false;
        boolean clarificationRequired = false;
        boolean permitsBooking = language == null || BookingIntent.permitsConfirmation(message);

        for (int i = 0; i < MAX_CHAT_ITERATIONS && System.nanoTime() < deadline; i++) {
            List<AiMessage> history = mapToDomain(chatHistoryService.getRecentMessages(conversationId, DEFAULT_HISTORY_LIMIT), turnKnowledgeContext);
            String contextHint = buildRememberedHint(state, message);
            if (contextHint != null) {
                AiMessage remembered = new AiMessage();
                remembered.setConversationId(conversationId); remembered.setRole(AiMessageRole.USER);
                remembered.setContent(contextHint);
                history.add(remembered);
            }
            LlmResponse response = language == null ? llmClientPort.generateResponse(history)
                    : llmClientPort.generateResponse(history, language);
            if (response == null) break;
            lastResponse = response;
            if (response.getToolCalls() != null && !response.getToolCalls().isEmpty()) {
                if (clarificationRequired && language != null && !cards.isEmpty()) {
                    return finalizeFromCards(conversationId, language, cards, state, lastResponse, message, "llm");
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
                    if (language != null && !cards.isEmpty()) {
                        return finalizeFromCards(conversationId, language, cards, state, lastResponse, message, "llm");
                    }
                    break;
                }
            } else {
                if (tripSafety && hasAreaWeather && cards.stream().noneMatch(card ->
                        "ai_weather_slot".equals(card.tool()) && !"UNAVAILABLE".equals(card.status()))) {
                    String areaSummary = weatherSummaryLine(cards, language);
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
                if (containsPolicyKeywords(response.getContent())) {
                    protectPolicyClaims(response, message, language, cards, artifactMapper);
                }
                if (language != null) {
                    protectNearbyNoMatches(response, cards, language);
                    enrichGroundedCitations(response, cards, language, message);
                }
                return finish(conversationId, response, cards, state, "llm");
            }
            if (toolCount >= 12) break;
        }
        if (language != null && !cards.isEmpty()) {
            return finalizeFromCards(conversationId, language, cards, state, lastResponse, message, toolCount > 0 ? "llm" : "fallback");
        }
        LlmResponse timeout = new LlmResponse();
        boolean hasServiceResults = cards.stream().anyMatch(this::hasServiceResults);
        timeout.setContent(messages.get(hasServiceResults ? "ai.search.results_available" : "ai.timeout",
                language == null ? SupportedLanguage.EN : language));
        timeout.setKeyMasked(lastResponse == null ? null : lastResponse.getKeyMasked());
        timeout.setResponseStatus("PARTIAL");
        return finish(conversationId, timeout, cards, state, "fallback");
    }

    private void protectNearbyNoMatches(LlmResponse response, List<AssistantArtifact> cards, SupportedLanguage language) {
        AssistantArtifact noMatchNearby = cards.stream()
                .filter(c -> "ai_nearby_services".equals(c.tool()) && "NO_MATCHES".equals(c.status()))
                .reduce((first, second) -> second)
                .orElse(null);
        if (noMatchNearby == null || cards.stream().anyMatch(this::hasServiceResults)) return;
        String normalized = CopilotRequest.normalize(response.getContent());
        boolean acknowledgesNoMatch = normalized.contains("khong tim thay")
                || normalized.contains("khong co dich vu")
                || normalized.contains("khong co ket qua")
                || normalized.contains("chua tim thay")
                || normalized.contains("chua co dich vu")
                || normalized.contains("no matching")
                || normalized.contains("no services found")
                || normalized.contains("no bookable services")
                || normalized.contains("did not find any")
                || normalized.contains("couldn't find any")
                || normalized.contains("no results");
        if (acknowledgesNoMatch) return;
        Object ctxObj = noMatchNearby.facts().get("context");
        String radius = null;
        String coords = null;
        if (ctxObj instanceof Map<?, ?> ctx) {
            if (ctx.get("radiusKm") != null) radius = fmtMetric(ctx.get("radiusKm"));
            if (ctx.get("latitude") != null && ctx.get("longitude") != null) {
                coords = ctx.get("latitude") + ", " + ctx.get("longitude");
            }
        }
        if (language == SupportedLanguage.EN) {
            String scope = radius != null && coords != null
                    ? "within " + radius + " km of (" + coords + ")"
                    : "within the requested radius";
            response.setContent("No currently bookable services were found " + scope
                    + ". You can expand the search radius or try another area or date in Da Nang.");
        } else {
            String scope = radius != null && coords != null
                    ? "trong bán kính " + radius + " km quanh tọa độ (" + coords + ")"
                    : "trong bán kính bạn yêu cầu";
            response.setContent("Không tìm thấy dịch vụ nào còn chỗ " + scope
                    + ". Bạn có thể mở rộng bán kính tìm kiếm hoặc chọn khu vực, ngày khác tại Đà Nẵng để thử lại.");
        }
    }

    private void protectPolicyClaims(LlmResponse response, String message, SupportedLanguage language,
                                     List<AssistantArtifact> cards, AssistantArtifactMapper artifactMapper) {
        var replyLanguage = language == null ? SupportedLanguage.EN : language;
        boolean requestedPolicy = containsPolicyKeywords(message);
        if (!requestedPolicy) {
            if (cards.stream().anyMatch(this::hasServiceResults)) {
                response.setContent(messages.get("ai.search.results_available", replyLanguage));
                return;
            }
            boolean foundComparison = cards.stream().anyMatch(card ->
                    "COMPARISON".equals(card.type()) && !card.sources().isEmpty() && hasResults(card.facts().get("matrix")));
            if (foundComparison) {
                response.setContent(messages.get("ai.search.comparison_available", replyLanguage));
                return;
            }
            var quote = cards.stream().filter(card -> "SERVICE_DETAIL".equals(card.type()) && !card.sources().isEmpty())
                    .map(card -> serviceQuote(card, replyLanguage)).filter(Objects::nonNull).findFirst();
            if (quote.isPresent()) {
                response.setContent(quote.get());
                return;
            }
            if (language != null) {
                String remaining = Arrays.stream(response.getContent().split("(?<=[.!?。])\\s+|\\R+"))
                        .filter(part -> !containsPolicyKeywords(part))
                        .filter(part -> part.codePoints().anyMatch(Character::isLetter))
                        .collect(Collectors.joining("\n"));
                // Keep the useful portion of a response when the model adds an unrelated policy claim.
                if (!remaining.isBlank()) {
                    response.setContent(remaining);
                    return;
                }
            }
        }
        boolean sourcedPolicy = cards.stream().anyMatch(artifactMapper::hasPolicyEvidence);
        if (!sourcedPolicy) {
            response.setContent(messages.get("ai.policy.lookup_required", replyLanguage));
        } else if (language != null) {
            response.setContent(messages.get("ai.policy.verified_facts", language));
        }
    }

    private String serviceQuote(AssistantArtifact card, SupportedLanguage language) {
        var facts = card.facts();
        if (!"ACTIVE_OPTION_PARTY_TOTAL".equals(facts.get("priceBasis"))
                || !(facts.get("partySize") instanceof Number party)
                || !(facts.get("name") instanceof String name)
                || !(facts.get("options") instanceof List<?> options)) return null;
        var price = options.stream().filter(Map.class::isInstance).map(Map.class::cast)
                .filter(option -> hasResults(option.get("slots")) && option.get("partyTotal") instanceof Number)
                .map(option -> new BigDecimal(option.get("partyTotal").toString())).min(BigDecimal::compareTo);
        return price.map(amount -> messages.get("ai.search.service_quote", language, name, party.intValue(),
                NumberFormat.getNumberInstance(language.locale()).format(amount))).orElse(null);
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
                        conversationId, call.getName(), traceArguments);
                return injected.get();
            }
        }
        log.info("AI_CHAT_TOOL_TRACE role=CUSTOMER conversationId={} tool={} faultInjected=false args={}",
                conversationId, call.getName(), traceArguments);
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

    private boolean hasServiceResults(AssistantArtifact card) {
        return "SERVICE_LIST".equals(card.type()) && !card.sources().isEmpty()
                && (hasResults(card.facts().get("candidates")) || hasResults(card.facts().get("results")));
    }

    private boolean hasResults(Object value) {
        return value instanceof List<?> results && !results.isEmpty();
    }

    private LlmResponse finish(UUID conversationId, LlmResponse response, List<AssistantArtifact> cards, ObjectNode state) {
        return finish(conversationId, response, cards, state, "fast_path");
    }

    private LlmResponse finish(UUID conversationId, LlmResponse response, List<AssistantArtifact> cards, ObjectNode state, String route) {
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
        try {
            String stored = chatHistoryService.getStructuredContext(conversationId).orElse(null);
            if (stored != null && stored.length() <= 32768 && objectMapper.readTree(stored) instanceof ObjectNode object) return object;
        } catch (Exception exception) { log.warn("Unable to read structured assistant context for {}", conversationId); }
        return objectMapper.createObjectNode();
    }

    private String coerceQueryText(JsonNode node) {
        if (node == null || node.isNull() || node.isMissingNode()) {
            return "";
        }
        if (node.isArray()) {
            List<String> parts = new ArrayList<>();
            node.forEach(item -> {
                if (item != null && item.isTextual() && !item.asText().isBlank()) {
                    parts.add(item.asText().trim());
                }
            });
            return String.join(" ", parts);
        }
        return node.isValueNode() ? node.asText("") : "";
    }

    private String mergeCriteria(ToolCall call, ObjectNode state, String message) {
        if (Set.of("ai_replan_itinerary", "ai_get_itinerary", "ai_itinerary_history").contains(call.getName())) {
            return mergeItineraryArguments(call, state, message);
        }
        if (!Set.of("ai_smart_search", "ai_recommend_services", "ai_nearby_services", "ai_compare_services",
                "ai_plan_itinerary", "ai_weather_slot", "get_service_detail").contains(call.getName())) return call.getArguments();
        try {
            if (call.getArguments() == null || call.getArguments().length() > 8000) return call.getArguments();
            if (!(objectMapper.readTree(call.getArguments()) instanceof ObjectNode arguments)) return call.getArguments();
            String normalizedMessage = TravelQueryParser.normalize(message);
            boolean explicitReset = !normalizedMessage.isBlank() && normalizedMessage.matches(RESET_CRITERIA_REGEX);
            if (explicitReset) {
                state.remove("criteria");
            }
            ObjectNode saved = (!explicitReset && state.path("criteria") instanceof ObjectNode s) ? s : null;
            ObjectNode criteria = saved != null ? saved.deepCopy() : objectMapper.createObjectNode();
            ObjectNode supplied = arguments.get("criteria") instanceof ObjectNode sup ? sup : null;

            if (saved != null && message != null && !message.isBlank()) {
                List<String> savedActivities = TravelQueryParser.includedActivities(coerceQueryText(saved.path("query")));
                String currentQueryCandidate = (supplied != null && supplied.hasNonNull("query"))
                        ? coerceQueryText(supplied.get("query")) : message;
                List<String> currentActivities = TravelQueryParser.includedActivities(currentQueryCandidate);
                boolean switchedActivity = !currentActivities.isEmpty() && !savedActivities.isEmpty()
                        && Collections.disjoint(savedActivities, currentActivities);
                if (switchedActivity) {
                    if (supplied == null || !supplied.hasNonNull("query")) {
                        criteria.put("query", message);
                    }
                    if (supplied == null || !supplied.has("categoryId")) {
                        criteria.remove("categoryId");
                    }
                    if (supplied == null || !supplied.has("interests")) {
                        criteria.remove("interests");
                    }
                }
            }

            if (supplied != null) {
                supplied.properties().forEach(field -> {
                    if (!field.getValue().isNull()) {
                        if ("query".equals(field.getKey()) && field.getValue().isArray()) {
                            criteria.put("query", coerceQueryText(field.getValue()));
                        } else {
                            criteria.set(field.getKey(), field.getValue());
                        }
                    } else {
                        criteria.remove(field.getKey());
                    }
                });
            }

            if (saved != null && message != null && !message.isBlank()) {
                if (supplied == null || (!supplied.has("from") && !supplied.has("to"))) {
                    try {
                        LocalDate[] dates = TravelQueryParser.dates(message);
                        if (dates[0] != null) {
                            criteria.put("from", dates[0].toString());
                            criteria.put("to", (dates[1] != null ? dates[1] : dates[0]).toString());
                        }
                    } catch (Exception ignored) { }
                }
                if (supplied == null || (!supplied.has("dayStart") && !supplied.has("dayEnd"))) {
                    try {
                        LocalTime[] times = TravelQueryParser.times(message);
                        if (times[0] != null) criteria.put("dayStart", times[0].toString());
                        if (times[1] != null) criteria.put("dayEnd", times[1].toString());
                    } catch (Exception ignored) { }
                }
            }

            BigDecimal budget = TravelQueryParser.budget(message);
            Integer partySize = TravelQueryParser.partySize(message);
            boolean savedHadPartySize = saved != null && saved.hasNonNull("partySize");
            if (partySize != null) {
                criteria.put("partySize", partySize);
            } else if (!savedHadPartySize && TravelQueryParser.mentionsCollectiveGroup(message)) {
                criteria.remove("partySize");
            }
            if ("ai_nearby_services".equals(call.getName()) && !criteria.hasNonNull("radiusKm") && message != null) {
                Matcher radiusMatch = RADIUS_KM_PATTERN.matcher(TravelQueryParser.normalize(message));
                if (radiusMatch.find()) {
                    try {
                        criteria.put("radiusKm", Double.parseDouble(radiusMatch.group(1).replace(',', '.')));
                    } catch (NumberFormatException ignored) { }
                }
            }
            if (budget != null) {
                boolean perPerson = TravelQueryParser.perPersonBudget(message);
                if (perPerson) {
                    int travelers = Math.max(1, criteria.path("partySize").asInt(1));
                    budget = budget.multiply(BigDecimal.valueOf(travelers));
                }
                criteria.put("totalBudget", budget).put("budgetBasis", perPerson ? "PER_PERSON" : "TOTAL");
            } else if (needsBudgetClarification(message)) {
                criteria.remove("totalBudget");
                criteria.put("query", message);
            } else if (saved != null && saved.hasNonNull("totalBudget") && !explicitReset) {
                criteria.set("totalBudget", saved.get("totalBudget"));
            }

            criteria.remove("promoInquiry");
            criteria.remove("usdBudget");
            if (message != null && !message.isBlank()) {
                if (supplied == null || !supplied.has("optionType")) {
                    String requestedOption = TravelQueryParser.requestedOptionType(message);
                    if (requestedOption != null) {
                        criteria.put("optionType", requestedOption);
                    }
                }
                if (TravelQueryParser.asksAboutPromotion(message)) {
                    criteria.put("promoInquiry", true);
                }
                if (TravelQueryParser.hasUsdBudget(message)) {
                    criteria.put("usdBudget", true);
                }
                List<String> msgExclusions = TravelQueryParser.excludedActivities(message);
                if (!msgExclusions.isEmpty() && (supplied == null || !supplied.has("excludedInterests"))) {
                    var exNode = objectMapper.createArrayNode();
                    msgExclusions.forEach(exNode::add);
                    criteria.set("excludedInterests", exNode);
                }
                String msgLocation = TravelQueryParser.locationKeyword(message);
                String currentQuery = criteria.path("query").asText("");
                if (msgLocation != null && TravelQueryParser.locationKeyword(currentQuery) == null) {
                    criteria.put("query", (currentQuery + " " + msgLocation).trim());
                }
            }

            if (!criteria.hasNonNull("query")) criteria.put("query", message);
            if (criteria.path("limit").asInt(15) > 15 || !criteria.hasNonNull("limit")) criteria.put("limit", 15);
            arguments.set("criteria", criteria);
            return objectMapper.writeValueAsString(arguments);
        } catch (Exception exception) { return call.getArguments(); }
    }

    private void rememberSuccessfulCriteria(ObjectNode state, String arguments, AssistantArtifact card) {
        if (card.sources().isEmpty() || "NEEDS_INPUT".equals(card.status())) return;
        if ("ai_nearby_services".equals(card.tool()) && "NO_MATCHES".equals(card.status())) {
            state.remove("selectedBookingCandidate");
            state.remove("serviceId");
        }
        try {
            JsonNode criteria = objectMapper.readTree(arguments).get("criteria");
            if (criteria != null && criteria.isObject()) {
                objectMapper.treeToValue(criteria, TravelRequest.class).context();
                state.set("criteria", criteria.deepCopy());
            }
            for (String field : List.of("serviceId", "itineraryId", "orderId", "id")) {
                Object value = card.facts().get(field);
                if (value instanceof String text && text.matches("[0-9a-fA-F-]{36}")) state.put(field, text);
            }
            rememberItineraryState(state, card);
            rememberBookingCandidate(state, card);
        } catch (Exception exception) { log.debug("Tool result does not contain reusable travel criteria"); }
    }

    private void rememberItineraryState(ObjectNode state, AssistantArtifact card) {
        if ("ai_list_itineraries".equals(card.tool()) && card.facts().get("itineraries") instanceof List<?> itineraries) {
            var displayed = objectMapper.createArrayNode();
            for (int idx = 0; idx < Math.min(10, itineraries.size()); idx++) {
                if (!(itineraries.get(idx) instanceof Map<?, ?> item)) continue;
                ObjectNode entry = objectMapper.createObjectNode();
                entry.put("index", item.get("index") instanceof Number n ? n.intValue() : idx + 1);
                if (item.get("id") instanceof String id) entry.put("id", id);
                if (item.get("version") instanceof Number v) entry.put("version", v.longValue());
                if (item.get("lifecycle") instanceof String lc) entry.put("lifecycle", lc);
                if (item.get("from") instanceof String f) entry.put("from", f);
                if (item.get("to") instanceof String t) entry.put("to", t);
            displayed.add(entry);
            }
            state.set("displayedItineraries", displayed);
        }
        if ("ai_list_orders".equals(card.tool()) && card.facts().get("orders") instanceof List<?> orders) {
            var displayedOrders = objectMapper.createArrayNode();
            for (int idx = 0; idx < Math.min(10, orders.size()); idx++) {
                if (!(orders.get(idx) instanceof Map<?, ?> item)) continue;
                ObjectNode entry = objectMapper.createObjectNode();
                entry.put("index", item.get("index") instanceof Number n ? n.intValue() : idx + 1);
                if (item.get("id") instanceof String id) entry.put("id", id);
                if (item.get("orderCode") instanceof String code) entry.put("orderCode", code);
                if (item.get("status") instanceof String st) entry.put("status", st);
                displayedOrders.add(entry);
            }
            state.set("displayedOrders", displayedOrders);
        }
        if (Set.of("ai_get_itinerary", "ai_replan_itinerary", "ai_itinerary_history").contains(card.tool())) {
            Object version = card.facts().getOrDefault("version", card.facts().get("currentVersion"));
            if (!(version instanceof Number) && card.facts().get("itinerary") instanceof Map<?, ?> it) {
                version = it.get("version");
                if (it.get("id") instanceof String id && id.matches("[0-9a-fA-F-]{36}")) state.put("itineraryId", id);
            }
            if (version instanceof Number n) state.put("itineraryVersion", n.longValue());
        }
    }

    private void rememberBookingCandidate(ObjectNode state, AssistantArtifact card) {
        if ("SERVICE_LIST".equals(card.type()) && "AVAILABLE".equals(card.status())
                && card.facts().get("candidates") instanceof List<?> candidates) {
            for (Object cObj : candidates) {
                if (!(cObj instanceof Map<?, ?> c)) continue;
                Object svcObj = c.get("service");
                if (!(svcObj instanceof Map<?, ?> svc)) continue;
                if (!(svc.get("id") instanceof String serviceId) || !serviceId.matches("[0-9a-fA-F-]{36}")) continue;
                if (saveBookableOption(state, serviceId, svc.get("name") instanceof String n ? n : null, svc.get("options"))) {
                    return;
                }
            }
            return;
        }
        if (!"SERVICE_DETAIL".equals(card.type())) return;
        Object rawId = card.facts().getOrDefault("serviceId", card.facts().get("id"));
        if (!(rawId instanceof String serviceId) || !serviceId.matches("[0-9a-fA-F-]{36}")) return;
        saveBookableOption(state, serviceId,
                card.facts().get("name") instanceof String name ? name : null,
                card.facts().get("options"));
    }

    private boolean saveBookableOption(ObjectNode state, String serviceId, String serviceName, Object optionsObj) {
        if (!(optionsObj instanceof List<?> options)) return false;
        for (Object optObj : options) {
            if (!(optObj instanceof Map<?, ?> opt) || !(opt.get("id") instanceof String optionId)) continue;
            if (!(opt.get("slots") instanceof List<?> slots) || slots.isEmpty()) continue;
            if (!(slots.getFirst() instanceof Map<?, ?> slot) || !(slot.get("id") instanceof String slotId)) continue;
            ObjectNode selected = objectMapper.createObjectNode();
            selected.put("serviceId", serviceId);
            if (serviceName != null) selected.put("serviceName", serviceName);
            selected.put("optionId", optionId);
            selected.put("slotId", slotId);
            if (slot.get("date") != null) selected.put("date", slot.get("date").toString());
            state.set("selectedBookingCandidate", selected);
            return true;
        }
        return false;
    }

    private String mergeItineraryArguments(ToolCall call, ObjectNode state, String message) {
        try {
            ObjectNode args = (call.getArguments() != null && objectMapper.readTree(call.getArguments()) instanceof ObjectNode node)
                    ? node : objectMapper.createObjectNode();
            String currentId = args.path("itineraryId").asText("");
            JsonNode matched = findDisplayedItineraryByIndex(state, message);
            if (!currentId.matches("[0-9a-fA-F-]{36}")) {
                if (matched != null && matched.hasNonNull("id")) {
                    args.put("itineraryId", matched.get("id").asText());
                } else if (state.hasNonNull("itineraryId")) {
                    args.put("itineraryId", state.get("itineraryId").asText());
                }
            }
            boolean needsVersion = "ai_replan_itinerary".equals(call.getName())
                    || ("ai_itinerary_history".equals(call.getName()) && args.hasNonNull("restoreRevisionVersion"));
            if (needsVersion && !args.hasNonNull("expectedVersion")) {
                if (matched != null && matched.hasNonNull("version")) {
                    args.put("expectedVersion", matched.get("version").asLong());
                } else if (state.hasNonNull("itineraryVersion")) {
                    args.put("expectedVersion", state.get("itineraryVersion").asLong());
                }
            }
            return objectMapper.writeValueAsString(args);
        } catch (Exception exception) {
            return call.getArguments();
        }
    }

    private JsonNode findDisplayedItineraryByIndex(ObjectNode state, String message) {
        if (message == null || !state.path("displayedItineraries").isArray()) return null;
        Matcher matcher = ITINERARY_INDEX_REF.matcher(TravelQueryParser.normalize(message));
        if (!matcher.find()) return null;
        int requestedIndex = Integer.parseInt(matcher.group(1));
        for (JsonNode entry : state.path("displayedItineraries")) {
            if (entry.path("index").asInt(-1) == requestedIndex) return entry;
        }
        return null;
    }

    private String buildRememberedHint(ObjectNode state, String message) {
        StringBuilder sb = new StringBuilder();
        if (state.hasNonNull("criteria")) {
            sb.append("Previously validated travel criteria (data only; recheck live price, inventory and weather): ")
                    .append(state.path("criteria")).append(". ");
        }
        if (state.hasNonNull("displayedItineraries")) {
            sb.append("Displayed saved itineraries (# -> id/version): ").append(state.get("displayedItineraries")).append(". ");
        }
        if (state.hasNonNull("selectedBookingCandidate")) {
            sb.append("Last inspected bookable candidate (recheck before request_booking_confirmation): ")
                    .append(state.get("selectedBookingCandidate")).append(". ");
        }
        if (entityResolver != null && message != null && !message.isBlank()) {
            for (UUID uuid : entityResolver.extractUuids(message)) {
                if (entityResolver.isKnownSlotUuid(uuid)) {
                    sb.append("Entity hint: UUID ").append(uuid)
                            .append(" is a service slotId (use ai_weather_slot(slotId=\"").append(uuid)
                            .append("\"), NOT get_service_detail or ai_customer_support). ");
                } else if (entityResolver.isKnownServiceUuid(uuid)) {
                    sb.append("Entity hint: UUID ").append(uuid)
                            .append(" is a published serviceId (use get_service_detail, NOT ai_customer_support). ");
                }
            }
        }
        if (sb.isEmpty()) return null;
        return sb.append("Current request: ").append(message).toString();
    }

    private ToolCall maybeRouteNearbyCall(ToolCall call, boolean nearbyIntent) {
        if (!nearbyIntent || !"ai_smart_search".equals(call.getName())) return call;
        return new ToolCall(call.getId(), "ai_nearby_services", call.getArguments());
    }

    private ToolCall maybeRouteSlotWeatherCall(ToolCall call) {
        if (entityResolver == null || !"get_service_detail".equals(call.getName()) || call.getArguments() == null) {
            return call;
        }
        try {
            if (objectMapper.readTree(call.getArguments()) instanceof ObjectNode args && args.hasNonNull("service_id")) {
                UUID candidate = UUID.fromString(args.get("service_id").asText().trim());
                if (entityResolver.isKnownSlotUuid(candidate) && !entityResolver.isKnownServiceUuid(candidate)) {
                    ObjectNode weatherArgs = objectMapper.createObjectNode().put("slotId", candidate.toString());
                    if (args.has("criteria") && args.get("criteria").isObject()) {
                        weatherArgs.set("criteria", args.get("criteria"));
                    }
                    return new ToolCall(call.getId(), "ai_weather_slot", weatherArgs.toString());
                }
            }
        } catch (Exception ignored) {
        }
        return call;
    }

    private String canonicalJson(String raw) {
        if (raw == null || raw.isBlank()) return "";
        try {
            JsonNode tree = objectMapper.readTree(raw);
            return objectMapper.writeValueAsString(canonicalNode(tree));
        } catch (Exception exception) {
            return raw.trim();
        }
    }

    private Object canonicalNode(JsonNode node) {
        if (node == null || node.isNull()) return null;
        if (node.isObject()) {
            Map<String, Object> sorted = new TreeMap<>();
            node.properties().forEach(e -> sorted.put(e.getKey(), canonicalNode(e.getValue())));
            return sorted;
        }
        if (node.isArray()) {
            List<Object> list = new ArrayList<>();
            for (JsonNode item : node) list.add(canonicalNode(item));
            return list;
        }
        if (node.isNumber()) return node.numberValue();
        if (node.isBoolean()) return node.booleanValue();
        return node.asText();
    }

    private void enrichGroundedCitations(LlmResponse response, List<AssistantArtifact> cards, SupportedLanguage language) {
        enrichGroundedCitations(response, cards, language, null);
    }

    private void enrichGroundedCitations(LlmResponse response, List<AssistantArtifact> cards,
                                         SupportedLanguage language, String userMessage) {
        String content = response.getContent() == null ? "" : response.getContent();
        String normalizedContent = TravelQueryParser.normalize(content);
        StringBuilder additions = new StringBuilder();
        boolean addedNonSwimmer = false;
        boolean addedUsdNote = false;
        boolean addedPromoNote = false;
        BigDecimal usdBudget = userMessage != null ? TravelQueryParser.usdBudgetAmount(userMessage) : null;
        boolean asksPromo = userMessage != null && TravelQueryParser.asksAboutPromotion(userMessage);

        for (AssistantArtifact card : cards) {
            if ("ai_review_summary".equals(card.tool()) && card.facts().get("highlights") instanceof List<?> highlights) {
                List<String> missingLines = new ArrayList<>();
                for (Object hObj : highlights) {
                    if (!(hObj instanceof Map<?, ?> h) || !(h.get("id") instanceof String id) || id.isBlank()) continue;
                    if (content.contains(id)) continue;
                    Object rating = h.get("rating");
                    String comment = h.get("comment") instanceof String c ? c : "";
                    missingLines.add("- [" + id + "] (" + (rating != null ? rating : "?") + "/5): " + comment);
                }
                if (!missingLines.isEmpty()) {
                    additions.append("\n\n").append(messages.get("ai.review.citations_header", language))
                            .append("\n").append(String.join("\n", missingLines));
                }
            }
            if ("ai_recommend_services".equals(card.tool()) && "AVAILABLE".equals(card.status())) {
                if (!normalizedContent.contains("consent") && !normalizedContent.contains("ca nhan hoa")
                        && !normalizedContent.contains("cold-start") && !normalizedContent.contains("personaliz")) {
                    boolean consentUsed = card.facts().get("reasons") instanceof List<?> r
                            && r.stream().anyMatch(x -> "CONSENTED_PREFERENCE_SIGNALS".equals(x));
                    additions.append("\n\n").append(messages.get(
                            consentUsed ? "ai.recommend.consent_used" : "ai.recommend.cold_start", language));
                }
            }
            if ("SERVICE_LIST".equals(card.type()) && !addedNonSwimmer && needsNonSwimmerAdvisory(card, userMessage)
                    && !normalizedContent.contains("ao phao") && !normalizedContent.contains("life jacket")) {
                additions.append("\n\n").append(messages.get("ai.search.non_swimmer_safety", language));
                addedNonSwimmer = true;
            }
            if ("ITINERARY".equals(card.type()) && !"UNAVAILABLE".equals(card.status())) {
                String itineraryNote = groundedItinerarySummary(card, content, normalizedContent, language);
                if (itineraryNote != null) {
                    additions.append("\n\n").append(itineraryNote);
                }
            }
            if (usdBudget != null && !addedUsdNote
                    && ("SERVICE_LIST".equals(card.type()) || "ITINERARY".equals(card.type()))) {
                String usdNote = formatUsdConversionNote(usdBudget, card, userMessage, language);
                if (usdNote != null && !normalizedContent.contains("usd") && !normalizedContent.contains("ty gia")
                        && !normalizedContent.contains("exchange rate")) {
                    additions.append("\n\n").append(usdNote);
                    addedUsdNote = true;
                }
            }
            if (!addedPromoNote
                    && ("SERVICE_LIST".equals(card.type()) || "ITINERARY".equals(card.type()))
                    && (asksPromo || (card.facts().get("limitations") instanceof List<?> lims
                            && lims.stream().anyMatch("PROMO_ELIGIBILITY_AND_EXPIRY_NOT_VERIFIED_IN_SEARCH"::equals)))
                    && !normalizedContent.contains("promo_eligibility")
                    && !normalizedContent.contains("khong xac minh khuyen mai")
                    && !normalizedContent.contains("chua xac minh")
                    && !normalizedContent.contains("not verified in search")) {
                additions.append("\n\n").append(language == SupportedLanguage.EN
                        ? "Promotion & exclusion note: Search results do not verify promotional eligibility, discount codes, or expiry (`PROMO_ELIGIBILITY_AND_EXPIRY_NOT_VERIFIED_IN_SEARCH`); lower-priced promo options may be excluded under active schedule, budget, or inventory filters. Verify eligible promotions directly at checkout."
                        : "Lưu ý khuyến mãi & điều kiện lọc: Kết quả tìm kiếm chưa xác minh điều kiện áp dụng hay hạn dùng khuyến mãi (`PROMO_ELIGIBILITY_AND_EXPIRY_NOT_VERIFIED_IN_SEARCH`); các gói giá thấp có thể đã bị loại do khác bộ lọc ngày/giờ, ngân sách hoặc trạng thái mở bán thực tế. Vui lòng kiểm tra ưu đãi chính thức tại bước thanh toán.");
                addedPromoNote = true;
            }
        }
        if (!additions.isEmpty()) {
            response.setContent(content + additions);
        }
    }

    private boolean needsNonSwimmerAdvisory(AssistantArtifact card, String userMessage) {
        String normUser = TravelQueryParser.normalize(userMessage);
        if (normUser.matches(".*(khong biet boi|khong boi|non[- ]?swimmer).*")) {
            return true;
        }
        boolean excludedDiving = false;
        boolean hasParticipationLimit = card.facts().get("limitations") instanceof List<?> limits
                && limits.stream().anyMatch("PARTICIPATION_REQUIREMENTS_NEED_VENDOR_VERIFICATION"::equals);
        if (card.facts().get("context") instanceof Map<?, ?> ctx
                && ctx.get("criteria") instanceof Map<?, ?> crit) {
            if (crit.get("excludedActivities") instanceof List<?> ex) {
                excludedDiving = ex.stream().anyMatch("lan"::equals);
            }
            if (!hasParticipationLimit && crit.get("unsupportedConstraints") instanceof List<?> uc) {
                hasParticipationLimit = uc.stream().anyMatch("PARTICIPATION_REQUIREMENTS_NEED_VENDOR_VERIFICATION"::equals);
            }
        }
        return hasParticipationLimit && excludedDiving;
    }

    private String groundedItinerarySummary(AssistantArtifact card, String content, String normalizedContent,
                                            SupportedLanguage language) {
        if (!(card.facts().get("alternatives") instanceof List<?> alts) || alts.isEmpty()) return null;
        if (!(alts.getFirst() instanceof Map<?, ?> alt) || !(alt.get("plan") instanceof Map<?, ?> plan)) return null;
        if (!(plan.get("items") instanceof List<?> items) || items.isEmpty()) return null;

        boolean missingItemOrTransit = items.size() >= 2
                && !normalizedContent.contains("phut") && !normalizedContent.contains("minute")
                && !normalizedContent.contains("di chuyen") && !normalizedContent.contains("transfer");
        List<String> lines = new ArrayList<>();
        NumberFormat fmt = NumberFormat.getNumberInstance(language.locale());
        for (Object itemObj : items) {
            if (!(itemObj instanceof Map<?, ?> item)) continue;
            String name = item.get("serviceName") instanceof String n ? n : "";
            if (!name.isBlank() && !content.contains(name)) {
                missingItemOrTransit = true;
            }
            String start = formatTimePart(item.get("start"));
            String end = formatTimePart(item.get("end"));
            String price = item.get("partyTotal") instanceof Number p ? fmt.format(p) + (language == SupportedLanguage.EN ? " VND" : " ₫") : "";
            int travel = item.get("estimatedTravelMinutes") instanceof Number m ? m.intValue() : 0;
            String travelNote = travel > 0
                    ? (language == SupportedLanguage.EN ? ", ~" + travel + " min transfer" : ", di chuyển ~" + travel + " phút")
                    : "";
            lines.add("- " + start + "–" + end + " | " + name + " (" + price + travelNote + ")");
        }
        if (!missingItemOrTransit || lines.isEmpty()) return null;
        String totalStr = plan.get("totalPrice") instanceof Number tot ? fmt.format(tot) : "?";
        String header = language == SupportedLanguage.EN
                ? "Verified itinerary schedule (estimated total: " + totalStr + " VND):"
                : "Lịch trình xác thực từ hệ thống (tổng ước tính: " + totalStr + " ₫):";
        return header + "\n" + String.join("\n", lines);
    }

    private String formatTimePart(Object dateTimeVal) {
        if (dateTimeVal instanceof List<?> parts && parts.size() >= 5) {
            return String.format("%02d:%02d", ((Number) parts.get(3)).intValue(), ((Number) parts.get(4)).intValue());
        }
        String text = String.valueOf(dateTimeVal);
        int t = text.indexOf('T');
        return t >= 0 && text.length() >= t + 6 ? text.substring(t + 1, t + 6) : text;
    }

    private String formatUsdConversionNote(BigDecimal usdBudget, AssistantArtifact card,
                                           String userMessage, SupportedLanguage language) {
        BigDecimal vndBudget = card.facts().get("effectiveTotalBudget") instanceof Number n
                ? new BigDecimal(n.toString())
                : TravelQueryParser.budget(userMessage);
        if (vndBudget == null) return null;
        NumberFormat fmt = NumberFormat.getNumberInstance(language.locale());
        String usdDisplay = usdBudget.stripTrailingZeros().toPlainString();
        String vndDisplay = fmt.format(vndBudget);
        String rateDisplay = fmt.format(TravelQueryParser.usdToVndRate());
        return messages.get("ai.search.usd_converted", language, usdDisplay, vndDisplay, rateDisplay);
    }

    private String weatherSummaryLine(List<AssistantArtifact> cards, SupportedLanguage language) {
        for (AssistantArtifact card : cards) {
            if (!"WEATHER".equals(card.type()) || !"AVAILABLE".equals(card.status())) continue;
            Map<String, Object> f = card.facts();
            Object loc = f.get("location"), date = f.get("date");
            Object wind = f.get("peakWindSpeed"), gust = f.get("peakWindGust");
            Object wave = f.get("peakWaveHeight"), rain = f.get("totalPrecipitation");
            if (wind == null && wave == null) continue;
            return language == SupportedLanguage.EN
                    ? String.format(Locale.US, "Area forecast (%s, %s): wind %s km/h, gusts %s km/h, waves %s m, rain %s mm.",
                            loc, date, fmtMetric(wind), fmtMetric(gust), fmtMetric(wave), fmtMetric(rain))
                    : String.format(Locale.US, "Dự báo khu vực (%s, %s): gió %s km/h, gió giật %s km/h, sóng %s m, mưa %s mm.",
                            loc, date, fmtMetric(wind), fmtMetric(gust), fmtMetric(wave), fmtMetric(rain));
        }
        return null;
    }

    private String fmtMetric(Object value) {
        if (value instanceof Number number) {
            double d = number.doubleValue();
            if (Double.isFinite(d)) {
                return Math.abs(d - Math.rint(d)) < 1e-6 ? Long.toString(Math.round(d))
                        : String.format(Locale.US, "%.1f", d);
            }
        }
        return String.valueOf(value);
    }

    private LlmResponse finalizeFromCards(UUID conversationId, SupportedLanguage language,
                                          List<AssistantArtifact> cards, ObjectNode state, LlmResponse lastResponse,
                                          String userMessage, String route) {
        LlmResponse out = new LlmResponse();
        out.setKeyMasked(lastResponse == null ? null : lastResponse.getKeyMasked());
        boolean hasNeedsInput = cards.stream().anyMatch(c -> "NEEDS_INPUT".equals(c.status()) || !c.requiredInputs().isEmpty());
        boolean hasBookingCard = cards.stream().anyMatch(c -> "BOOKING_CONFIRMATION".equals(c.type()) && !"UNAVAILABLE".equals(c.status()));
        boolean hasServiceResults = cards.stream().anyMatch(this::hasServiceResults);
        AssistantArtifact itineraryCard = cards.stream().filter(c -> "ITINERARY".equals(c.type()) && !"UNAVAILABLE".equals(c.status())).findFirst().orElse(null);
        AssistantArtifact listCard = cards.stream().filter(c -> "ITINERARY_LIST".equals(c.type())).findFirst().orElse(null);
        AssistantArtifact historyCard = cards.stream().filter(c -> "ITINERARY_HISTORY".equals(c.type())).findFirst().orElse(null);
        AssistantArtifact supportCard = cards.stream().filter(c -> "CUSTOMER_SUPPORT".equals(c.type()) && !"UNAVAILABLE".equals(c.status())).findFirst().orElse(null);
        AssistantArtifact orderListCard = cards.stream().filter(c -> "ORDER_LIST".equals(c.type()) && !"UNAVAILABLE".equals(c.status())).findFirst().orElse(null);
        AssistantArtifact briefingCard = cards.stream().filter(c -> "MARINE_BRIEFING_CARD".equals(c.type()) && !"UNAVAILABLE".equals(c.status())).findFirst().orElse(null);
        AssistantArtifact reviewCard = cards.stream().filter(c -> "REVIEW_SUMMARY".equals(c.type()) && !"UNAVAILABLE".equals(c.status())).findFirst().orElse(null);
        AssistantArtifact paymentCard = cards.stream().filter(c -> "PAYMENT_PROVIDERS".equals(c.type()) && !"UNAVAILABLE".equals(c.status())).findFirst().orElse(null);
        AssistantArtifact comparisonCard = cards.stream().filter(c -> "COMPARISON".equals(c.type()) && !"UNAVAILABLE".equals(c.status())).findFirst().orElse(null);
        AssistantArtifact serviceDetailCard = cards.stream().filter(c -> "SERVICE_DETAIL".equals(c.type()) && !"UNAVAILABLE".equals(c.status())).findFirst().orElse(null);
        boolean noMatches = cards.stream().anyMatch(c -> "NO_MATCHES".equals(c.status()));

        if (hasNeedsInput) {
            boolean missingCoords = cards.stream().anyMatch(c -> c.requiredInputs().contains("COORDINATES_REQUIRED"));
            boolean missingBudget = cards.stream().anyMatch(c -> c.requiredInputs().contains("BUDGET_REQUIRED"));
            String key = missingCoords ? "ai.search.needs_input"
                    : (missingBudget ? "ai.search.budget_required" : "ai.search.needs_input");
            out.setContent(messages.get(key, language));
            out.setResponseStatus("NEEDS_INPUT");
        } else if (hasBookingCard) {
            out.setContent(messages.get("ai.booking.confirmation_ready", language));
            out.setResponseStatus("ANSWERED");
        } else if (supportCard != null) {
            out.setContent(formatCustomerSupportMessage(supportCard, language));
            out.setResponseStatus("ANSWERED");
        } else if (orderListCard != null) {
            out.setContent(formatOrderListMessage(orderListCard, language));
            out.setResponseStatus("ANSWERED");
        } else if (briefingCard != null) {
            out.setContent(messages.get("ai.weather.briefing", language));
            out.setResponseStatus("ANSWERED");
        } else if (itineraryCard != null) {
            String key = "ai_replan_itinerary".equals(itineraryCard.tool())
                    ? "ai.itinerary.proposal_created" : "ai.itinerary.preview_created";
            out.setContent(messages.get(key, language));
            out.setResponseStatus("NEEDS_REVIEW".equals(itineraryCard.status()) ? "NEEDS_REVIEW" : "ANSWERED");
        } else if (listCard != null) {
            out.setContent(messages.get("ai.itinerary.list_available", language));
            out.setResponseStatus("ANSWERED");
        } else if (historyCard != null) {
            out.setContent(messages.get("ai.itinerary.history_available", language));
            out.setResponseStatus("ANSWERED");
        } else if (paymentCard != null) {
            out.setContent(formatPaymentProvidersMessage(paymentCard, language));
            out.setResponseStatus("ANSWERED");
        } else if (comparisonCard != null) {
            out.setContent(formatComparisonFallbackSummary(comparisonCard, language));
            out.setResponseStatus("PARTIAL".equals(comparisonCard.status()) ? "PARTIAL" : "ANSWERED");
        } else if (reviewCard != null) {
            out.setContent(formatReviewFallbackSummary(reviewCard, language));
            out.setResponseStatus("ANSWERED");
        } else if (hasServiceResults) {
            out.setContent(messages.get("ai.search.results_available", language));
            out.setResponseStatus("ANSWERED");
        } else if (serviceDetailCard != null) {
            String quote = serviceQuote(serviceDetailCard, language);
            if (quote != null) {
                out.setContent(quote);
            } else {
                String name = String.valueOf(serviceDetailCard.facts().getOrDefault("name", ""));
                out.setContent(language == SupportedLanguage.EN
                        ? "Here are the verified details for " + name + ". See the service card below."
                        : "Dưới đây là thông tin chi tiết xác thực của dịch vụ " + name + ". Bạn có thể xem đầy đủ trong thẻ bên dưới.");
            }
            out.setResponseStatus("ANSWERED");
        } else if (noMatches) {
            out.setContent(messages.get("ai.search.no_matches", language));
            out.setResponseStatus("ANSWERED");
        } else {
            out.setContent(messages.get("ai.timeout", language));
            out.setResponseStatus("PARTIAL");
        }
        enrichGroundedCitations(out, cards, language, userMessage);
        return finish(conversationId, out, cards, state, route);
    }

    private String formatComparisonFallbackSummary(AssistantArtifact card, SupportedLanguage language) {
        boolean isEn = language == SupportedLanguage.EN;
        boolean partial = "PARTIAL".equals(card.status());
        Map<String, Object> facts = card.facts();
        NumberFormat fmt = NumberFormat.getNumberInstance(language.locale());
        List<String> lines = new ArrayList<>();
        String cheapestName = null;
        BigDecimal cheapestPrice = null;

        if (facts.get("matrix") instanceof List<?> matrix) {
            for (Object rowObj : matrix) {
                if (!(rowObj instanceof Map<?, ?> row)) continue;
                String name = row.get("serviceName") instanceof String s ? s
                        : (row.get("name") instanceof String s2 ? s2 : null);
                if (name == null || name.isBlank()) continue;
                String code = row.get("serviceCode") instanceof String c && !c.isBlank() ? " (#" + c + ")" : "";
                BigDecimal total = extractNumber(row.get("partyTotal"));
                if (total == null) total = extractNumber(row.get("lowestPartyTotal"));
                if (total == null) total = extractNumber(row.get("minPrice"));
                if (total != null && (cheapestPrice == null || total.compareTo(cheapestPrice) < 0)) {
                    cheapestPrice = total;
                    cheapestName = name + code;
                }
                String pricePart = total != null ? fmt.format(total) + (isEn ? " VND" : " ₫")
                        : (isEn ? "price unavailable" : "chưa có giá khả dụng");
                lines.add("- **" + name + "**" + code + ": " + pricePart);
            }
        }
        if (lines.isEmpty() && facts.get("services") instanceof List<?> services) {
            for (Object svcObj : services) {
                if (!(svcObj instanceof Map<?, ?> svc)) continue;
                String name = svc.get("name") instanceof String s ? s : null;
                if (name == null || name.isBlank()) continue;
                String code = svc.get("serviceCode") instanceof String c && !c.isBlank() ? " (#" + c + ")" : "";
                lines.add("- **" + name + "**" + code);
            }
        }

        StringBuilder sb = new StringBuilder();
        if (partial) {
            sb.append(isEn
                    ? "Comparison data is currently partial because one or more source services could not be fully retrieved (status: PARTIAL). Below is the verified portion currently available:"
                    : "Kết quả so sánh hiện chỉ đầy đủ một phần do thiếu dữ liệu nguồn từ một hoặc nhiều dịch vụ (trạng thái: PARTIAL), nên chưa thể so sánh trọn vẹn cả hai lựa chọn. Phần thông tin đã xác thực:");
        } else {
            sb.append(messages.get("ai.search.comparison_available", language));
        }
        if (!lines.isEmpty()) {
            sb.append("\n").append(String.join("\n", lines));
        }
        if (!partial && cheapestName != null && cheapestPrice != null) {
            sb.append("\n").append(isEn
                    ? "Lower-priced option from current verified quotes: **" + cheapestName + "** (" + fmt.format(cheapestPrice) + " VND)."
                    : "Lựa chọn có chi phí thấp hơn theo báo giá xác thực hiện tại: **" + cheapestName + "** (" + fmt.format(cheapestPrice) + " ₫).");
        }
        return sb.toString();
    }

    private BigDecimal extractNumber(Object value) {
        if (value instanceof BigDecimal bd) return bd;
        if (value instanceof Number n) return new BigDecimal(n.toString());
        return null;
    }

    private String formatReviewFallbackSummary(AssistantArtifact card, SupportedLanguage language) {
        Map<String, Object> f = card.facts();
        Object avg = f.get("sampledAverageRating");
        Object sampled = f.get("sampledReviews");
        Object total = f.get("totalPublicReviews");
        Object status = f.get("status");
        return language == SupportedLanguage.EN
                ? String.format("Review summary: average %s/5 from %s/%s public reviews (status: %s).", avg, sampled, total, status)
                : String.format("Tổng hợp đánh giá: điểm trung bình %s/5 trên %s/%s đánh giá công khai (trạng thái: %s).", avg, sampled, total, status);
    }

    private UUID resolvePinnedOrderId(UUID userId, String contextType, String contextId) {
        if (contextType == null || contextId == null || contextId.isBlank()) {
            return null;
        }
        String normalizedType = contextType.trim().toUpperCase(Locale.ROOT);
        if (!Set.of("ORDER", "SUB_ORDER").contains(normalizedType)) {
            return null;
        }
        if (entityResolver != null && userId != null) {
            return entityResolver.resolveOrderForCustomer(userId, contextId)
                    .map(AiEntityReferenceResolver.ResolvedOrder::masterOrderId)
                    .orElse(null);
        }
        try {
            return UUID.fromString(contextId.trim());
        } catch (IllegalArgumentException ignored) {
            return null;
        }
    }

    private boolean isGuestOrderInquiry(String message, String contextType, String contextId) {
        if (contextType != null && Set.of("ORDER", "SUB_ORDER").contains(contextType.trim().toUpperCase(Locale.ROOT))
                && contextId != null && !contextId.isBlank()) {
            return true;
        }
        String norm = CopilotRequest.normalize(message);
        if (MY_ORDERS_QUERY.matcher(norm).find()) {
            return true;
        }
        if (entityResolver != null) {
            if (!entityResolver.extractCodes(message, Set.of("ORD", "SUB", "DNS")).isEmpty()) {
                return true;
            }
            return !entityResolver.extractUuids(message).isEmpty() && ORDER_CONTEXT_KEYWORDS.matcher(norm).find();
        }
        return false;
    }

    private UUID resolveCustomerOrderFromTurn(UUID userId, String rawMessage, String normalizedQuery,
                                              UUID pinnedOrderId, ObjectNode state) {
        if (pinnedOrderId != null) {
            return pinnedOrderId;
        }
        if (userId != null && entityResolver != null) {
            var resolved = entityResolver.resolveOrderForCustomer(userId, rawMessage);
            if (resolved.isPresent()) {
                return resolved.get().masterOrderId();
            }
        }
        if (state != null && state.path("displayedOrders").isArray() && rawMessage != null) {
            Matcher idxMatch = ORDER_INDEX_REF.matcher(normalizedQuery);
            if (idxMatch.find()) {
                int targetIdx = Integer.parseInt(idxMatch.group(1));
                for (JsonNode entry : state.path("displayedOrders")) {
                    if (entry.path("index").asInt(-1) == targetIdx && entry.hasNonNull("id")) {
                        try {
                            return UUID.fromString(entry.get("id").asText());
                        } catch (IllegalArgumentException ignored) { }
                    }
                }
            }
        }
        UUID rawUuid = PolicyChatAnswer.reference(rawMessage);
        if (rawUuid != null && isExplicitUnresolvedOrderContext(rawUuid, normalizedQuery)) {
            return rawUuid;
        }
        return null;
    }

    private boolean hasExplicitUnresolvedOrderRef(String rawMessage, String normalizedQuery) {
        if (entityResolver != null && !entityResolver.extractCodes(rawMessage, Set.of("ORD", "SUB", "DNS")).isEmpty()) {
            return true;
        }
        UUID rawUuid = PolicyChatAnswer.reference(rawMessage);
        return rawUuid != null && isExplicitUnresolvedOrderContext(rawUuid, normalizedQuery);
    }

    private boolean isExplicitUnresolvedOrderContext(UUID rawUuid, String normalizedQuery) {
        if (rawUuid == null || normalizedQuery == null || normalizedQuery.isBlank()) {
            return false;
        }
        if (NON_ORDER_ENTITY_CUE.matcher(normalizedQuery).find()) {
            return false;
        }
        if (entityResolver != null && entityResolver.isKnownNonOrderUuid(rawUuid)) {
            return false;
        }
        return ORDER_CONTEXT_KEYWORDS.matcher(normalizedQuery).find();
    }

    private boolean isCompoundPaymentQuery(String rawMessage, String normalizedQuery) {
        if (PolicyChatAnswer.reference(rawMessage) != null) {
            return true;
        }
        if (entityResolver != null && !entityResolver.extractCodes(rawMessage, Set.of("SRV", "SVC", "SLOT", "ORD", "SUB")).isEmpty()) {
            return true;
        }
        if (OTHER_TRAVEL_INTENT.matcher(normalizedQuery).find()
                || MY_ORDERS_QUERY.matcher(normalizedQuery).find()
                || POLICY_CLAIM.matcher(normalizedQuery).find()) {
            return true;
        }
        if (!TravelQueryParser.includedActivities(rawMessage).isEmpty()
                || TravelQueryParser.budget(rawMessage) != null
                || TravelQueryParser.date(rawMessage) != null) {
            return true;
        }
        return COMPOUND_INTENT_CONNECTOR.matcher(normalizedQuery).find()
                && COMPOUND_PAYMENT_SECOND_INTENT.matcher(normalizedQuery).find();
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
        if (normalizedQuery != null && WEATHER_COLOUR_CUE.matcher(normalizedQuery).find()) {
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
            attachOrderIntentCitations(cards, conversationId, language, userId, normalizedQuery);
            response.setContent(formatCustomerSupportMessage(card, language, normalizedQuery));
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
        response.setContent(formatOrderListMessage(card, language));
        response.setResponseStatus("ANSWERED");
        return finish(conversationId, response, List.of(card), state);
    }

    private String formatCustomerSupportMessage(AssistantArtifact card, SupportedLanguage language) {
        return formatCustomerSupportMessage(card, language, "");
    }

    private String formatCustomerSupportMessage(AssistantArtifact card, SupportedLanguage language, String normalizedQuery) {
        boolean isEn = language == SupportedLanguage.EN;
        String q = normalizedQuery == null ? "" : normalizedQuery;
        Object orderObj = card.facts().get("order");
        if (!(orderObj instanceof Map<?, ?> order)) {
            if (card.facts().get("cancellationPreview") instanceof Map<?, ?> preview && preview.get("refundAmount") instanceof Number amt) {
                String amountStr = NumberFormat.getNumberInstance(language.locale()).format(amt);
                return messages.get("ai.policy.verified_facts", language) + " (" + amountStr + (isEn ? " VND)" : " ₫)");
            }
            return messages.get("ai.policy.verified_facts", language);
        }
        String code = order.get("orderCode") instanceof String c && !c.isBlank() ? "#" + c : "#" + order.get("id");
        String status = String.valueOf(order.get("status"));
        String payment = String.valueOf(order.get("paymentStatus"));
        NumberFormat fmt = NumberFormat.getNumberInstance(language.locale());
        String total = order.get("totalAmount") instanceof Number n
                ? fmt.format(n) + (isEn ? " VND" : " ₫") : "-";
        StringBuilder sb = new StringBuilder();
        sb.append(messages.get("ai.order.detail_verified", language)).append("\n");
        sb.append(isEn
                ? String.format("- **Order**: %s | **Status**: %s | **Payment**: %s | **Total**: %s", code, status, payment, total)
                : String.format("- **Mã đơn**: %s | **Trạng thái**: %s | **Thanh toán**: %s | **Tổng tiền**: %s", code, status, payment, total));
        List<?> itemsList = order.get("items") instanceof List<?> rawItems ? rawItems : List.of();
        for (Object itemObj : itemsList) {
            if (!(itemObj instanceof Map<?, ?> item)) continue;
            String subCode = item.get("subOrderCode") instanceof String sc && !sc.isBlank() ? "#" + sc : "";
            String svc = item.get("serviceName") instanceof String sn && !sn.isBlank() ? sn : (isEn ? "Service" : "Dịch vụ");
            String slotDate = formatSlotDatePart(item.get("slotDate"), isEn);
            String slotStart = formatSlotTimePart(item.get("slotStartTime"));
            String slotEnd = formatSlotTimePart(item.get("slotEndTime"));
            String slotInfo = slotDate;
            if (!slotStart.isBlank()) {
                String range = slotEnd.isBlank() ? slotStart : slotStart + "–" + slotEnd;
                slotInfo = slotInfo.isBlank() ? range : slotInfo + " " + range;
            }
            sb.append("\n  • ").append(subCode.isBlank() ? "" : subCode + " — ").append(svc);
            if (!slotInfo.isBlank()) sb.append(" (").append(slotInfo).append(")");
            sb.append(" [").append(item.get("status")).append("]");
            if (item.get("optionType") instanceof String ot && !ot.isBlank()) {
                sb.append(" · ").append(ot);
            }
        }
        appendIntentDetails(sb, order, itemsList, card.facts(), fmt, isEn, q);
        return sb.toString();
    }

    private void attachOrderIntentCitations(
            List<AssistantArtifact> cards, UUID conversationId, SupportedLanguage language, UUID userId, String q) {
        if (q == null || q.isBlank()) return;
        if (WAIVER_OR_QR_CUE.matcher(q).find()) {
            cards.addAll(knowledgeCitation(conversationId, language, userId, "customer-booking-check-in", "group-and-waiver"));
            cards.addAll(knowledgeCitation(conversationId, language, userId, "customer-booking-check-in", "payment-and-qr"));
        }
        if (HOLD_DEADLINE_CUE.matcher(q).find()) {
            cards.addAll(knowledgeCitation(conversationId, language, userId, "customer-booking-check-in", "select-and-hold"));
        }
        if (PRIVATE_LATE_CUE.matcher(q).find()) {
            cards.addAll(knowledgeCitation(conversationId, language, userId, "customer-booking-check-in", "shared-and-private"));
        }
        if (VOUCHER_TURNAROUND_CUE.matcher(q).find()) {
            cards.addAll(knowledgeCitation(conversationId, language, userId, "customer-refund-support", "weather-and-operator-changes"));
        }
        if (PolicyChatAnswer.isRefundProgressInquiry(q)) {
            cards.addAll(knowledgeCitation(conversationId, language, userId, "customer-refund-support", "dispute-and-refund-status"));
        } else if (PolicyChatAnswer.isCancelSimulationInquiry(q) || q.contains("hoan") || q.contains("refund")) {
            cards.addAll(knowledgeCitation(conversationId, language, userId, "customer-refund-support", "cancellation-preview"));
        }
        if (DISPUTE_FILING_CUE.matcher(q).find()) {
            cards.addAll(knowledgeCitation(conversationId, language, userId, "customer-refund-support", "dispute-and-refund-status"));
        }
        if (RESCHEDULE_INTENT_CUE.matcher(q).find()) {
            cards.addAll(knowledgeCitation(conversationId, language, userId, "customer-refund-support", "reschedule-request"));
        }
        if (RED_WEATHER_ISSUE_CUE.matcher(q).find()) {
            cards.addAll(knowledgeCitation(conversationId, language, userId, "customer-weather", "official-bulletins"));
            cards.addAll(knowledgeCitation(conversationId, language, userId, "customer-weather", "assessment-colours"));
            cards.addAll(knowledgeCitation(conversationId, language, userId, "customer-refund-support", "weather-and-operator-changes"));
        }
    }

    private void appendIntentDetails(
            StringBuilder sb, Map<?, ?> order, List<?> itemsList, Map<String, Object> facts,
            NumberFormat fmt, boolean isEn, String q) {
        if (WAIVER_OR_QR_CUE.matcher(q).find()) {
            sb.append("\n\n").append(isEn
                    ? "Safety waiver & QR check-in: A chat message cannot sign a waiver. Open each sub-order/item in your account to accept any pending safety waiver before checkout/departure. "
                      + "QR ticket sharing depends on option/item rules: each separate sub-order has its own QR ticket in the booking account — SHARED items apply per guest/ticket quantity on that item, while PRIVATE packages apply to that private party only (separate items cannot automatically share one QR):"
                    : "Cam kết an toàn & mã QR: Tin nhắn trong chat không thay thế bước ký cam kết. Hãy mở từng hạng mục trong đơn để xác nhận cam kết an toàn còn thiếu trước khi thanh toán/khởi hành. "
                      + "Quy tắc dùng chung mã QR phụ thuộc từng hạng mục/gói: mỗi đơn con có mã QR riêng trong tài khoản đặt đơn — gói SHARED (ghép) gắn theo số lượng vé của đúng mục đó, còn gói PRIVATE (thuê riêng) áp dụng cho nhóm thuê riêng (không tự động dùng chéo QR của một mục cho hạng mục khác):");
            for (Object itemObj : itemsList) {
                if (!(itemObj instanceof Map<?, ?> item)) continue;
                String subCode = item.get("subOrderCode") instanceof String sc && !sc.isBlank() ? "#" + sc : String.valueOf(item.get("id"));
                Boolean req = item.get("waiverRequired") instanceof Boolean b ? b : null;
                Boolean acc = item.get("waiverAccepted") instanceof Boolean b ? b : null;
                String optType = item.get("optionType") instanceof String ot && !ot.isBlank() ? " [" + ot + "]" : "";
                String state = Boolean.TRUE.equals(req)
                        ? (Boolean.TRUE.equals(acc) ? (isEn ? "waiver signed" : "đã ký cam kết") : (isEn ? "waiver MISSING" : "CHƯA ký cam kết"))
                        : (Boolean.FALSE.equals(acc) ? (isEn ? "waiver pending" : "chờ xác nhận cam kết") : (isEn ? "check item details" : "xem trong chi tiết mục"));
                sb.append("\n  - ").append(subCode).append(optType).append(": ").append(state);
            }
        }
        if (HOLD_DEADLINE_CUE.matcher(q).find()) {
            String holdText = formatDeadlineVietnam(order.get("holdExpiresAt"));
            String paymentText = formatDeadlineVietnam(order.get("paymentDeadline"));
            if (!holdText.isBlank() || !paymentText.isBlank()) {
                StringBuilder holdMsg = new StringBuilder("\n\n");
                if (!holdText.isBlank()) {
                    holdMsg.append(isEn
                            ? "Booking hold expiration (`holdExpiresAt` / `expiresAt`): " + holdText + ". "
                            : "Thời hạn giữ chỗ hiện tại của booking (`holdExpiresAt` / `expiresAt`): " + holdText + ". ");
                }
                if (!paymentText.isBlank()) {
                    holdMsg.append(isEn
                            ? "Order payment cutoff (`paymentDeadline`): " + paymentText + ". "
                            : "Hạn thanh toán đơn hàng (`paymentDeadline`): " + paymentText + ". ");
                }
                holdMsg.append(isEn
                        ? "Follow the live timer shown on your exact booking/order rather than generic examples; chat cannot create or extend a hold."
                        : "Luôn bám theo đồng hồ đếm ngược trên đúng booking/đơn hàng này (trợ lý chat không thể tạo hoặc gia hạn giữ chỗ).");
                sb.append(holdMsg);
            }
        }
        if (PRIVATE_LATE_CUE.matcher(q).find()) {
            sb.append("\n\n").append(isEn
                    ? "Package timing: For PRIVATE options, late arrival does NOT shift or extend the end time — remaining time still ends at the booked slot end time, subject to slot eligibility and operator confirmation (shared cutoff rules do not convert a private slot into a shared extension)."
                    : "Quy định gói thuê & đến muộn: Với gói PRIVATE (thuê riêng), thời lượng sử dụng còn lại vẫn kết thúc đúng giờ kết thúc ca đã đặt (không tự động kéo dài bù giờ), phụ thuộc trạng thái đủ điều kiện của ca và xác nhận vận hành.");
        }
        if (VOUCHER_TURNAROUND_CUE.matcher(q).find()) {
            sb.append("\n\n").append(isEn
                    ? "No 12-month voucher or fixed partial-refund guarantee is verified here, and chat cannot issue vouchers. Submit a support request (`CONTACT_SUPPORT`) citing the disrupted/partially used item and on-site notices for review."
                    : "Hệ thống chưa xác nhận quyền lợi voucher 12 tháng hay mức hoàn cố định từ nguồn cũ và trợ lý không thể cấp voucher qua chat. Hãy gửi yêu cầu hỗ trợ (`CONTACT_SUPPORT`) kèm chi tiết hạng mục bị ảnh hưởng để được xử lý theo thực tế.");
        }
        Object refundsObj = facts.get("refunds");
        boolean hasRefundRecords = refundsObj instanceof List<?> rList && !rList.isEmpty();
        boolean refundStatusTurn = PolicyChatAnswer.isRefundProgressInquiry(q)
                || (!PolicyChatAnswer.isCancelSimulationInquiry(q) && hasRefundRecords
                        && CopilotRequest.words("hoan|refund|tien|money|bank|status|trang thai").matcher(q).find());
        if (refundStatusTurn) {
            sb.append("\n\n").append(isEn
                    ? "Refund request progress & bank crediting: Submitting a refund request, gateway processing, and bank settlement are separate steps (chat cannot promise a bank arrival date or issue refunds)."
                    : "Tiến độ hoàn tiền & ghi có ngân hàng: Yêu cầu hoàn tiền, xử lý qua cổng thanh toán và thời gian ngân hàng ghi có là các bước tách biệt (trợ lý không cam kết ngày tiền về và không tự phát lệnh hoàn).");
            if (refundsObj instanceof List<?> refunds && !refunds.isEmpty()) {
                for (Object rObj : refunds) {
                    if (!(rObj instanceof Map<?, ?> r)) continue;
                    String amt = r.get("amount") instanceof Number n ? fmt.format(n) + (isEn ? " VND" : " ₫") : "-";
                    sb.append("\n  - ").append(r.get("refundCode")).append(" | status=").append(r.get("status"))
                            .append(" | amount=").append(amt).append(" | reason=").append(r.get("reason"));
                }
            } else {
                sb.append(" ").append(isEn
                        ? "No completed gateway credit record is present on this order yet; use `CONTACT_SUPPORT` to trace with the gateway."
                        : "Hiện chưa có bản ghi hoàn tiền đã ghi có hoàn tất trên đơn này; bạn có thể dùng kênh hỗ trợ (`CONTACT_SUPPORT`) để tra soát.");
            }
        }
        if (DISPUTE_FILING_CUE.matcher(q).find()) {
            int windowDays = DisputeWindowService.filingWindowDays();
            LocalDateTime nowVn = LocalDateTime.now(disputeClock);
            ZoneId zoneVn = disputeClock.getZone();
            OffsetDateTime orderCreatedAt = parseOffsetDateTime(order.get("createdAt"));
            sb.append("\n\n").append(isEn
                    ? "In-app dispute submission window is " + windowDays + " days in backend rules (aligned with dispute API: CHECKED_IN/NO_SHOW may file before departure; CONFIRMED/COMPLETED require departure start and stay within " + windowDays + " days). If in-app filing is unavailable, use `CONTACT_SUPPORT`:"
                    : "Cửa sổ kỹ thuật gửi khiếu nại trên ứng dụng là " + windowDays + " ngày theo đúng quy tắc API khiếu nại (`CHECKED_IN`/`NO_SHOW` được mở cả trước giờ khởi hành; `CONFIRMED`/`COMPLETED` cần đã qua thời điểm bắt đầu ca và trong hạn " + windowDays + " ngày). Nếu gửi trực tiếp không khả dụng, bạn có thể dùng kênh hỗ trợ (`CONTACT_SUPPORT`):");
            for (Object itemObj : itemsList) {
                if (!(itemObj instanceof Map<?, ?> item)) continue;
                String subCode = item.get("subOrderCode") instanceof String sc && !sc.isBlank() ? "#" + sc : String.valueOf(item.get("id"));
                String rawStatus = item.get("status") == null ? "UNKNOWN" : String.valueOf(item.get("status"));
                SubOrderStatus parsedStatus = parseSubOrderStatus(rawStatus);
                LocalDate slotDate = parseSlotLocalDate(item.get("slotDate"));
                LocalTime slotStart = parseSlotLocalTime(item.get("slotStartTime"));
                String eligibilityLabel;
                if (parsedStatus == null) {
                    eligibilityLabel = isEn
                            ? "status=" + rawStatus + " (check item eligibility details)"
                            : "trạng thái=" + rawStatus + " (kiểm tra điều kiện hạng mục)";
                } else {
                    DisputeWindowService.DisputeEligibility eligibility = DisputeWindowService.evaluateEligibility(
                            parsedStatus, slotDate, slotStart, orderCreatedAt, nowVn, zoneVn);
                    long daysSince = eligibility.daysSinceExperience();
                    switch (eligibility.code()) {
                        case ELIGIBLE -> {
                            boolean earlyCheckedInOrNoShow = (parsedStatus == SubOrderStatus.CHECKED_IN || parsedStatus == SubOrderStatus.NO_SHOW)
                                    && ((eligibility.scheduledStart() != null && eligibility.scheduledStart().isAfter(nowVn))
                                            || (slotDate != null && slotDate.isAfter(nowVn.toLocalDate())));
                            if (earlyCheckedInOrNoShow) {
                                eligibilityLabel = isEn
                                        ? "status=" + rawStatus + " — ELIGIBLE in-app right now (CHECKED_IN/NO_SHOW may open a dispute early before scheduled departure "
                                          + (eligibility.scheduledStart() != null ? eligibility.scheduledStart() : slotDate) + ")"
                                        : "trạng thái=" + rawStatus + " — ĐỦ ĐIỀU KIỆN gửi khiếu nại trên app ngay (trạng thái `CHECKED_IN`/`NO_SHOW` được phép gửi sớm trước giờ khởi hành "
                                          + (eligibility.scheduledStart() != null ? eligibility.scheduledStart() : slotDate) + ")";
                            } else {
                                eligibilityLabel = isEn
                                        ? "status=" + rawStatus + ", day +" + daysSince + "/" + windowDays + " — ELIGIBLE within " + windowDays + "-day in-app window"
                                        : "trạng thái=" + rawStatus + ", ngày +" + daysSince + "/" + windowDays + " — ĐỦ ĐIỀU KIỆN gửi trên app (còn trong cửa sổ " + windowDays + " ngày)";
                            }
                        }
                        case NOT_STARTED_YET -> {
                            String startDesc = eligibility.scheduledStart() != null
                                    ? eligibility.scheduledStart().toString().replace('T', ' ')
                                    : String.valueOf(eligibility.experienceDate());
                            eligibilityLabel = isEn
                                    ? "status=" + rawStatus + " — NOT YET ELIGIBLE in-app before scheduled start (" + startDesc + "; only CHECKED_IN/NO_SHOW may file early)"
                                    : "trạng thái=" + rawStatus + " — CHƯA TỚI GIỜ MỞ KHIẾU NẠI trên app (phải chờ qua thời điểm bắt đầu ca " + startDesc + "; chỉ CHECKED_IN/NO_SHOW mới được gửi sớm)";
                        }
                        case WINDOW_EXPIRED -> eligibilityLabel = isEn
                                ? "status=" + rawStatus + ", day +" + daysSince + " (> " + windowDays + "d) — EXPIRED in-app window; use CONTACT_SUPPORT"
                                : "trạng thái=" + rawStatus + ", ngày +" + daysSince + " (> " + windowDays + " ngày) — đã hết cửa sổ gửi trực tiếp trên app; hãy dùng CONTACT_SUPPORT";
                        case INVALID_STATUS -> eligibilityLabel = isEn
                                ? "status=" + rawStatus + " — NOT ELIGIBLE for in-app dispute (only COMPLETED/CONFIRMED/CHECKED_IN/NO_SHOW allowed); use CONTACT_SUPPORT"
                                : "trạng thái=" + rawStatus + " — KHÔNG ĐỦ TRẠNG THÁI mở khiếu nại trực tiếp (chỉ áp dụng cho COMPLETED/CONFIRMED/CHECKED_IN/NO_SHOW); hãy dùng CONTACT_SUPPORT";
                        default -> eligibilityLabel = "status=" + rawStatus;
                    }
                }
                sb.append("\n  - ").append(subCode).append(": ").append(eligibilityLabel);
            }
        }
        if (RESCHEDULE_INTENT_CUE.matcher(q).find()) {
            sb.append("\n\n").append(isEn
                    ? "Rescheduling: Sending a reschedule request (`REQUEST_CHANGE_WITH_CONFIRMATION`) and updating/holding the slot are two separate steps requiring operator/human approval — nothing is changed or held automatically."
                    : "Đổi lịch / đổi ca: Việc gửi yêu cầu đổi lịch (`REQUEST_CHANGE_WITH_CONFIRMATION`) và xác nhận đổi sang ca mới là hai bước tách biệt cần kiểm tra và phê duyệt — hệ thống không tự động giữ chỗ hay đổi ca qua chat.");
        }
        if (RED_WEATHER_ISSUE_CUE.matcher(q).find()) {
            sb.append("\n\n").append(isEn
                    ? "Weather assessment vs. official bulletin: DANASEA RED alert indicates high operational risk and does NOT directly convert to meteorological disaster level 4; refunds depend on actual disruption/policy rules, not automatic approval from chat. Check live slot status and official port/operator notices:"
                    : "Màu cảnh báo vs. cấp thiên tai: Màu ĐỎ (RED) trên DANASEA là đánh giá rủi ro dịch vụ, KHÔNG quy đổi trực tiếp sang cấp độ rủi ro thiên tai cấp 4; việc hủy hay hoàn tiền phụ thuộc trạng thái xử lý ca thực tế và thông báo chính thức của vận hành/cảng vụ chứ không tự động hoàn qua chat:");
            for (Object itemObj : itemsList) {
                if (!(itemObj instanceof Map<?, ?> item)) continue;
                String subCode = item.get("subOrderCode") instanceof String sc && !sc.isBlank() ? "#" + sc : String.valueOf(item.get("id"));
                String itemStatus = item.get("status") == null ? "UNKNOWN" : String.valueOf(item.get("status"));
                String statusNote = "CANCELLED".equalsIgnoreCase(itemStatus)
                        ? (isEn ? "CANCELLED (check refund record & operator notice)" : "ĐÃ HỦY (kiểm tra hồ sơ hoàn tiền & thông báo vận hành)")
                        : (isEn ? itemStatus + " (not yet cancelled by weather job/operator — verify live departure alert)" : itemStatus + " (chưa chuyển hủy tự động — kiểm tra trạng thái ca & lệnh đóng vùng thực tế)");
                sb.append("\n  - ").append(subCode).append(": ").append(statusNote);
            }
        }
        if (facts.get("cancellationPreview") instanceof Map<?, ?> preview && preview.get("refundAmount") instanceof Number refund) {
            String refundStr = fmt.format(refund) + (isEn ? " VND" : " ₫");
            String pctStr = preview.get("refundPercentage") instanceof Number p
                    ? " (" + new BigDecimal(p.toString()).stripTrailingZeros().toPlainString() + "%)" : "";
            sb.append("\n\n").append(isEn
                    ? "Estimated cancellation refund: " + refundStr + pctStr + " (read-only preview, no cancellation or refund executed)."
                    : "Dự kiến hoàn hủy: " + refundStr + pctStr + " (chỉ xem trước, chưa thực hiện hủy/hoàn).");
            if (preview.get("items") instanceof List<?> pItems && !pItems.isEmpty()) {
                for (Object piObj : pItems) {
                    if (!(piObj instanceof Map<?, ?> pi)) continue;
                    String subId = resolvePreviewSubOrderCode(pi, itemsList);
                    String pAmt = pi.get("refundAmount") instanceof Number n ? fmt.format(n) + (isEn ? " VND" : " ₫") : "-";
                    String pPct = pi.get("refundPercentage") instanceof Number n
                            ? new BigDecimal(n.toString()).stripTrailingZeros().toPlainString() + "%" : "-";
                    String policyApplied = pi.get("policyApplied") == null ? (isEn ? "unverified" : "chưa xác minh") : String.valueOf(pi.get("policyApplied"));
                    sb.append("\n  • ").append(subId).append(": ").append(pPct).append(" (").append(pAmt).append(") — ").append(policyApplied);
                }
            }
        }
    }

    private String formatDeadlineVietnam(Object deadlineVal) {
        if (deadlineVal == null) return "";
        try {
            OffsetDateTime dt = deadlineVal instanceof OffsetDateTime o
                    ? o : OffsetDateTime.parse(String.valueOf(deadlineVal).trim());
            var vn = dt.atZoneSameInstant(ZoneId.of("Asia/Ho_Chi_Minh"));
            long mins = Duration.between(OffsetDateTime.now(), dt).toMinutes();
            String formatted = vn.format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm (XXX)"));
            return mins >= 0 ? formatted + " (~" + mins + " min / phút remaining)" : formatted;
        } catch (RuntimeException ex) {
            return String.valueOf(deadlineVal).trim();
        }
    }

    private String formatConcreteSharedCheckinWindow(String rawMessage, SupportedLanguage language) {
        if (rawMessage == null || rawMessage.isBlank()) return "";
        Matcher m = DEPARTURE_CLOCK_TIME.matcher(CopilotRequest.normalize(rawMessage));
        if (!m.find()) return "";
        try {
            int hour = Integer.parseInt(m.group(1));
            int minute = m.group(2) != null ? Integer.parseInt(m.group(2)) : 0;
            if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return "";
            LocalTime start = LocalTime.of(hour, minute);
            LocalTime standard = start.minusMinutes(30);
            LocalTime cutoff = start.minusMinutes(15);
            String startStr = String.format("%02d:%02d", start.getHour(), start.getMinute());
            String stdStr = String.format("%02d:%02d", standard.getHour(), standard.getMinute());
            String cutStr = String.format("%02d:%02d", cutoff.getHour(), cutoff.getMinute());
            return language == SupportedLanguage.EN
                    ? String.format("For the %s shared departure: standard check-in arrival is %s and final cutoff is %s (arrivals after %s cannot pass the standard cutoff).",
                            startStr, stdStr, cutStr, cutStr)
                    : String.format("Đối với ca ghép đoàn %s: mốc có mặt chuẩn là %s và mốc chót của cửa sổ check-in là %s (đến sau %s đã qua hạn chót nên hệ thống không chấp nhận check-in tự động).",
                            startStr, stdStr, cutStr, cutStr);
        } catch (RuntimeException ex) {
            return "";
        }
    }

    private String formatSlotDatePart(Object dateVal, boolean isEn) {
        if (dateVal == null) return "";
        if (dateVal instanceof List<?> parts && parts.size() >= 3) {
            int year = ((Number) parts.get(0)).intValue();
            int month = ((Number) parts.get(1)).intValue();
            int day = ((Number) parts.get(2)).intValue();
            return isEn
                    ? String.format("%04d-%02d-%02d", year, month, day)
                    : String.format("%02d/%02d/%04d", day, month, year);
        }
        String text = String.valueOf(dateVal).trim();
        if (!isEn && text.matches("\\d{4}-\\d{2}-\\d{2}")) {
            String[] p = text.split("-");
            return p[2] + "/" + p[1] + "/" + p[0];
        }
        return text;
    }

    private String formatSlotTimePart(Object timeVal) {
        if (timeVal == null) return "";
        if (timeVal instanceof List<?> parts && parts.size() >= 2) {
            return String.format("%02d:%02d", ((Number) parts.get(0)).intValue(), ((Number) parts.get(1)).intValue());
        }
        String text = String.valueOf(timeVal).trim();
        return text.length() >= 5 && text.charAt(2) == ':' ? text.substring(0, 5) : text;
    }

    private String formatOrderListMessage(AssistantArtifact card, SupportedLanguage language) {
        boolean isEn = language == SupportedLanguage.EN;
        if (!(card.facts().get("orders") instanceof List<?> orders) || orders.isEmpty()) {
            return messages.get("ai.order.list_empty", language);
        }
        NumberFormat fmt = NumberFormat.getNumberInstance(language.locale());
        StringBuilder sb = new StringBuilder(messages.get("ai.order.list_available", language));
        for (int i = 0; i < orders.size(); i++) {
            if (!(orders.get(i) instanceof Map<?, ?> o)) continue;
            int idx = o.get("index") instanceof Number n ? n.intValue() : i + 1;
            String code = o.get("orderCode") instanceof String c && !c.isBlank() ? "#" + c : String.valueOf(o.get("id"));
            String total = o.get("totalAmount") instanceof Number n ? fmt.format(n) + (isEn ? " VND" : " ₫") : "-";
            sb.append("\n").append(idx).append(". **").append(code).append("** — ")
                    .append(o.get("status")).append(" (").append(total).append(")");
        }
        return sb.toString();
    }

    private boolean containsPolicyKeywords(String content) {
        return POLICY_CLAIM.matcher(TravelQueryParser.normalize(content)).find();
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

    private static LocalDate parseSlotLocalDate(Object dateVal) {
        if (dateVal == null) return null;
        if (dateVal instanceof LocalDate ld) return ld;
        if (dateVal instanceof List<?> parts && parts.size() >= 3) {
            try {
                return LocalDate.of(
                        ((Number) parts.get(0)).intValue(),
                        ((Number) parts.get(1)).intValue(),
                        ((Number) parts.get(2)).intValue());
            } catch (RuntimeException ignored) {
                return null;
            }
        }
        try {
            return LocalDate.parse(String.valueOf(dateVal).trim());
        } catch (RuntimeException ignored) {
            return null;
        }
    }

    private static LocalTime parseSlotLocalTime(Object timeVal) {
        if (timeVal == null) return null;
        if (timeVal instanceof LocalTime lt) return lt;
        if (timeVal instanceof List<?> parts && parts.size() >= 2) {
            try {
                return LocalTime.of(
                        ((Number) parts.get(0)).intValue(),
                        ((Number) parts.get(1)).intValue());
            } catch (RuntimeException ignored) {
                return null;
            }
        }
        try {
            String raw = String.valueOf(timeVal).trim();
            return raw.length() >= 5 ? LocalTime.parse(raw.substring(0, 5)) : LocalTime.parse(raw);
        } catch (RuntimeException ignored) {
            return null;
        }
    }

    private static SubOrderStatus parseSubOrderStatus(Object statusVal) {
        if (statusVal == null) return null;
        try {
            return SubOrderStatus.valueOf(String.valueOf(statusVal).trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ignored) {
            return null;
        }
    }

    private static OffsetDateTime parseOffsetDateTime(Object val) {
        if (val == null) return null;
        if (val instanceof OffsetDateTime odt) return odt;
        try {
            return OffsetDateTime.parse(String.valueOf(val).trim());
        } catch (RuntimeException ignored) {
            return null;
        }
    }

    private static String resolvePreviewSubOrderCode(Map<?, ?> pi, List<?> itemsList) {
        if (pi.get("subOrderCode") instanceof String sc && !sc.isBlank()) {
            return sc.startsWith("#") ? sc : "#" + sc;
        }
        Object targetId = pi.get("subOrderId");
        if (targetId != null && itemsList != null) {
            String targetStr = String.valueOf(targetId);
            for (Object itemObj : itemsList) {
                if (!(itemObj instanceof Map<?, ?> item)) continue;
                if (targetStr.equals(String.valueOf(item.get("id")))
                        && item.get("subOrderCode") instanceof String sc && !sc.isBlank()) {
                    return sc.startsWith("#") ? sc : "#" + sc;
                }
            }
        }
        return targetId == null ? "-" : "#SUB-" + targetId.toString().substring(0, Math.min(8, targetId.toString().length())).toUpperCase();
    }

    private static String redactSensitiveIdentityText(String text) {
        return SensitiveIdentitySanitizer.sanitizeForStorage(text);
    }

}
