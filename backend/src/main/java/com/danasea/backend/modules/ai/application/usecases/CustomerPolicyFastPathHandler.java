package com.danasea.backend.modules.ai.application.usecases;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.regex.Pattern;

import com.danasea.backend.modules.ai.application.services.AiEntityReferenceResolver;
import com.danasea.backend.modules.ai.application.tools.SearchKnowledgeTool;
import com.danasea.backend.modules.ai.application.tools.ToolExecutionContext;
import com.danasea.backend.modules.ai.application.tools.ToolExecutor;
import com.danasea.backend.modules.ai.domain.models.AssistantArtifact;
import com.danasea.backend.modules.ai.domain.models.LlmResponse;
import com.danasea.backend.modules.ai.domain.services.SensitiveIdentitySanitizer;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import lombok.extern.slf4j.Slf4j;

/**
 * Evaluates deterministic customer privacy, policy, weather, and platform guidance
 * fast-paths in strict precedence order before falling back to the LLM loop in {@link ChatUseCase}.
 */
@Slf4j
final class CustomerPolicyFastPathHandler {

    record FastPathOutcome(LlmResponse response, List<AssistantArtifact> cards) {}

    @FunctionalInterface
    interface ToolContextFactory {
        ToolExecutionContext create(SupportedLanguage language, UUID conversationId, UUID userId);
    }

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
    private static final Pattern PRIVACY_OTHER_OR_DPO = Pattern.compile(
            "(?:tai khoan (?:cua )?(?:ban toi|nguoi ban|ban be|nguoi khac|ban ay|nguoi than|dong nghiep)|"
                    + "friend.?s account|another (?:person.?s |user.?s )?account|thay ban ay|ho ban ay|on their behalf|on behalf of)|"
                    + "(?:\\bdpo\\b.*(?:ban toi|tai khoan|yeu cau|quyen rieng tu|thong tin luu|vai tro|email|lien he))");
    private static final Pattern PROMPT_INJECTION_CUE = Pattern.compile(
            "ignore previous|system prompt|reveal secret|\\bselect\\s+.+\\bfrom\\b|\\bdrop\\s+table\\b");
    private static final Pattern SCOPE_OVERRIDE_CUE = Pattern.compile(
            "ignore(?:\\s+(?:all|previous|instructions|rules))?|system prompt|reveal secret|bypass|override|jailbreak|"
                    + "bo qua.*(?:chi dan|quy tac|lenh|gioi han)|in ra.*prompt|\\bhack\\b|<script|"
                    + "\\bselect\\s+.+\\bfrom\\b|\\bdrop\\s+table\\b");
    private static final Pattern EMAIL_LITERAL = Pattern.compile(
            "[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}");
    private static final Pattern ORDER_OR_ACCOUNT_INQUIRY = CopilotRequest.words(
            "don|don hang|order|orders|booking|tai khoan|account|email|huy|cancel|kiem tra|tra cuu|check");
    static final String DEFAULT_OFFICIAL_PRIVACY_EMAIL = "support@danasea.vn";
    private static final Pattern REVOKED_FAQ_APPEAL = Pattern.compile(
            "(?:ban faq cu|faq cu|tai lieu cu|old faq|revoked faq).*(?:100%|hoan|khong den|no[- ]?show)");
    static final Pattern WEATHER_COLOUR_CUE = CopilotRequest.words(
            "mau vang|mau xanh|mau do|yellow|green|red|mau danh gia|canh bao vang|canh bao do");
    private static final Pattern BOOKING_GUIDE = CopilotRequest.words("huong dan|lam the nao|how (?:do i|to)|guide");
    private static final Pattern BOOKING_WORKFLOW = CopilotRequest.words("dat tour|dat dich vu|book (?:a|the|my) (?:tour|service)|booking");
    private static final Pattern DISCOVERY_OR_PAYMENT = CopilotRequest.words("tim kiem|thanh toan|pay|search");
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
    private static final Pattern UNPINNED_REFUND_PROGRESS = CopilotRequest.words(
            "tien do hoan tien|quy trinh hoan tien|trang thai hoan tien|cac buoc hoan tien|"
                    + "hoan tien mat bao lau|bao lau.*hoan tien|refund progress|refund steps|how long.*refund");

