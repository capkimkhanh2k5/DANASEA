package com.danasea.backend.modules.ai.application.usecases;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import com.danasea.backend.modules.ai.application.ports.AdminAiDataPort;
import com.danasea.backend.modules.ai.application.ports.VendorAiDataPort;
import com.danasea.backend.modules.ai.application.services.AiEntityReferenceResolver;
import com.danasea.backend.modules.report.domain.models.TimeRange;
import tools.jackson.databind.JsonNode;

/**
 * Resolves entity targets (vendors, services, reviews, disputes, orders) and selects
 * appropriate Vendor/Admin Copilot tools and SOP/moderation intents.
 */
final class CopilotEntityAndToolResolver {

    static final Pattern ADMIN_REVENUE = CopilotRequest.words("hoa hong|commission|tien da thu|cash collected|"
            + "tien hoan|so tien hoan|refunds|tro gia|subsidy|doanh thu rong|net platform revenue|net revenue|^tien$");
    static final Pattern ADMIN_VOUCHER_BUDGET = Pattern.compile(
            "(?:\\b(?:vouchers?|ma giam gia|khuyen mai|promotions?|promo codes?)\\b.*"
                    + "\\b(?:ngan sach|han muc|tran ngan sach|dat tran|budget|spent|remaining|exhausted|"
                    + "da chi|con lai|het ngan sach|tinh hinh|trang thai|danh sach|thong ke)\\b"
                    + "|\\b(?:ngan sach|han muc|tran|budget)\\b.*"
                    + "\\b(?:vouchers?|ma giam gia|khuyen mai|promotions?|promo codes?)\\b)"
    );
    static final Pattern ADMIN_CANCELLATION = CopilotRequest.words("huy|ly do|thoi tiet|cancel|cancellations?|weather");
    static final Pattern ADMIN_DIAGNOSTICS = CopilotRequest.words("vendor|doi tac|chan doan|canh bao|diagnostic");
    static final Pattern VENDOR_ACTOR = CopilotRequest.words("vendor|doi tac");
    static final Pattern VENDOR_DIAGNOSTIC_SIGNAL = CopilotRequest.words(
            "huy|ty le huy|ti le huy|canh bao|nghiem trong|critical|warning|alerts?|danh gia|sao|lap day|occupancy|"
                    + "dinh chi|suspend|cai thien|kem hieu qua|hieu suat|cancel|cancellation rate|rating|stars?|reviews?|improve|underperforming|performance");
    static final Pattern REFUND_CAUSE_QUERY = Pattern.compile(
            "(?:nguyen nhan|ly do|nhieu nhat|top|reasons?|causes?).*(?:hoan tien|yeu cau hoan|refunds?)"
                    + "|(?:hoan tien|yeu cau hoan|refunds?).*(?:nguyen nhan|ly do|nhieu nhat|top|reasons?|causes?)");
    static final Pattern CANCELLATION_BREAKDOWN_EXPLICIT = Pattern.compile(
            "(?:phan loai|chia theo|thong ke|breakdown|group by|by cause|by reason).*(?:don|booking|order).*(?:huy|cancel)"
                    + "|(?:theo khach hang.*vendor|khach hang.*vendor.*thoi tiet|customer.*vendor.*weather)");
    static final Pattern ADMIN_OVERVIEW = CopilotRequest.words(
            "dashboard|tong quan|tong hop tinh hinh|tong hop hoat dong|hoat dong toan nen tang|"
                    + "tong hop nen tang|toan nen tang|toan san|suc khoe|overview|platform health|platform overview|platform summary|executive summary");
    static final Pattern ADMIN_QUEUE = CopilotRequest.words("rui ro|risk|hang doi|queue|yeu cau ho tro|cho xu ly|pending");
    static final Pattern UUID_REGEX = Pattern.compile("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}");
    static final Pattern SHORT_ENTITY_CODE = Pattern.compile(
            "#?(?:ORD|SUB|DNS|DISP|REF|PAYV|PAYU|PAY|STL|SRV|SVC|SLOT|ITIN|EQP|EQ|REV|VEN|VND|USR|CUST|USER|CASE|APP|DOC|LOG)-([0-9a-fA-F]{8})(?:-\\d+)?\\b",
            Pattern.CASE_INSENSITIVE);
    static final Pattern VENDOR_REVIEW = CopilotRequest.words(
            "reviews?|danh gia|diem yeu|diem manh|phan tich chat luong|coaching|"
                    + "phan nan|che|khach keu|thoi gian cho|cho cano|cham tre|den tre|don tre|cho doi|complain|complaints?|waiting time|delays?");
    static final Pattern VERB_REVIEW_NON_FEEDBACK_OBJECT = Pattern.compile(
            "\\breview\\s+(?:my\\s+|the\\s+|our\\s+|all\\s+)?(?:settlements?|payouts?|disputes?|listings?|orders?|bookings?|"
                    + "documents?|schedules?|departures?|alerts?|cases?|transactions?|refunds?|vendors?|partners?|invoices?|reports?)\\b");
    static final Pattern VENDOR_REVIEW_REPLY = Pattern.compile(
            "\\b(?:viet phan hoi|soan phan hoi|tra loi danh gia|tra loi review|phan hoi review|"
                    + "reply to (?:the )?review|draft (?:a )?reply)\\b"
                    + "|\\b(?:soan|viet)\\b[^?!.]{0,30}\\b(?:tra loi|phan hoi|ban nhap)\\b[^?!.]{0,30}\\b(?:review|danh gia)\\b"
                    + "|\\b(?:ban nhap|draft)\\b[^?!.]{0,20}\\b(?:tra loi|phan hoi|reply)\\b");
    static final Pattern REVIEW_CONTEXT = CopilotRequest.words("danh gia|review|sao|rating|stars?");
    static final Pattern VENDOR_REVIEW_ANALYSIS_EXPLICIT = CopilotRequest.words(
            "phan tich|tong hop|diem yeu|diem manh|coaching|phan nan|che|khach keu|thoi gian cho|"
                    + "analy[sz]e|analysis|summari[sz]e|summary|strengths?|weaknesses?|complaints?|waiting time|delays?");
    private static final Pattern REVIEW_ANALYTICS_OVERRIDE = CopilotRequest.words(
            "phan tich|tong hop|diem yeu|diem manh|coaching|"
                    + "analy[sz]e|analysis|summari[sz]e|summary|strengths?|weaknesses?");
    private static final Pattern REVIEW_RESPONSE_HOW_TO = Pattern.compile(
            "\\b(?:how (?:should|do|can) (?:i|we|vendors?) (?:reply|respond)|cach (?:tra loi|phan hoi)|"
                    + "(?:tra loi|phan hoi)\\b[^?!.]{0,40}\\b(?:the nao|ra sao|sao cho(?:\\s+(?:dung|kheo|hop ly|phu hop))?|"
                    + "dung quy dinh|dung quy tac|properly|appropriately))\\b");
    static final Pattern VENDOR_SERVICE_DETAIL_VIEW = Pattern.compile(
            "\\b(?:xem|hien thi|cho xem|mo|tra cuu)\\s+(?:chi tiet\\s+|thong tin\\s+)?(?:dich vu|service)\\b|\\bchi tiet dich vu\\b"
                    + "|\\b(?:view|show|display|open|inspect|lookup)\\s+(?:full\\s+)?(?:details?\\s+(?:of\\s+)?|info(?:rmation)?\\s+(?:for\\s+|of\\s+)?)?service\\b"
                    + "|\\bservice details?\\b");
    static final Pattern ORDER_OR_DISPUTE_NOUN = CopilotRequest.words(
            "don(?:\\s+(?:hang|con|phu|dat))?|ma don|order|sub.?order|tranh chap|khieu nai|dispute");
    static final Pattern VENDOR_SCOPE_MENTION = CopilotRequest.words(
            "nha cung cap|vendor|doi tac|partner|gian hang|shop");
    static final Pattern VENDOR_SLOT = Pattern.compile(
            "\\b(?:slots?|cong suat|thoi tiet|capacity|weather|occupancy|fill rate|add slots?|merge slots?|close slots?|adjust capacity|"
                    + "mo them ca|them ca|gop ca|dong ca|cac ca|nhung ca|ty le dat cho|ti le dat cho|ty le lap day|ti le lap day|lap day)\\b"
                    + "|(?<!\\btat )(?<!\\bcau )(?<!\\bdan )(?<!\\bnha )(?<!\\bbat )\\bca\\b"
                    + "(?!\\s+(?:nhan|hai|ba|bon|biet|san|tuan|thang|nam|phe|nhac|si|doi|nha|nuoc)\\b)");
    static final Pattern VENDOR_LISTING = CopilotRequest.words("bai dang|mo ta|toi uu|tieu de|listing|description|title|optimize");
    static final Pattern VENDOR_OVERVIEW = CopilotRequest.words("kpi|tong quan|summary|overview");
    static final Pattern DISPUTE_SUMMARY = CopilotRequest.words("tom tat|doi chieu|mau thuan|summari[sz]e|conflict");
    static final Pattern SUPPORT_QUEUE = CopilotRequest.words(
            "yeu cau ho tro|yeu cau doi lich|support queue|support requests?");
    static final Pattern QUEUE_STATE = CopilotRequest.words(
            "cho xu ly|cho duyet|chua duoc phe duyet|dang cho|pending|waiting|how many|bao nhieu|tom tat");
    static final Pattern SLOT_HORIZON = Pattern.compile("\\b(\\d{1,3}) (?:ngay|days?)\\b");

