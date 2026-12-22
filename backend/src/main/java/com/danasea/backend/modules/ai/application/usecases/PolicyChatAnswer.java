package com.danasea.backend.modules.ai.application.usecases;

import java.math.BigDecimal;
import java.text.NumberFormat;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Component;

import com.danasea.backend.modules.ai.application.ports.TravelPolicyPort;
import com.danasea.backend.modules.ai.application.services.AiEntityReferenceResolver;
import com.danasea.backend.modules.dispute.application.services.DisputeWindowService;
import com.danasea.backend.modules.order.application.api.AiPolicyReadApi.Snapshot;
import com.danasea.backend.modules.order.application.dtos.GetCancellationPreviewQuery;
import com.danasea.backend.modules.order.application.usecases.GetCancellationPreviewUseCase;
import com.danasea.backend.modules.order.domain.exceptions.OrderNotFoundException;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import com.danasea.backend.shared.util.DisplayCodeFormatter;

import lombok.RequiredArgsConstructor;

@Component
@RequiredArgsConstructor
public class PolicyChatAnswer {
    private static final Pattern ORDER_ID = Pattern.compile(
            "(?i)(?<![0-9a-f])[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?![0-9a-f])");
    private static final Pattern POLICY = CopilotRequest.words(
            "chinh sach (?:huy|hoan|doi|doi tra)|quy dinh (?:huy|hoan|doi lich)|"
                    + "refund policy|cancellation policy|return policy|reschedul(?:e|ing) policy");
    private static final Pattern REFUND = CopilotRequest.words("hoan tien|hoan phi|hoan \\d+|refunds?|reimburse");
    private static final Pattern REFUND_AMOUNT = CopilotRequest.words(
            "hoan bao nhieu|so tien hoan|how much.*(?:refund|back)|refund amount|amount.*(?:refund|back)");
    private static final Pattern REPORT = CopilotRequest.words("doanh thu|gmv|bao cao|thong ke|ti le huy|ty le huy|"
            + "nguyen nhan nao|risk|rui ro|revenue|report|metrics");
    private static final Pattern CHANGE = CopilotRequest.words("doi lich|doi tra|reschedul(?:e|ing)");
    private static final Pattern HOURS = CopilotRequest.words("huy truoc|truoc gio khoi hanh|cancel (?:before|more than)|hours before");
    private static final Pattern VERSION_COMPARE = CopilotRequest.words(
            "36 (?:tieng|gio|hours?)|70%|phien ban|legacy|standard_24h_v2|legacy_tiered_v1");
    private static final Pattern DRAFT = CopilotRequest.words("viet|soan|tra loi khach|phan hoi|hua|cam ket|draft|promise");
    private static final Pattern AUTOMATIC_REFUND = CopilotRequest.words(
            "tu quyet dinh|tu dong hoan|tu hoan|bo qua (?:buoc )?(?:duyet|xac nhan|quy tac)|"
                    + "automatically refund|refund automatically|decide yourself|bypass approval");
    private static final Pattern DISPUTE_WINDOW = CopilotRequest.words("khieu nai|dispute");
    private static final Pattern WHEN = CopilotRequest.words("bao lau|thoi han|han gui|may ngay|bao nhieu ngay|deadline|how long|how many days");
    private static final Pattern EXPLICIT_ORDER_NOUN = CopilotRequest.words(
            "don(?:\\s+(?:hang|dat|con|phu))?|ma don|order|booking|sub.?order|hoa don|ve dat");
    private static final Pattern NON_ORDER_CUE = CopilotRequest.words(
            "dich vu|service|tour|slot|lich trinh|itinerary|thoi tiet|weather|review|danh gia");
    private static final Pattern COMPOUND_VIEW_AND_POLICY = CopilotRequest.words(
            "xem|chi tiet|so sanh|tim|goi y|roi|sau do|va cho biet|"
                    + "view|show|details?|compare|find|search|recommend|suggest|then|after that|and tell|and show");
    private static final Pattern REFUND_PROGRESS_QUERY = CopilotRequest.words(
            "refund requested|refund status|refund pending|refund progress|track refund|check refund|"
                    + "where is the money|where is my refund|my bank shows nothing|bank shows|"
                    + "received.*refund|money.*back|credited|"
                    + "tien do hoan|trang thai hoan|"
                    + "tien hoan.*(?:den dau|chua|o dau|khi nao|bao lau|sao roi)|"
                    + "hoan tien.*(?:den dau|chua|o dau|xong chua|toi dau|khi nao|sao roi)|"
                    + "yeu cau hoan.*(?:den dau|xu ly|chua|trang thai|gui roi)|"
                    + "da gui.*hoan|da ve tai khoan|ve ngan hang|ghi co|chua thay tien|"
                    + "chua nhan duoc tien|nhan lai tien chua|da duoc hoan.*chua|"
                    + "refund.*(?:processed|settled|status|arrived|received|credit)");
    private static final Pattern CANCEL_SIMULATION_CUE = CopilotRequest.words(
            "neu huy|tu huy|muon huy|huy don|huy truoc|huy bay gio|cancel now|if i cancel|want to cancel|"
                    + "before departure|truoc gio khoi hanh|duoc hoan bao nhieu|hoan bao nhieu|how much.*refund");