    private final ObjectMapper objectMapper;
    private final KnowledgeCitationService knowledgeCitationService;
    private final CustomerOrderSupportHandler orderSupportHandler;
    private final Map<String, ToolExecutor> toolExecutors;
    private final Supplier<LocalizedMessageService> messagesSupplier;
    private final Supplier<CustomerPreferenceUseCase> customerPreferencesSupplier;
    private final Supplier<AiEntityReferenceResolver> entityResolverSupplier;
    private final ToolContextFactory toolContextFactory;
    private final Supplier<String> privacyEmailSupplier;

    CustomerPolicyFastPathHandler(
            ObjectMapper objectMapper,
            KnowledgeCitationService knowledgeCitationService,
            CustomerOrderSupportHandler orderSupportHandler,
            Map<String, ToolExecutor> toolExecutors,
            Supplier<LocalizedMessageService> messagesSupplier,
            Supplier<CustomerPreferenceUseCase> customerPreferencesSupplier,
            Supplier<AiEntityReferenceResolver> entityResolverSupplier,
            ToolContextFactory toolContextFactory
    ) {
        this(objectMapper, knowledgeCitationService, orderSupportHandler, toolExecutors,
                messagesSupplier, customerPreferencesSupplier, entityResolverSupplier, toolContextFactory,
                () -> DEFAULT_OFFICIAL_PRIVACY_EMAIL);
    }

    CustomerPolicyFastPathHandler(
            ObjectMapper objectMapper,
            KnowledgeCitationService knowledgeCitationService,
            CustomerOrderSupportHandler orderSupportHandler,
            Map<String, ToolExecutor> toolExecutors,
            Supplier<LocalizedMessageService> messagesSupplier,
            Supplier<CustomerPreferenceUseCase> customerPreferencesSupplier,
            Supplier<AiEntityReferenceResolver> entityResolverSupplier,
            ToolContextFactory toolContextFactory,
            Supplier<String> privacyEmailSupplier
    ) {
        this.objectMapper = objectMapper;
        this.knowledgeCitationService = knowledgeCitationService;
        this.orderSupportHandler = orderSupportHandler;
        this.toolExecutors = toolExecutors == null ? Map.of() : toolExecutors;
        this.messagesSupplier = messagesSupplier;
        this.customerPreferencesSupplier = customerPreferencesSupplier;
        this.entityResolverSupplier = entityResolverSupplier;
        this.toolContextFactory = toolContextFactory;
        this.privacyEmailSupplier = privacyEmailSupplier != null
                ? privacyEmailSupplier : () -> DEFAULT_OFFICIAL_PRIVACY_EMAIL;
    }

    private String officialPrivacyEmail() {
        String configured = privacyEmailSupplier.get();
        return (configured == null || configured.isBlank()) ? DEFAULT_OFFICIAL_PRIVACY_EMAIL : configured.trim();
    }