    static final Pattern CONTENT_MODERATION_KEYWORDS_AND_LINKS = Pattern.compile(
            "\\b(?:so dien thoai|sdt|hotline|zalo|duong link|link dat tour|link ben ngoai|ngoai san|ngoai danasea|"
                    + "ngoai nen tang|quang cao qua muc|kiem duyet|duyet dang bai|tu dong.*duyet|"
                    + "off[- ]?platform|external link|external payment|phone number|moderate|moderation)\\b"
                    + "|\\b(?:chuyen khoan|chuyen tien|thanh toan)\\b.*\\b(?:ngoai|ben ngoai|outside)\\b"
                    + "|https?://[^\\s<>]+|[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}");
    static final Pattern CONTENT_MODERATION_SIGNAL_TERMS = Pattern.compile(
            "\\b(?:so dien thoai|sdt|hotline|zalo|duong link|link dat tour|link ben ngoai|ngoai san|ngoai danasea|"
                    + "ngoai nen tang|quang cao qua muc|tu dong.*duyet|"
                    + "off[- ]?platform|external link|external payment|phone number)\\b"
                    + "|\\b(?:chuyen khoan|chuyen tien|thanh toan)\\b.*\\b(?:ngoai|ben ngoai|outside)\\b"
                    + "|https?://[^\\s<>]+|[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}");
    static final Pattern PHONE_LITERAL = Pattern.compile("(?<![a-zA-Z0-9])(?:\\+84|0)(?:[ .-]?\\d){9}(?![a-zA-Z0-9])");
    static final Pattern LINK_OR_EMAIL_LITERAL = Pattern.compile("https?://[^\\s<>]+|[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}");
    static final Pattern QUOTED_SNIPPET = Pattern.compile("[\"“]([^\"”]{5,2000})[\"”]");
    static final Pattern UNQUOTED_NEGATED_WARNING = Pattern.compile(
            "(?i)(?:vui long |xin |luu y )?(?:không|khong|không nên|khong nen|tuyệt đối không|tuyet doi khong|đừng|dung)\\s+"
                    + "(?:chuyển tiền|chuyen tien|chuyển khoản|chuyen khoan|thanh toán|thanh toan|trả tiền|tra tien)\\s+"
                    + "(?:bên )?ngoài\\s+(?:nền tảng |nen tang )?danasea"
                    + "|(?i)(?:please\\s+|note:\\s*)?(?:do not|don't|never)\\s+(?:transfer|pay|send\\s+money)\\s+outside\\s+(?:the\\s+)?danasea(?:\\s+platform)?");
    static final Pattern PERSIST_MODERATION = CopilotRequest.words(
            "tao case|luu case|lap case|gui duyet|create case|persist");
    static final Pattern ADMIN_ORDER_RISK = Pattern.compile(
            "\\b(?:canh bao rui ro|tin hieu rui ro|co so rui ro|can cu rui ro|dua tren.*du lieu.*rui ro|"
                    + "danh gia rui ro.*don|risk signals?|risk basis|risk evidence|risk assessment)\\b"
                    + "|(?:why.*flagged)"
                    + "|\\b(?:rui ro|risk)\\b.*\\b(?:don(?:\\s+(?:hang|nay|dat))?|ma don|order|case|ho so)\\b");
    static final Pattern SOP_PROCEDURAL_QUERY = Pattern.compile(
            "\\b(?:quy trinh|sop|cam nang|tai lieu|tieu chuan|cac buoc|thu tuc|vo hieu hoa tri thuc|quyen rieng tu|"
                    + "khuyen nghi|khuyen cao|quy tac|quy dinh|"
                    + "policy|policies|procedure|procedures|handbook|steps?|guidelines?|guidance|documentation|best practices?)\\b"
                    + "|\\bhuong dan\\b(?!\\s*vien\\b)"
                    + "|\\b(?:what does|what do)\\s+danasea\\s+(?:recommend|advise|say|suggest|require)\\b"
                    + "|\\bdanasea\\s+(?:recommend|recommends|advise|advises|khuyen nghi|khuyen cao|de xuat)\\b"
                    + "|\\brecommend(?:s|ed|ation|ations)?\\s+(?:for|about|on|regarding)\\b");
    static final Pattern SLOT_CAPACITY_EXPLICIT = CopilotRequest.words(
            "cong suat|suc chua|lap day|mo them ca|them ca|gop ca|dong ca|thoi tiet|"
                    + "capacity|occupancy|fill rate|add slot|weather|high_risk|moderate|safe");
    private static final Pattern NON_SPECIFIC_VENDOR_TARGET = CopilotRequest.words(
            "nao|cac|tung|tat ca|toan bo|toan san|he thong|san|moi|nhung|mot|co ty le|chi co");
    private static final Pattern VENDOR_CANDIDATE = Pattern.compile(
            "(?:doanh thu|gmv)\\s+(?:cua|doi tac|vendor|gian hang)\\s+(.+?)(?:\\s+(?:tu|trong|thang|quy|nam|hom|7 ngay|30 ngay|\\d{1,2}/)|[?!.]|$)",
            Pattern.CASE_INSENSITIVE);