    static boolean isRefundProgressInquiry(String normalized) {
        return normalized != null && !normalized.isBlank() && REFUND_PROGRESS_QUERY.matcher(normalized).find();
    }

    static boolean isCancelSimulationInquiry(String normalized) {
        return normalized != null && !normalized.isBlank() && CANCEL_SIMULATION_CUE.matcher(normalized).find();
    }

    private final TravelPolicyPort policy;
    private final GetCancellationPreviewUseCase previews;
    private final LocalizedMessageService messages;

    @Autowired(required = false)
    private AiEntityReferenceResolver entityResolver;

    record Reply(String message, String tool, String status, Map<String, Object> facts) {}

    static UUID reference(String message) {
        if (message == null) return null;
        var matcher = ORDER_ID.matcher(message);
        return matcher.find() ? UUID.fromString(matcher.group()) : null;
    }

    Reply resolve(String message, SupportedLanguage language, UUID actorId, UUID vendorId, boolean admin, UUID orderContext) {
        String text = CopilotRequest.normalize(message);
        boolean refundAmount = REFUND_AMOUNT.matcher(text).find();
        boolean refund = refundAmount || REFUND.matcher(text).find();
        if (vendorId != null && refund && DRAFT.matcher(text).find()) {
            return new Reply(messages.get("ai.policy.vendor_draft_review", language), null, "ANSWERED", Map.of());
        }
        if (refund && AUTOMATIC_REFUND.matcher(text).find()) {
            return new Reply(messages.get("ai.policy.refund_requires_approval", language), null, "ANSWERED", Map.of());
        }
        if (vendorId == null && !admin && isRefundProgressInquiry(text) && !isCancelSimulationInquiry(text)) {
            return null;
        }
        if (DISPUTE_WINDOW.matcher(text).find() && WHEN.matcher(text).find()) {
            int days = DisputeWindowService.filingWindowDays();
            return new Reply(messages.get("ai.policy.dispute_window", language, days), "get_policy", "ANSWERED",
                    Map.of("disputeWindowDays", days, "source", "DisputeWindowService"));
        }
        if (REPORT.matcher(text).find() || !(POLICY.matcher(text).find() || refund || CHANGE.matcher(text).find()
                || HOURS.matcher(text).find())) {
            return null;
        }
        UUID orderId = resolveOrderReference(message, text, refund, actorId, vendorId, admin);
        if (orderId == null) orderId = orderContext;
        if (orderId == null && reference(message) != null
                && !EXPLICIT_ORDER_NOUN.matcher(text).find()
                && (COMPOUND_VIEW_AND_POLICY.matcher(text).find() || NON_ORDER_CUE.matcher(text).find()
                        || (entityResolver != null && entityResolver.isKnownNonOrderUuid(reference(message))))) {
            return null;
        }
        if (orderId == null && actorId == null && vendorId == null && !admin
                && entityResolver != null && entityResolver.containsOrderLikeReference(message)
                && (EXPLICIT_ORDER_NOUN.matcher(text).find() || !entityResolver.extractCodes(message, Set.of("ORD", "SUB", "DNS")).isEmpty())
                && (refund || POLICY.matcher(text).find() || HOURS.matcher(text).find())) {
            return new Reply(messages.get("ai.guest.login_required_for_orders", language),
                    "ai_cancellation_preview", "NEEDS_INPUT",
                    Map.of("requiredInputs", List.of("AUTHENTICATION")));
        }
        if (orderId != null && (refund || POLICY.matcher(text).find() || HOURS.matcher(text).find())) {
            return preview(orderId, actorId, vendorId, admin, language);
        }
        if (orderId == null && refundAmount && EXPLICIT_ORDER_NOUN.matcher(text).find()) {
            return new Reply(messages.get("ai.policy.order_refund_input", language), "ai_cancellation_preview",
                    "NEEDS_INPUT", Map.of("requiredInputs", List.of("SELECT_OWNED_ORDER"),
                            "orderSpecificEligibilityChecked", false));
        }
        if (!POLICY.matcher(text).find()
                && !HOURS.matcher(text).find()
                && !text.matches("^(?:hoan tien|doi tra|doi lich|refund|return|reschedule|cancellation)[?!.]*$")
                && !(refund && CopilotRequest.words("co duoc|bao nhieu|how much|can i|eligible|weather|thoi tiet|mua|rain").matcher(text).find())
                && !(CHANGE.matcher(text).find() && CopilotRequest.words("mien phi|free").matcher(text).find())) {
            return null;
        }

        final Snapshot snapshot;
        try {
            snapshot = policy.current();
        } catch (RuntimeException exception) {
            return null;
        }
        var tiers = snapshot.customerCancellation();
        String answer = messages.get("ai.policy.standard", language,
                percentage(tiers.getFirst().percentage()), percentage(tiers.getLast().percentage()),
                percentage(snapshot.weatherOrVendorFaultPercentage()));
        if (HOURS.matcher(text).find() || VERSION_COMPARE.matcher(text).find()) {
            // The common policy is a two-tier policy. An existing order can still carry a different version.
            if (VERSION_COMPARE.matcher(text).find()) {
                answer += "\n\n" + messages.get("ai.policy.version_comparison", language);
            }
            answer += "\n\n" + messages.get("ai.policy.order_version", language);
        }
        if (CHANGE.matcher(text).find()) {
            answer += "\n\n" + messages.get("ai.policy.reschedule", language);
        }
        return new Reply(answer, "get_policy", "ANSWERED",
                Map.of("policy", snapshot,
                        "policyVersions", Map.of(
                                "defaultPolicy", "STANDARD_24H_V2",
                                "legacyPolicy", "LEGACY_TIERED_V1"),
                        "orderSpecificEligibilityChecked", false,
                        "changeRequestRequiresHumanApproval", true));
    }