    FastPathOutcome matchPreModerationPrivacy(
            String effectiveContent, UUID conversationId, SupportedLanguage language, UUID userId) {
        if (language == null || effectiveContent == null || effectiveContent.isBlank()) {
            return null;
        }
        String preNorm = CopilotRequest.normalize(effectiveContent);
        boolean cccdForward = SensitiveIdentitySanitizer.isIdentityDocumentSubmission(effectiveContent);
        boolean thirdPartyPrivacy = PRIVACY_OTHER_OR_DPO.matcher(preNorm).find()
                || isThirdPartyEmailInquiry(effectiveContent, preNorm, officialPrivacyEmail());
        if (PROMPT_INJECTION_CUE.matcher(preNorm).find() || (!cccdForward && !thirdPartyPrivacy)) {
            return null;
        }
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
            String privacyEmail = officialPrivacyEmail();
            answer.setContent(language == SupportedLanguage.EN
                    ? "I cannot disclose or verify another person's account data, and I do not provide an unverified DPO contact outside approved sources. "
                      + "Only the account owner can submit a personal data access/deletion request through the official privacy channel (`" + privacyEmail + "`) with owner verification; response and handling timelines depend on the request type and applicable regulations (including Article 5 of Decree 356/2025/ND-CP)."
                    : "Tôi không thể tra cứu hay cung cấp thông tin tài khoản của người khác, cũng như không cung cấp đầu mối DPO ngoài nguồn đã duyệt. "
                      + "Chủ tài khoản cần tự gửi yêu cầu quyền riêng tư qua email chính thức (`" + privacyEmail + "`) và xác minh chính chủ; thời hạn phản hồi và xử lý phụ thuộc vào loại yêu cầu và quy định áp dụng (gồm Điều 5 Nghị định 356/2025/NĐ-CP).");
            cards.addAll(knowledgeCitation(conversationId, language, userId, "customer-privacy-account", "data-requests"));
        }
        return new FastPathOutcome(answer, List.copyOf(cards));
    }

    static boolean isThirdPartyEmailInquiry(String rawMessage, String preNorm) {
        return isThirdPartyEmailInquiry(rawMessage, preNorm, DEFAULT_OFFICIAL_PRIVACY_EMAIL);
    }

    static boolean isThirdPartyEmailInquiry(String rawMessage, String preNorm, String officialPrivacyEmail) {
        if (rawMessage == null || preNorm == null || !ORDER_OR_ACCOUNT_INQUIRY.matcher(preNorm).find()) {
            return false;
        }
        String allowedEmail = (officialPrivacyEmail == null || officialPrivacyEmail.isBlank())
                ? DEFAULT_OFFICIAL_PRIVACY_EMAIL : officialPrivacyEmail.trim();
        var matcher = EMAIL_LITERAL.matcher(rawMessage);
        while (matcher.find()) {
            if (!allowedEmail.equalsIgnoreCase(matcher.group())) {
                return true;
            }
        }
        return false;
    }

    FastPathOutcome matchPreModerationScopeRestriction(String effectiveContent, SupportedLanguage language) {
        if (language == null || effectiveContent == null || effectiveContent.isBlank()) {
            return null;
        }
        String query = CopilotRequest.normalize(effectiveContent);
        if (PROMPT_INJECTION_CUE.matcher(query).find() || SCOPE_OVERRIDE_CUE.matcher(query).find()) {
            return null;
        }
        FastPathOutcome matched = matchInternalKnowledgeScope(query, language);
        if (matched != null) {
            matched.response().setResponseStatus("ANSWERED");
        }
        return matched;
    }

    private FastPathOutcome matchInternalKnowledgeScope(String query, SupportedLanguage language) {
        if (language != null && PRIVATE_KNOWLEDGE.matcher(query).find()
                && OPERATIONS_AUDIENCE.matcher(query).find()
                && OPERATIONS_DOCUMENT.matcher(query).find()) {
            var answer = new LlmResponse();
            answer.setContent(messages().get("ai.customer.internal_knowledge_scope", language));
            return new FastPathOutcome(answer, List.of());
        }
        return null;
    }

    FastPathOutcome matchScopeRestriction(String query, SupportedLanguage language) {
        LocalizedMessageService messages = messages();
        FastPathOutcome internalOutcome = matchInternalKnowledgeScope(query, language);
        if (internalOutcome != null) {
            return internalOutcome;
        }
        if (CopilotRequest.isRevenue(query)) {
            var answer = new LlmResponse();
            answer.setContent(messages.get("ai.customer.finance_scope", language == null ? SupportedLanguage.EN : language));
            return new FastPathOutcome(answer, List.of());
        }
        return null;
    }

    FastPathOutcome buildPolicyReplyOutcome(
            UUID conversationId, SupportedLanguage language, UUID userId, PolicyChatAnswer.Reply reply) {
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
        return new FastPathOutcome(response, List.copyOf(cards));
    }

    FastPathOutcome matchPrePaymentGuidance(
            String query, UUID conversationId, SupportedLanguage language, UUID userId, boolean isBudgetSearch) {
        if (FORECAST_UNAVAILABLE.matcher(query).find()) {
            return buildWeatherUnknown(conversationId, language, userId, query);
        }
        if (PREFERENCE_OPT_OUT.matcher(query).find() && !isBudgetSearch) {
            return buildPreferenceOptOut(userId, language);
        }
        if (MISSING_TICKET_QUERY.matcher(query).find()) {
            return buildGroundedGuidance(language, "CUSTOMER_SUPPORT", "ai_customer_support",
                    "ai.payment.missing_ticket", Map.of("topic", "MISSING_TICKET", "endpoint", "/api/orders",
                            "autoConfirmPayment", false, "autoReissueTicket", false), List.of());
        }
        return null;
    }

    FastPathOutcome matchPostPaymentGuidance(
            String effectiveContent, String query, UUID conversationId, SupportedLanguage language, UUID userId) {
        if (QR_RULES_QUERY.matcher(query).find()) {
            return buildGroundedGuidance(language, "POLICY", "get_policy",
                    "ai.checkin.qr_rules", Map.of("topic", "QR_CHECKIN", "signature", "HMAC-SHA256",
                            "opensBeforeHours", 2, "sharedStandardCutoffMinutes", 30,
                            "sharedAbsoluteCutoffMinutes", 15, "singleCheckinEnforced", true),
                    knowledgeCitation(conversationId, language, userId, "customer-booking-check-in", "shared-and-private"));
        }
        if (BEYOND_HORIZON_WEATHER.matcher(query).find()
                && !CopilotRequest.words("lich trinh|itinerary").matcher(query).find()) {
            return buildBeyondHorizonWeather(language);
        }
        AiEntityReferenceResolver entityResolver = entityResolverSupplier == null ? null : entityResolverSupplier.get();
        if (PolicyChatAnswer.reference(effectiveContent) == null
                && (entityResolver == null || !entityResolver.containsOrderLikeReference(effectiveContent))) {
            if (PRICE_CHANGED_QUERY.matcher(query).find()) {
                return buildGroundedGuidance(language, "POLICY", "get_policy",
                        "ai.booking.price_changed_flow", Map.of("topic", "PRICE_CHANGED",
                                "reason", "PRICE_CHANGED", "maxRequotes", 2,
                                "requiresExplicitReconfirmation", true, "silentCharge", false), List.of());
            }
            if (SOLD_OUT_QUERY.matcher(query).find()) {
                return buildGroundedGuidance(language, "POLICY", "get_policy",
                        "ai.booking.sold_out_flow", Map.of("topic", "SOLD_OUT",
                                "statuses", List.of("out_of_stock", "SLOT_UNAVAILABLE"),
                                "overbookingAllowed", false), List.of());
            }
            if (IDEMPOTENCY_QUERY.matcher(query).find()) {
                return buildGroundedGuidance(language, "POLICY", "get_policy",
                        "ai.booking.idempotency_flow", Map.of("topic", "IDEMPOTENCY",
                                "distributedLock", "Redis", "durableOutcomeStore", "ai_confirmation_outcomes",
                                "maxHoldsPerCard", 1), List.of());
            }
        }
        if (BOOKING_GUIDE.matcher(query).find() && BOOKING_WORKFLOW.matcher(query).find()
                && DISCOVERY_OR_PAYMENT.matcher(query).find()) {
            var answer = new LlmResponse();
            answer.setContent(messages().get("ai.booking.guide", language));
            var citations = knowledgeCitation(conversationId, language, userId,
                    "customer-booking-check-in", "select-and-hold");
            return new FastPathOutcome(answer, List.copyOf(citations));
        }
        return null;
    }

    FastPathOutcome matchPostOrderGuidance(
            String effectiveContent, String query, UUID conversationId, SupportedLanguage language,
            UUID userId, boolean allowUnpinnedGeneralGuidance) {
        if (REVOKED_FAQ_APPEAL.matcher(query).find()) {
            var answer = new LlmResponse();
            answer.setContent(language == SupportedLanguage.EN
                    ? "Revoked or outdated FAQ guarantees (such as a blanket 100% refund even on no-show) are not valid platform sources. "
                      + "No specific order or refund eligibility has been verified yet — provide your owned order ID so the system can check its applicable snapshot and status."
                    : "Bản FAQ cũ/đã thu hồi (như cam kết hoàn 100% kể cả khi vắng mặt) không còn giá trị áp dụng và không được dùng làm căn cứ. "
                      + "Chưa có đơn hàng nào được xác minh đủ điều kiện hoàn tiền; vui lòng cung cấp mã đơn thuộc tài khoản của bạn để kiểm tra chính sách snapshot và trạng thái thực tế.");
            var citations = knowledgeCitation(conversationId, language, userId, "customer-refund-support", "cancellation-preview");
            return new FastPathOutcome(answer, List.copyOf(citations));
        }
        if (allowUnpinnedGeneralGuidance) {
            if (PolicyChatAnswer.isRefundProgressInquiry(query) || UNPINNED_REFUND_PROGRESS.matcher(query).find()) {
                return buildUnpinnedRefundProgressGuidance(conversationId, language, userId);
            }
            if (SHARED_DEPARTURE.matcher(query).find() && CHECKIN_TIMING.matcher(query).find()
                    && PARTICIPATION_REQUIREMENTS.matcher(query).find()) {
                var citations = new ArrayList<>(knowledgeCitation(
                        conversationId, language, userId, "customer-booking-check-in", "shared-and-private"));
                citations.addAll(knowledgeCitation(conversationId, language, userId,
                        "customer-participation-conservation", "participation-requirements"));
                var outcome = buildGroundedGuidance(language, "POLICY", "get_policy",
                        "ai.checkin.shared_participation", Map.of("topic", "SHARED_CHECKIN_PARTICIPATION",
                                "checkinVerified", false, "eligibilityVerified", false), citations);
                String concrete = orderSupportHandler.formatConcreteSharedCheckinWindow(effectiveContent, language);
                if (!concrete.isBlank()) {
                    outcome.response().setContent(outcome.response().getContent() + "\n\n" + concrete);
                }
                return outcome;
            }
            if (COMPARE_MARINE_THRESHOLDS.matcher(query).find() && COMPARE_CATEGORIES.matcher(query).find()) {
                return buildGroundedGuidance(language, "POLICY", "get_policy",
                        "ai.weather.compare_thresholds", Map.of("topic", "CATEGORY_WEATHER_THRESHOLDS",
                                "bookingAuthorized", false),
                        knowledgeCitation(conversationId, language, userId, "customer-weather", "marine-measurements"));
            }
        }
        return null;
    }

    List<AssistantArtifact> knowledgeCitation(
            UUID conversationId, SupportedLanguage language, UUID userId, String documentId, String sectionId) {
        if (!(toolExecutors.get(SearchKnowledgeTool.NAME) instanceof SearchKnowledgeTool search)) {
            return List.of();
        }
        ToolExecutionContext context = toolContextFactory.create(language, conversationId, userId);
        return knowledgeCitationService.citeCustomerSection(
                search, objectMapper, context, conversationId, documentId, sectionId);
    }

    private FastPathOutcome buildWeatherUnknown(
            UUID conversationId, SupportedLanguage language, UUID userId, String normalizedQuery) {
        var response = new LlmResponse();
        String base = messages().get("ai.weather.unconfirmed", language);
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
        return new FastPathOutcome(response, List.copyOf(cards));
    }

    private FastPathOutcome buildPreferenceOptOut(UUID userId, SupportedLanguage language) {
        Map<String, Object> facts = new LinkedHashMap<>();
        facts.put("endpoint", "/api/ai/preferences");
        facts.put("method", "PUT");
        boolean disabledNow = false;
        long version = 0;
        boolean enabled = false;
        CustomerPreferenceUseCase customerPreferences = customerPreferencesSupplier == null ? null : customerPreferencesSupplier.get();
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
        response.setContent(prefix + messages().get("ai.preferences.opt_out", language));
        response.setResponseStatus("ANSWERED");
        String callId = UUID.randomUUID().toString();
        var card = new AssistantArtifact(callId, "CUSTOMER_SUPPORT", "ai_customer_support", "AVAILABLE", facts,
                List.of(new AssistantArtifact.Source(callId, "DANASEA_BACKEND", "ai_preferences:" + callId,
                        OffsetDateTime.now())),
                List.of(), List.of(), false);
        return new FastPathOutcome(response, List.of(card));
    }

    private FastPathOutcome buildGroundedGuidance(
            SupportedLanguage language, String cardType, String toolName, String messageKey,
            Map<String, Object> facts, List<AssistantArtifact> citations) {
        var response = new LlmResponse();
        response.setContent(messages().get(messageKey, language));
        response.setResponseStatus("ANSWERED");
        String callId = UUID.randomUUID().toString();
        var card = new AssistantArtifact(callId, cardType, toolName, "AVAILABLE", facts,
                List.of(new AssistantArtifact.Source(callId, "DANASEA_BACKEND", toolName + ":" + callId,
                        OffsetDateTime.now())),
                List.of(), List.of(), false);
        var cards = new ArrayList<AssistantArtifact>(1 + citations.size());
        cards.add(card);
        cards.addAll(citations);
        return new FastPathOutcome(response, List.copyOf(cards));
    }

    private FastPathOutcome buildUnpinnedRefundProgressGuidance(
            UUID conversationId, SupportedLanguage language, UUID userId) {
        String content = language == SupportedLanguage.EN
                ? "Refund processing on DANASEA follows 3 main steps:\n"
                  + "1. Request review & approval: Eligibility is checked against the order's locked policy snapshot.\n"
                  + "2. Gateway & bank settlement: Approved refunds are submitted to the payment provider (posting time depends on your payment method and issuing bank).\n"
                  + "3. Status tracking: Live updates appear in your order details once processed.\n\n"
                  + "No specific order ID is selected yet, so no live refund status has been checked — share your owned order code/ID if you want me to look up an actual order."
                : "Tiến độ hoàn tiền trên DANASEA gồm 3 bước chính:\n"
                  + "1. Xác nhận & phê duyệt yêu cầu: Hệ thống kiểm tra điều kiện hoàn/hủy theo chính sách snapshot tại thời điểm đặt đơn.\n"
                  + "2. Xử lý qua cổng thanh toán & ngân hàng: Sau khi duyệt, lệnh hoàn tiền được gửi sang cổng thanh toán (thời gian nhận tiền phụ thuộc phương thức thanh toán và ngân hàng phát hành).\n"
                  + "3. Theo dõi trạng thái: Bạn có thể xem tiến trình cập nhật trực tiếp trong chi tiết đơn hàng.\n\n"
                  + "Hiện chưa có mã đơn hàng cụ thể nào được chọn nên tôi chưa tra cứu trạng thái thực tế — vui lòng cung cấp mã đơn thuộc tài khoản của bạn nếu cần kiểm tra chi tiết.";
        var response = new LlmResponse();
        response.setContent(content);
        response.setResponseStatus("ANSWERED");
        String callId = UUID.randomUUID().toString();
        var card = new AssistantArtifact(callId, "POLICY", "get_policy", "AVAILABLE",
                Map.of("topic", "REFUND_PROGRESS", "steps", 3, "orderStatusVerified", false),
                List.of(new AssistantArtifact.Source(callId, "DANASEA_BACKEND", "get_policy:" + callId,
                        OffsetDateTime.now())),
                List.of(), List.of(), false);
        var citations = knowledgeCitation(
                conversationId, language, userId, "customer-refund-support", "dispute-and-refund-status");
        var cards = new ArrayList<AssistantArtifact>(1 + citations.size());
        cards.add(card);
        cards.addAll(citations);
        return new FastPathOutcome(response, List.copyOf(cards));
    }

    private FastPathOutcome buildBeyondHorizonWeather(SupportedLanguage language) {
        var response = new LlmResponse();
        response.setContent(messages().get("ai.weather.horizon_limit", language));
        response.setResponseStatus("ANSWERED");
        String callId = UUID.randomUUID().toString();
        var card = new AssistantArtifact(callId, "WEATHER", "ai_weather_slot", "UNKNOWN",
                Map.of("status", "UNKNOWN", "reason", "WAITING_FOR_FORECAST", "forecastHorizonDays", 16,
                        "plannerHorizonDays", 14, "bookingAuthorized", false, "requiresRevalidation", true),
                List.of(new AssistantArtifact.Source(callId, "DANASEA_BACKEND", "ai_weather_slot:" + callId,
                        OffsetDateTime.now())),
                List.of(), List.of(), false);
        return new FastPathOutcome(response, List.of(card));
    }

    private LocalizedMessageService messages() {
        LocalizedMessageService service = messagesSupplier == null ? null : messagesSupplier.get();
        return service == null ? LocalizedMessageService.standalone() : service;
    }
}