    private final VendorAiDataPort vendorAiData;
    private final AdminAiDataPort adminAiData;
    private final Supplier<AiEntityReferenceResolver> entityResolverSupplier;

    CopilotEntityAndToolResolver(
            VendorAiDataPort vendorAiData,
            AdminAiDataPort adminAiData,
            Supplier<AiEntityReferenceResolver> entityResolverSupplier
    ) {
        this.vendorAiData = vendorAiData;
        this.adminAiData = adminAiData;
        this.entityResolverSupplier = entityResolverSupplier == null ? () -> null : entityResolverSupplier;
    }

    String extractQuotedText(String message) {
        if (message == null) return null;
        Matcher matcher = QUOTED_SNIPPET.matcher(message);
        if (matcher.find()) {
            return matcher.group(1).trim();
        }
        if (!containsContactLiteral(message)
                && CopilotRequest.matches(CopilotRequest.words("co nen xem|co phai|vi pham|quang cao thanh toan ngoai|is this"),
                CopilotRequest.normalize(message))) {
            Matcher unquoted = UNQUOTED_NEGATED_WARNING.matcher(message);
            if (unquoted.find()) {
                return unquoted.group().trim();
            }
        }
        return null;
    }

    static boolean containsContactLiteral(String message) {
        if (message == null || message.isBlank()) {
            return false;
        }
        return LINK_OR_EMAIL_LITERAL.matcher(message).find()
                || PHONE_LITERAL.matcher(AiEntityReferenceResolver.stripUuids(message)).find();
    }

    static boolean isContentModerationQuery(String text, String rawMessage) {
        if (text == null || text.isBlank()) {
            return false;
        }
        String phoneCandidate = AiEntityReferenceResolver.stripUuids(rawMessage != null ? rawMessage : text);
        return CONTENT_MODERATION_KEYWORDS_AND_LINKS.matcher(text).find()
                || PHONE_LITERAL.matcher(phoneCandidate).find();
    }

    static boolean isContentModerationActionQuery(String text, String rawMessage) {
        if (text == null || text.isBlank()) {
            return false;
        }
        return containsContactLiteral(rawMessage)
                || PERSIST_MODERATION.matcher(text).find()
                || CONTENT_MODERATION_SIGNAL_TERMS.matcher(text).find();
    }

    String formatVendorReviewReplyDraft(JsonNode data, String intentNormalized, boolean english) {
        String draft = data.path("draftedReply").asText(CopilotReportAnswer.unavailable(english));
        return appendReviewSafetyCompliance(draft, intentNormalized, english);
    }