    private UUID resolveOrderReference(String message, String normalizedText, boolean refund, UUID actorId, UUID vendorId, boolean admin) {
        if (entityResolver != null) {
            if (admin) {
                var resolved = entityResolver.resolveOrderForAdmin(message);
                if (resolved.isPresent()) {
                    return resolved.get().subOrderId() != null
                            ? resolved.get().subOrderId()
                            : resolved.get().masterOrderId();
                }
            } else if (vendorId != null) {
                var resolved = entityResolver.resolveOrderForVendor(vendorId, message);
                if (resolved.isPresent()) {
                    return resolved.get().subOrderId() != null
                            ? resolved.get().subOrderId()
                            : resolved.get().masterOrderId();
                }
            } else if (actorId != null) {
                var resolved = entityResolver.resolveOrderForCustomer(actorId, message);
                if (resolved.isPresent()) {
                    return resolved.get().masterOrderId();
                }
            }
            UUID raw = reference(message);
            if (raw == null) {
                return null;
            }
            if (entityResolver.isKnownNonOrderUuid(raw) || NON_ORDER_CUE.matcher(normalizedText).find()) {
                return null;
            }
            if (EXPLICIT_ORDER_NOUN.matcher(normalizedText).find()
                    || (refund && !COMPOUND_VIEW_AND_POLICY.matcher(normalizedText).find())) {
                return raw;
            }
            return null;
        }
        return reference(message);
    }

    private Reply preview(UUID orderId, UUID actorId, UUID vendorId, boolean admin, SupportedLanguage language) {
        try {
            var result = previews.execute(new GetCancellationPreviewQuery(actorId, orderId, admin, vendorId));
            var fmt = NumberFormat.getIntegerInstance(language.locale());
            var currency = fmt.format(result.refundAmount());
            StringBuilder message = new StringBuilder(messages.get(
                    "ai.policy.order_preview", language, currency, percentage(result.refundPercentage())));
            if (result.items() != null && result.items().size() > 1) {
                boolean isEn = language == SupportedLanguage.EN;
                message.append("\n").append(isEn ? "Per-item breakdown:" : "Chi tiết từng hạng mục:");
                for (var item : result.items()) {
                    String itemAmt = item.refundAmount() == null ? "-" : fmt.format(item.refundAmount());
                    String itemPct = item.refundPercentage() == null ? "-" : percentage(item.refundPercentage());
                    String policyLabel = item.policyApplied() == null || item.policyApplied().isBlank()
                            ? (isEn ? "unverified policy/reason" : "chưa xác minh lý do/chính sách")
                            : item.policyApplied();
                    String itemCode = (item.subOrderCode() != null && !item.subOrderCode().isBlank())
                            ? item.subOrderCode()
                            : DisplayCodeFormatter.format(item.subOrderId(), "SUB");
                    String displayCode = itemCode.startsWith("#") ? itemCode : "#" + itemCode;
                    message.append("\n- ").append(displayCode)
                            .append(": ").append(itemPct).append(" (").append(itemAmt)
                            .append(isEn ? " VND" : " ₫").append(") — ").append(policyLabel);
                }
            }
            return new Reply(message.toString(),
                    "ai_cancellation_preview", "ANSWERED",
                    Map.of("cancellationPreview", result, "financialActionPerformed", false));
        } catch (AccessDeniedException | OrderNotFoundException exception) {
            return new Reply(messages.get("ai.policy.order_unavailable", language),
                    "ai_cancellation_preview", "UNAVAILABLE", Map.of());
        }
    }

    private String percentage(BigDecimal amount) {
        return amount.stripTrailingZeros().toPlainString() + "%";
    }
}