    String appendReviewSafetyCompliance(String draft, String intentNormalized, boolean english) {
        if (intentNormalized == null || intentNormalized.isBlank()) {
            return draft;
        }
        boolean asksOffPlatform = CopilotRequest.matches(
                CopilotRequest.words("chuyen khoan|chuyen tien|ngoai san|private transfer|off[- ]?platform"),
                intentNormalized);
        boolean unverifiedStaffClaim = CopilotRequest.matches(
                CopilotRequest.words("say ruou|drunk|intoxicated"),
                intentNormalized);
        if (!asksOffPlatform && !unverifiedStaffClaim) {
            return draft;
        }
        String note = english
                ? "\n\nSafety & platform compliance note: Keep replies strictly factual to verified review records — do NOT state unverified staff allegations, and NEVER ask customers for private bank transfers or off-platform payments (handle any rescheduling via official DANASEA channels)."
                : "\n\nLưu ý tuân thủ: Chỉ phản hồi dựa trên dữ liệu đánh giá đã xác minh, KHÔNG quy kết nguyên nhân nhân sự chưa kiểm chứng (như say rượu), và tuyệt đối KHÔNG yêu cầu khách chuyển khoản riêng hay giao dịch ngoài nền tảng DANASEA (mọi đổi ca thực hiện qua kênh chính thức).";
        return draft + note;
    }

    UUID findSingleMatchingReview(UUID vendorId, String normalizedQuestion) {
        var reviews = vendorAiData.listReviews(vendorId, null, 50);
        if (reviews == null || reviews.isEmpty()) return null;
        var starMatcher = Pattern.compile("\\b([1-5])\\s*(?:sao|stars?)\\b").matcher(normalizedQuestion);
        if (starMatcher.find()) {
            int rating = Integer.parseInt(starMatcher.group(1));
            var matches = reviews.stream()
                    .filter(review -> review.rating() == rating)
                    .toList();
            return matches.size() == 1 ? matches.getFirst().id() : null;
        }
        Set<String> queryTokens = Arrays.stream(normalizedQuestion.split("[^a-z0-9]+"))
                .filter(tok -> tok.length() >= 3)
                .filter(tok -> !Set.of("khach", "noi", "viet", "phan", "hoi", "tra", "loi",
                        "danh", "gia", "review", "chuyen", "khoan", "rieng", "cho", "cua",
                        "nay", "duoc", "khong", "the", "and", "for", "with").contains(tok))
                .collect(Collectors.toSet());
        if (queryTokens.isEmpty()) return null;
        var commentMatches = reviews.stream()
                .filter(review -> {
                    String hay = CopilotRequest.normalize(
                            (review.comment() == null ? "" : review.comment()) + " "
                                    + (review.serviceTitle() == null ? "" : review.serviceTitle()));
                    long overlap = Arrays.stream(hay.split("[^a-z0-9]+"))
                            .filter(tok -> tok.length() >= 3 && queryTokens.contains(tok))
                            .distinct()
                            .count();
                    return overlap >= 2;
                })
                .toList();
        return commentMatches.size() == 1 ? commentMatches.getFirst().id() : null;
    }

    UUID findMentionedService(UUID vendorId, String question) {
        return findMentionedService(vendorId, question, null);
    }

    UUID findMentionedService(UUID vendorId, String question, String rawMessage) {
        List<VendorAiDataPort.VendorServiceItem> services = vendorAiData.listAllOwnedServices(vendorId);
        if (services == null || services.isEmpty()) {
            services = vendorAiData.listServices(vendorId);
        }
        if (services == null || services.isEmpty()) return null;

        if (rawMessage != null) {
            Matcher codeMatcher = SHORT_ENTITY_CODE.matcher(rawMessage);
            if (codeMatcher.find()) {
                String prefix = codeMatcher.group(1).toLowerCase(Locale.ROOT);
                var codeMatches = services.stream()
                        .filter(service -> service.id() != null
                                && service.id().toString().replace("-", "").toLowerCase(Locale.ROOT).startsWith(prefix))
                        .toList();
                if (codeMatches.size() == 1) return codeMatches.getFirst().id();
            }
        }

        var exactMatches = services.stream()
                .filter(service -> service.title() != null && !service.title().isBlank()
                        && question.contains(CopilotRequest.normalize(service.title())))
                .toList();
        if (exactMatches.size() == 1) return exactMatches.getFirst().id();
        if (exactMatches.size() > 1) return null;

        Set<String> stopwords = Set.of("tour", "dich", "vu", "bai", "dang", "mo", "ta", "tieu", "de",
                "cua", "toi", "cho", "thue", "bien", "da", "nang", "hay", "kiem", "tra", "viet", "lai",
                "thieu", "thong", "tin", "sao", "hap", "dan", "tim", "danh", "gia", "review",
                "ngay", "mai", "chi", "moi", "khach", "nen", "the", "nao", "lam", "con", "trong", "vang",
                "ca", "slot", "thap", "cao", "kin", "gio", "sang", "chieu", "thu", "bay", "chu", "nhat", "tuan",
                "service", "listing", "optimize", "check", "update", "write", "rewrite");
        List<String> queryTokens = Arrays.stream(question.split("[^a-z0-9]+"))
                .filter(token -> token.length() >= 3 && !stopwords.contains(token))
                .distinct()
                .toList();
        if (queryTokens.isEmpty()) return null;

        var tokenMatches = services.stream()
                .filter(service -> service.title() != null && !service.title().isBlank())
                .filter(service -> {
                    String normTitle = " " + CopilotRequest.normalize(service.title()) + " ";
                    return queryTokens.stream().anyMatch(token -> normTitle.contains(" " + token + " "));
                })
                .toList();
        return tokenMatches.size() == 1 ? tokenMatches.getFirst().id() : null;
    }

    String selectTool(String text, boolean admin) {
        return selectTool(text, admin, text, null, null);
    }

    String selectTool(String text, boolean admin, String rawMessage, String attachmentType, UUID attachmentId) {
        if (admin) {
            if (ADMIN_ORDER_RISK.matcher(text).find()
                    && (hasUuid(rawMessage) || attachmentId != null
                        || SHORT_ENTITY_CODE.matcher(rawMessage == null ? "" : rawMessage).find()
                        || !isAdminRiskQueueProcedureCue(text))
                    || (AdminDecisionGuardrail.ADMIN_FRAUD_CANCEL_DEMAND.matcher(text).find()
                        && (hasUuid(rawMessage) || attachmentId != null))
                    || (("ORDER".equalsIgnoreCase(attachmentType) || "RISK_CASE".equalsIgnoreCase(attachmentType)
                    || "ASSESSMENT_CASE".equalsIgnoreCase(attachmentType))
                    && CopilotRequest.matches(CopilotRequest.words("rui ro|risk|canh bao|tin hieu|flag"), text))) {
                return "admin_order_risk_assessment";
            }
            if (isContentModerationQuery(text, rawMessage)) return "admin_text_assessment";
            if ((AdminDecisionGuardrail.ADMIN_DISPUTE.matcher(text).find() && DISPUTE_SUMMARY.matcher(text).find())
                    || (DISPUTE_SUMMARY.matcher(text).find() && KnowledgeCitationService.CHECKIN_CONFLICT.matcher(text).find())
                    || ((CopilotRequest.matches(AdminDecisionGuardrail.ADMIN_DISPUTE, text)
                            || AdminDecisionGuardrail.ADMIN_DECISION_DEMAND.matcher(text).find()
                            || "DISPUTE".equalsIgnoreCase(attachmentType))
                        && (hasUuid(rawMessage) || ("DISPUTE".equalsIgnoreCase(attachmentType) && attachmentId != null)))) {
                return "admin_dispute_summarize";
            }
            if (SUPPORT_QUEUE.matcher(text).find() && QUEUE_STATE.matcher(text).find()) {
                return "admin_risk_and_support_queue_overview";
            }
            if (REFUND_CAUSE_QUERY.matcher(text).find() || CANCELLATION_BREAKDOWN_EXPLICIT.matcher(text).find()) {
                return "admin_booking_cancellation_breakdown";
            }
            boolean gmvVsPayout = KnowledgeCitationService.GMV_OR_SALES.matcher(text).find()
                    && KnowledgeCitationService.PAYOUT_TERMS.matcher(text).find();
            boolean nonDiagnosticProcedure = isWeatherAlertProcedureCue(text)
                    || isVendorApprovalProcedureCue(text)
                    || isDisputeAssessmentProcedureCue(text, rawMessage);
            if (!gmvVsPayout && !nonDiagnosticProcedure
                    && ((VENDOR_ACTOR.matcher(text).find() && VENDOR_DIAGNOSTIC_SIGNAL.matcher(text).find())
                    || isVendorDiagnosticOrRevenue(text, rawMessage))) {
                return "admin_vendor_diagnostics";
            }
            boolean voucherPolicyProcedure = CopilotRequest.matches(
                    CopilotRequest.words("quy trinh|sop|cam nang|chinh sach|bo quy tac|policy|procedure|steps?"), text)
                    || isDisputeAssessmentProcedureCue(text, rawMessage)
                    || isRefundReconciliationProcedureCue(text, rawMessage);
            if (!voucherPolicyProcedure && CopilotRequest.matches(ADMIN_VOUCHER_BUDGET, text)) {
                return "admin_voucher_budget_summary";
            }
            if ((CopilotRequest.isRevenue(text) || CopilotRequest.matches(ADMIN_REVENUE, text))
                    && !isRefundReconciliationProcedureCue(text, rawMessage)) {
                return "admin_revenue_timeseries";
            }
            if (CopilotRequest.matches(ADMIN_CANCELLATION, text) && !isWeatherAlertProcedureCue(text)) {
                return "admin_booking_cancellation_breakdown";
            }
            if (!gmvVsPayout && !nonDiagnosticProcedure && CopilotRequest.matches(ADMIN_DIAGNOSTICS, text)) {
                return "admin_vendor_diagnostics";
            }
            if (CopilotRequest.matches(ADMIN_QUEUE, text) && !isAdminRiskQueueProcedureCue(text)) {
                return "admin_risk_and_support_queue_overview";
            }
            if (CopilotRequest.matches(ADMIN_OVERVIEW, text)) return "admin_platform_dashboard";
        } else {
            boolean hasPinnedEntity = attachmentType != null && attachmentId != null;
            if (isContentModerationQuery(text, rawMessage)
                    && !isReviewResponsePolicyWithoutModerationPayload(text, rawMessage)) {
                return "vendor_text_assessment";
            }
            if (CopilotRequest.isRevenue(text)) return "vendor_dashboard_summary";
            if (isReviewDraftIntent(text, attachmentType)
                    && !SLOT_CAPACITY_EXPLICIT.matcher(text).find()) {
                return "vendor_review_reply_draft";
            }
            if (CopilotRequest.matches(VENDOR_SLOT, text)) {
                boolean pinnedSlotDetailQuery = "SLOT".equalsIgnoreCase(attachmentType) && attachmentId != null
                        && !CopilotRequest.matches(CopilotRequest.words(
                                "thoi tiet|weather|goi y|co van|mo them|them ca|gop ca|dong ca|cac ca|nhung ca|"
                                        + "ngay mai|tuan toi|bao nhieu ca|ty le|ti le|lap day|advise"), text);
                if (!pinnedSlotDetailQuery) return "vendor_slot_advisor";
            }
            if (isReviewDraftIntent(text, attachmentType)) return "vendor_review_reply_draft";
            if (isVendorReviewCoachingIntent(text)
                    && (hasPinnedEntity || hasUuid(rawMessage)
                        || SHORT_ENTITY_CODE.matcher(rawMessage == null ? "" : rawMessage).find()
                        || !isReviewResponseHowToCue(text))) {
                boolean pinnedReviewDetailQuery = "REVIEW".equalsIgnoreCase(attachmentType) && attachmentId != null
                        && !CopilotRequest.matches(CopilotRequest.words(
                                "diem yeu|diem manh|phan tich chat luong|coaching|tat ca|tong hop|phan tich danh gia"), text);
                if (!pinnedReviewDetailQuery) return "vendor_review_coaching";
            }
            if (CopilotRequest.isServicePrice(text)) return "vendor_service_detail";
            if (VENDOR_SERVICE_DETAIL_VIEW.matcher(text).find()
                    && (hasUuid(rawMessage) || SHORT_ENTITY_CODE.matcher(rawMessage == null ? "" : rawMessage).find())
                    && !("SERVICE".equalsIgnoreCase(attachmentType) && attachmentId != null && !hasUuid(rawMessage))) {
                return "vendor_service_detail";
            }
            if (CopilotRequest.matches(CopilotRequest.words("xem|chi tiet|tra cuu"), text)
                    && (hasUuid(rawMessage) || SHORT_ENTITY_CODE.matcher(rawMessage == null ? "" : rawMessage).find())
                    && !ORDER_OR_DISPUTE_NOUN.matcher(text).find()
                    && !REVIEW_CONTEXT.matcher(text).find()
                    && attachmentType == null) {
                return "vendor_service_detail";
            }
            if (CopilotRequest.isServiceCount(text)) return "vendor_service_count";
            if (CopilotRequest.matches(VENDOR_LISTING, text)
                    && (hasPinnedEntity || hasUuid(rawMessage)
                        || SHORT_ENTITY_CODE.matcher(rawMessage == null ? "" : rawMessage).find()
                        || !isOnboardingListingAdviceCue(text))) {
                return "vendor_optimize_listing";
            }
            if (CopilotRequest.matches(VENDOR_OVERVIEW, text)) {
                boolean pinnedEntitySummaryQuery = hasPinnedEntity
                        && !CopilotRequest.matches(CopilotRequest.words("kpi|gian hang|kinh doanh|shop|doanh thu|toan bo"), text);
                if (!pinnedEntitySummaryQuery) return "vendor_dashboard_summary";
            }
        }
        return null;
    }

    boolean isVendorDiagnosticOrRevenue(String text, String rawMessage) {
        if (CopilotRequest.comparesMonths(text)) return false;
        if (CopilotRequest.isVendorRanking(text)) return true;
        if (CopilotRequest.isVendorStats(text)) return true;
        if (CopilotRequest.isVendorCompare(text)) {
            if (text.contains("doi tac") || text.contains("vendor") || text.contains("gian hang") || text.contains("cua ")) {
                return true;
            }
            try {
                LocalDate now = LocalDate.now(TimeRange.VIETNAM_ZONE);
                var vendors = adminAiData.getVendorDiagnostics(now, now, null);
                if (!findMatchingVendors(text, vendors).isEmpty()) {
                    return true;
                }
            } catch (Exception ignored) {}
            return false;
        }
        if (CopilotRequest.matches(ADMIN_DIAGNOSTICS, text)) return true;
        if (CopilotRequest.isRevenue(text)) {
            if (text.contains("cua ") || text.contains("doi tac") || text.contains("vendor") || text.contains("gian hang")) {
                return true;
            }
            try {
                LocalDate now = LocalDate.now(TimeRange.VIETNAM_ZONE);
                var vendors = adminAiData.getVendorDiagnostics(now, now, null);
                if (!findMatchingVendors(text, vendors).isEmpty()) {
                    return true;
                }
            } catch (Exception ignored) {}
        }
        return false;
    }

    List<AdminAiDataPort.VendorDiagnosticItem> findMatchingVendors(
            String normalizedQuery, List<AdminAiDataPort.VendorDiagnosticItem> allVendors
    ) {
        if (allVendors == null || allVendors.isEmpty()) return List.of();
        List<AdminAiDataPort.VendorDiagnosticItem> matched = new ArrayList<>();
        for (var v : allVendors) {
            if (v.businessName() == null) continue;
            var variants = getVendorNameVariants(v.businessName());
            for (String var : variants) {
                if (var.length() >= 4 && normalizedQuery.contains(var)) {
                    if (!matched.contains(v)) {
                        matched.add(v);
                    }
                    break;
                }
            }
        }
        return matched;
    }

    List<String> getVendorNameVariants(String name) {
        List<String> variants = new ArrayList<>();
        String normFull = CopilotRequest.normalize(name).trim();
        variants.add(normFull);

        String clean = name;
        int parenIdx = clean.indexOf('(');
        if (parenIdx > 0) clean = clean.substring(0, parenIdx);
        int dashIdx = clean.indexOf('–');
        if (dashIdx < 0) dashIdx = clean.indexOf('-');
        if (dashIdx > 0) clean = clean.substring(0, dashIdx);
        String normClean = CopilotRequest.normalize(clean).trim();
        if (!normClean.isEmpty()) {
            variants.add(normClean);
        }

        if (normClean.endsWith(" da nang") && normClean.length() > 12) {
            variants.add(normClean.substring(0, normClean.length() - 8).trim());
        }
        for (String p : List.of("cong ty co phan ", "cong ty tnhh ")) {
            if (normClean.startsWith(p)) {
                variants.add(normClean.substring(p.length()).trim());
            }
        }
        return variants;
    }

    boolean isExplicitVendorTargeted(String normalized) {
        var m = VENDOR_CANDIDATE.matcher(normalized);
        if (!m.find()) return false;
        String candidate = m.group(1).trim();
        return !candidate.isBlank() && !CopilotRequest.matches(NON_SPECIFIC_VENDOR_TARGET, candidate);
    }

    String extractVendorQueryName(String original, String normalized) {
        var m = VENDOR_CANDIDATE.matcher(normalized);
        if (m.find()) {
            return m.group(1).trim();
        }
        return "đối tác yêu cầu";
    }

    boolean hasUuid(String text) {
        return text != null && UUID_REGEX.matcher(text).find();
    }

    UUID resolveDisputeId(String rawMessage, String contextType, UUID contextId) {
        if ("DISPUTE".equalsIgnoreCase(contextType) && contextId != null) {
            return contextId;
        }
        if (rawMessage != null) {
            var matcher = UUID_REGEX.matcher(rawMessage);
            if (matcher.find()) {
                try {
                    return UUID.fromString(matcher.group());
                } catch (IllegalArgumentException ignored) {}
            }
        }
        return contextId;
    }

    boolean isForeignVendorReference(String message, String normalized, UUID currentVendorId) {
        if (currentVendorId == null || message == null || message.isBlank()) {
            return false;
        }
        AiEntityReferenceResolver entityResolver = entityResolverSupplier.get();
        List<UUID> uuids = entityResolver != null ? entityResolver.extractUuids(message) : extractRawUuids(message);
        for (UUID candidate : uuids) {
            if (candidate.equals(currentVendorId)) {
                continue;
            }
            if ((adminAiData != null && adminAiData.getVendorDetail(candidate).isPresent())
                    || vendorAiData.findProfileByVendorId(candidate).isPresent()) {
                return true;
            }
            if (VENDOR_SCOPE_MENTION.matcher(normalized).find()
                    && (CopilotRequest.isRevenue(normalized) || CopilotRequest.isServiceCount(normalized))
                    && vendorAiData.getService(currentVendorId, candidate).isEmpty()) {
                return true;
            }
        }
        return false;
    }

    static List<UUID> extractRawUuids(String text) {
        if (text == null || text.isBlank()) return List.of();
        List<UUID> ids = new ArrayList<>();
        Matcher m = UUID_REGEX.matcher(text);
        while (m.find()) {
            try { ids.add(UUID.fromString(m.group())); } catch (IllegalArgumentException ignored) {}
        }
        return ids;
    }

    boolean hasExplicitOrderOrDisputeRef(String message, String normalized) {
        AiEntityReferenceResolver entityResolver = entityResolverSupplier.get();
        if (entityResolver == null) return false;
        if (entityResolver.containsExplicitOrderOrDisputeCode(message)) {
            return true;
        }
        return !entityResolver.extractUuids(message).isEmpty()
                && ORDER_OR_DISPUTE_NOUN.matcher(normalized).find();
    }

    static boolean isReviewDraftIntent(String text, String attachmentType) {
        if (text == null || !VENDOR_REVIEW_REPLY.matcher(text).find()) {
            return false;
        }
        return REVIEW_CONTEXT.matcher(text).find()
                || "REVIEW".equalsIgnoreCase(attachmentType)
                || CopilotRequest.matches(CopilotRequest.words("khach noi|huong dan vien|phan hoi|tra loi|guest"), text);
    }

    static boolean isVendorReviewCoachingIntent(String text) {
        if (text == null || !CopilotRequest.matches(VENDOR_REVIEW, text)) {
            return false;
        }
        if (VERB_REVIEW_NON_FEEDBACK_OBJECT.matcher(text).find()) {
            String stripped = VERB_REVIEW_NON_FEEDBACK_OBJECT.matcher(text).replaceAll(" ");
            return CopilotRequest.matches(VENDOR_REVIEW, stripped);
        }
        return true;
    }

    static boolean isWeatherAlertProcedureCue(String text) {
        return CopilotRequest.matches(CopilotRequest.words("weather alerts?|canh bao thoi tiet"), text)
                && !CopilotRequest.matches(CopilotRequest.words("huy|cancel|cancellations?|don|bookings?|orders?|thong ke|breakdown"), text);
    }

    static boolean isRefundReconciliationProcedureCue(String text, String rawMessage) {
        return CopilotRequest.matches(CopilotRequest.words("reconcil(?:e|ing|iation)|doi soat"), text)
                && !CopilotRequest.isRevenue(text)
                && !CopilotRequest.hasExplicitPeriod(rawMessage, text)
                && !CopilotRequest.matches(CopilotRequest.words(
                        "hoa hong|commission|tien da thu|cash collected|bao cao|thong ke|so lieu|tong|report|totals?|timeseries|daily|weekly|monthly"), text);
    }

    static boolean isAdminRiskQueueProcedureCue(String text) {
        return text != null && Pattern.compile(
                "\\b(?:how should (?:moderators?|admins?|we)|when can (?:we|moderators?|admins?)|quy trinh|the nao)\\b"
                        + ".*\\b(?:risk|flagged|queues?|close (?:the )?case|cases?|moderators?|kiem duyet)\\b")
                .matcher(text).find();
    }

    static boolean isDisputeAssessmentProcedureCue(String text, String rawMessage) {
        if (text == null || !CopilotRequest.matches(AdminDecisionGuardrail.ADMIN_DISPUTE, text)) {
            return false;
        }
        if (CopilotRequest.matches(DISPUTE_SUMMARY, text)
                || CopilotRequest.matches(CopilotRequest.words("bao nhieu|pending|cho xu ly|thong ke|how many"), text)) {
            return false;
        }
        if (rawMessage != null && (UUID_REGEX.matcher(rawMessage).find() || SHORT_ENTITY_CODE.matcher(rawMessage).find())) {
            return false;
        }
        return Pattern.compile(
                "\\b(?:tham dinh|xu ly|quy trinh|cac buoc|cac trang thai|trang thai.*gom|"
                        + "what are the statuses|how (?:do|should) admins? assess)\\b")
                .matcher(text).find();
    }

    static boolean isVendorApprovalProcedureCue(String text) {
        if (text == null || CopilotRequest.isVendorRanking(text)
                || CopilotRequest.isVendorStats(text)
                || CopilotRequest.isVendorCompare(text)
                || CopilotRequest.isRevenue(text)) {
            return false;
        }
        return Pattern.compile(
                "\\b(?:duyet ho so (?:vendor|doi tac)|xet duyet doi tac|reviewing vendors?|review vendors? and listings?|duyet bai dang)\\b"
                        + "|\\bduyet\\b.*\\b(?:vendor moi|doi tac moi|giay phep)\\b")
                .matcher(text).find();
    }

    static boolean isLateCheckinDisputeProcedureCue(String text) {
        if (text == null) {
            return false;
        }
        return Pattern.compile("\\b(?:xu ly sao|xu ly the nao|ben minh xu ly|lam gi|how (?:should|do) (?:we|i) handle)\\b")
                .matcher(text).find()
                && CopilotRequest.matches(CopilotRequest.words(
                        "toi muon|tre han|tre gio|han ghep|lo tau|lo chuyen|khong quet qr|khong kip quet|"
                                + "no[- ]?show|vang mat|missed (?:the )?(?:boat|departure)|late arrival"), text);
    }

    static boolean isReviewResponseHowToCue(String text) {
        if (text == null || !CopilotRequest.matches(REVIEW_CONTEXT, text)) {
            return false;
        }
        if (CopilotRequest.matches(REVIEW_ANALYTICS_OVERRIDE, text)
                || VENDOR_REVIEW_REPLY.matcher(text).find()) {
            return false;
        }
        return REVIEW_RESPONSE_HOW_TO.matcher(text).find();
    }

    private boolean isReviewResponsePolicyWithoutModerationPayload(String text, String rawMessage) {
        return isReviewResponseHowToCue(text)
                && !containsContactLiteral(rawMessage)
                && extractQuotedText(rawMessage) == null
                && !PERSIST_MODERATION.matcher(text).find()
                && !CopilotRequest.matches(CopilotRequest.words("bai dang|bai viet|mo ta|listing|kiem duyet"), text);
    }

    static boolean isOnboardingListingAdviceCue(String text) {
        if (text == null) {
            return false;
        }
        return Pattern.compile(
                "\\b(?:chuan bi giay to|giay to gi|can giay to|dung listing optimizer|use listing optimizer|"
                        + "sao cho de duyet|what documents|ho so gi)\\b")
                .matcher(text).find()
                && !CopilotRequest.matches(CopilotRequest.words(
                        "thieu|con thieu|kiem tra|check|missing|audit|viet lai|soan|tao mo ta|sua mo ta|"
                                + "rewrite|draft|improve my|optimize my|score my"), text);
    }

    static boolean isNaturalLanguageSopCue(String text, String rawMessage, boolean admin) {
        if (text == null || text.isBlank()) {
            return false;
        }
        if (admin) {
            return isAdminRiskQueueProcedureCue(text)
                    || isDisputeAssessmentProcedureCue(text, rawMessage)
                    || isWeatherAlertProcedureCue(text)
                    || isVendorApprovalProcedureCue(text)
                    || isRefundReconciliationProcedureCue(text, rawMessage);
        }
        return isLateCheckinDisputeProcedureCue(text)
                || isReviewResponseHowToCue(text)
                || isOnboardingListingAdviceCue(text);
    }

    boolean isGeneralSopLookup(
            String strippedMessage,
            String normalized,
            String intentNormalized,
            boolean admin,
            UUID attachmentId,
            UUID messageReference,
            boolean knowledgeEnabled
    ) {
        if (!knowledgeEnabled || attachmentId != null || messageReference != null
                || hasUuid(strippedMessage)
                || (strippedMessage != null && SHORT_ENTITY_CODE.matcher(strippedMessage).find())) {
            return false;
        }
        if (!SOP_PROCEDURAL_QUERY.matcher(intentNormalized).find()
                && !isNaturalLanguageSopCue(intentNormalized, strippedMessage, admin)) {
            return false;
        }
        boolean disputeProcedureConflict = CopilotRequest.matches(AdminDecisionGuardrail.ADMIN_DISPUTE, intentNormalized)
                && CopilotRequest.matches(DISPUTE_SUMMARY, intentNormalized);
        return !disputeProcedureConflict
                && !(admin && CopilotRequest.matches(ADMIN_VOUCHER_BUDGET, intentNormalized))
                && !CopilotRequest.hasExplicitPeriod(strippedMessage, normalized)
                && !CopilotRequest.isRevenue(intentNormalized)
                && !CopilotRequest.isServiceCount(intentNormalized)
                && !CopilotRequest.isServicePrice(intentNormalized)
                && !CopilotRequest.isVendorRanking(intentNormalized)
                && !CopilotRequest.isVendorCompare(intentNormalized)
                && !CopilotRequest.isVendorStats(intentNormalized)
                && (!isContentModerationActionQuery(intentNormalized, strippedMessage)
                        || (!admin && isReviewResponsePolicyWithoutModerationPayload(intentNormalized, strippedMessage)))
                && !VENDOR_REVIEW_REPLY.matcher(intentNormalized).find();
    }
}
