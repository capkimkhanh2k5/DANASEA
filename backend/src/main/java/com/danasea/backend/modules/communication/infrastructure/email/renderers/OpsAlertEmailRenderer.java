package com.danasea.backend.modules.communication.infrastructure.email.renderers;

import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Map;

import org.springframework.stereotype.Component;

import com.danasea.backend.modules.communication.application.email.RenderedEmail;
import com.danasea.backend.modules.communication.application.email.ResolvedRecipient;
import com.danasea.backend.modules.communication.application.email.TransactionalEmailRenderer;
import com.danasea.backend.modules.communication.domain.models.TransactionalEmailType;
import com.danasea.backend.modules.communication.infrastructure.email.TransactionalEmailProperties;
import com.danasea.backend.modules.communication.infrastructure.email.design.EmailComponents.KeyValueRow;
import com.danasea.backend.modules.communication.infrastructure.email.design.EmailDesignTokens;
import com.danasea.backend.modules.communication.infrastructure.email.design.EmailDesignTokens.Tone;
import com.danasea.backend.modules.communication.infrastructure.email.design.EmailTemplates;
import com.danasea.backend.modules.communication.infrastructure.email.entities.TransactionalEmailDeliveryJpaEntity;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

@Slf4j
@Component
@RequiredArgsConstructor
public class OpsAlertEmailRenderer implements TransactionalEmailRenderer {

    private static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final DateTimeFormatter VN_TIME_FMT = DateTimeFormatter.ofPattern("HH:mm:ss dd/MM/yyyy");

    private final LocalizedMessageService messages;
    private final TransactionalEmailProperties properties;
    private final ObjectMapper objectMapper;

    public boolean supports(TransactionalEmailType type) {
        return type == TransactionalEmailType.OPS_FINANCIAL_ALERT
                || type == TransactionalEmailType.OPS_DISPUTE_OPENED
                || type == TransactionalEmailType.OPS_SUPPORT_REQUESTED;
    }

    @Override
    public RenderedEmail render(TransactionalEmailDeliveryJpaEntity entity, ResolvedRecipient recipient) {
        SupportedLanguage lang = SupportedLanguage.fromTag(recipient.locale()).orElse(SupportedLanguage.VI);
        Map<String, Object> payload = parsePayload(entity.getPayload());

        return switch (entity.getType()) {
            case OPS_FINANCIAL_ALERT -> renderOpsFinancialAlert(entity, recipient, payload, lang);
            case OPS_DISPUTE_OPENED -> renderOpsDisputeOpened(entity, recipient, payload, lang);
            case OPS_SUPPORT_REQUESTED -> renderOpsSupportRequested(entity, recipient, payload, lang);
            default -> throw new IllegalArgumentException("Unsupported ops alert email type: " + entity.getType());
        };
    }

    private RenderedEmail renderOpsFinancialAlert(
            TransactionalEmailDeliveryJpaEntity entity,
            ResolvedRecipient recipient,
            Map<String, Object> payload,
            SupportedLanguage lang
    ) {
        boolean isEn = lang == SupportedLanguage.EN;
        String alertKind = safeText(payload.get("alertKind"), "FINANCIAL_ALERT");
        String timeStr = formatVietnamTime(payload.get("occurredAt") != null ? payload.get("occurredAt") : entity.getOccurredAt());
        String ctaUrl = properties.normalizedPublicBaseUrl() + "/admin/payouts";

        if ("PAYOUT_REQUESTED".equalsIgnoreCase(alertKind)) {
            String payoutRequestId = safeText(payload.get("payoutRequestId"), "N/A");
            String settlementId = safeText(payload.get("settlementId"), "N/A");
            String vendorId = safeText(payload.get("vendorId"), "N/A");
            String amountStr = EmailDesignTokens.formatVnd(payload.get("amount"), lang);
            String remainingStr = EmailDesignTokens.formatVnd(payload.get("remainingBalanceAfter"), lang);
            String vendorNote = safeText(payload.get("vendorNote"), isEn ? "None" : "Không có");

            String subject = messages.get("email.ops_financial_alert.payout_requested.subject", lang, payoutRequestId);
            String headline = messages.get("email.ops_financial_alert.payout_requested.headline", lang);
            String details = messages.get("email.ops_financial_alert.payout_requested.details", lang,
                    payoutRequestId, settlementId, vendorId, amountStr, remainingStr, vendorNote, timeStr);
            String ctaLine = messages.get("email.ops_financial_alert.payout_requested.cta", lang, ctaUrl);
            String ctaButton = isEn ? "Open Admin Payouts" : "Mở trang Đối soát & Quyết toán";

            List<KeyValueRow> rows = List.of(
                    KeyValueRow.mono(isEn ? "Payout Request ID" : "Mã yêu cầu", "#" + payoutRequestId),
                    KeyValueRow.mono(isEn ? "Settlement ID" : "Kỳ đối soát", "#" + settlementId),
                    KeyValueRow.mono(isEn ? "Vendor ID" : "Mã đối tác", vendorId),
                    KeyValueRow.bold(isEn ? "Requested Amount" : "Số tiền yêu cầu", amountStr),
                    KeyValueRow.of(isEn ? "Remaining Balance" : "Số dư còn lại", remainingStr),
                    KeyValueRow.of(isEn ? "Vendor Note" : "Ghi chú đối tác", vendorNote),
                    KeyValueRow.of(isEn ? "Time (GMT+7)" : "Thời gian", timeStr)
            );

            return buildRenderedEmail(recipient, subject,
                    isEn ? "New payout request" : "Yêu cầu rút tiền mới",
                    isEn ? "Ops · Payout" : "Vận hành · Rút tiền",
                    Tone.WARNING, headline, details, rows, ctaLine, ctaButton, ctaUrl, lang);
        }

        String reference = safeText(payload.get("reference"), safeText(entity.getBusinessKey(), "N/A"));
        String amountStr = EmailDesignTokens.formatVnd(payload.get("amount"), lang);
        String detailText = safeText(payload.get("detail"), safeText(payload.get("reason"), isEn ? "Requires review" : "Cần kiểm tra"));

        String subject = messages.get("email.ops_financial_alert.generic.subject", lang, alertKind);
        String headline = messages.get("email.ops_financial_alert.generic.headline", lang);
        String details = messages.get("email.ops_financial_alert.generic.details", lang,
                alertKind, reference, amountStr, detailText, timeStr);
        String ctaLine = messages.get("email.ops_financial_alert.generic.cta", lang, ctaUrl);
        String ctaButton = isEn ? "Open Admin Payouts" : "Mở trang Đối soát & Quyết toán";

        List<KeyValueRow> rows = List.of(
                KeyValueRow.bold(isEn ? "Alert Type" : "Loại cảnh báo", alertKind),
                KeyValueRow.mono(isEn ? "Reference" : "Tham chiếu", reference),
                KeyValueRow.bold(isEn ? "Amount" : "Số tiền", amountStr),
                KeyValueRow.of(isEn ? "Details" : "Chi tiết", detailText),
                KeyValueRow.of(isEn ? "Time (GMT+7)" : "Thời gian", timeStr)
        );

        return buildRenderedEmail(recipient, subject,
                isEn ? "Financial alert" : "Cảnh báo tài chính",
                isEn ? "Ops · Finance" : "Vận hành · Tài chính",
                Tone.DANGER, headline, details, rows, ctaLine, ctaButton, ctaUrl, lang);
    }

    private RenderedEmail renderOpsDisputeOpened(
            TransactionalEmailDeliveryJpaEntity entity,
            ResolvedRecipient recipient,
            Map<String, Object> payload,
            SupportedLanguage lang
    ) {
        boolean isEn = lang == SupportedLanguage.EN;
        String disputeId = safeText(payload.get("disputeId"), "N/A");
        String orderId = safeText(payload.get("orderId"), "N/A");
        String subOrderId = safeText(payload.get("subOrderId"), "N/A");
        String reason = safeText(payload.get("reason"), "OTHER");
        String evidenceCount = safeText(payload.get("evidenceCount"), "0");
        String description = safeText(payload.get("description"), isEn ? "None" : "Không có");
        String timeStr = formatVietnamTime(payload.get("occurredAt") != null ? payload.get("occurredAt") : entity.getOccurredAt());

        String ctaUrl = properties.normalizedPublicBaseUrl() + "/admin/disputes";
        String subject = messages.get("email.ops_dispute_opened.subject", lang, disputeId);
        String headline = messages.get("email.ops_dispute_opened.headline", lang);
        String details = messages.get("email.ops_dispute_opened.details", lang,
                disputeId, orderId, subOrderId, reason, evidenceCount, description, timeStr);
        String ctaLine = messages.get("email.ops_dispute_opened.cta", lang, ctaUrl);
        String ctaButton = isEn ? "Open Admin Disputes" : "Mở trang Khiếu nại & Tranh chấp";

        List<KeyValueRow> rows = List.of(
                KeyValueRow.mono(isEn ? "Dispute ID" : "Mã khiếu nại", "#" + disputeId),
                KeyValueRow.mono(isEn ? "Order ID" : "Mã đơn hàng", orderId),
                KeyValueRow.mono(isEn ? "Sub-order ID" : "Mã đơn con", subOrderId),
                KeyValueRow.bold(isEn ? "Reason" : "Lý do", reason),
                KeyValueRow.of(isEn ? "Evidence Count" : "Số bằng chứng", evidenceCount),
                KeyValueRow.of(isEn ? "Description" : "Mô tả", description),
                KeyValueRow.of(isEn ? "Time (GMT+7)" : "Thời gian", timeStr)
        );

        return buildRenderedEmail(recipient, subject,
                isEn ? "New dispute opened" : "Khiếu nại mới cần xử lý",
                isEn ? "Ops · Dispute" : "Vận hành · Khiếu nại",
                Tone.DANGER, headline, details, rows, ctaLine, ctaButton, ctaUrl, lang);
    }

    private RenderedEmail renderOpsSupportRequested(
            TransactionalEmailDeliveryJpaEntity entity,
            ResolvedRecipient recipient,
            Map<String, Object> payload,
            SupportedLanguage lang
    ) {
        boolean isEn = lang == SupportedLanguage.EN;
        String requestId = safeText(payload.get("requestId"), "N/A");
        String orderId = safeText(payload.get("orderId"), "N/A");
        String kind = safeText(payload.get("kind"), "HANDOFF");
        String desiredDate = safeText(payload.get("desiredDate"), safeText(payload.get("desiredSlotId"), "N/A"));
        String message = safeText(payload.get("message"), isEn ? "None" : "Không có");
        String timeStr = formatVietnamTime(payload.get("occurredAt") != null ? payload.get("occurredAt") : entity.getOccurredAt());

        String ctaUrl = properties.normalizedPublicBaseUrl() + "/admin/copilot";
        String subject = messages.get("email.ops_support_requested.subject", lang, requestId);
        String headline = messages.get("email.ops_support_requested.headline", lang);
        String details = messages.get("email.ops_support_requested.details", lang,
                requestId, orderId, kind, desiredDate, message, timeStr);
        String ctaLine = messages.get("email.ops_support_requested.cta", lang, ctaUrl);
        String ctaButton = isEn ? "Open Admin Support Queue" : "Mở hàng đợi Hỗ trợ";

        List<KeyValueRow> rows = List.of(
                KeyValueRow.mono(isEn ? "Request ID" : "Mã yêu cầu", "#" + requestId),
                KeyValueRow.mono(isEn ? "Order ID" : "Mã đơn hàng", orderId),
                KeyValueRow.bold(isEn ? "Request Kind" : "Phân loại", kind),
                KeyValueRow.of(isEn ? "Desired Date" : "Ngày mong muốn", desiredDate),
                KeyValueRow.of(isEn ? "Message" : "Nội dung", message),
                KeyValueRow.of(isEn ? "Time (GMT+7)" : "Thời gian", timeStr)
        );

        return buildRenderedEmail(recipient, subject,
                isEn ? "New customer support request" : "Yêu cầu hỗ trợ khách hàng mới",
                isEn ? "Ops · Support" : "Vận hành · Hỗ trợ",
                Tone.WARNING, headline, details, rows, ctaLine, ctaButton, ctaUrl, lang);
    }

    private RenderedEmail buildRenderedEmail(
            ResolvedRecipient recipient,
            String subject,
            String title,
            String badgeLabel,
            Tone tone,
            String headline,
            String details,
            List<KeyValueRow> rows,
            String ctaLine,
            String ctaButton,
            String ctaUrl,
            SupportedLanguage lang
    ) {
        StringBuilder sb = new StringBuilder();
        sb.append(headline).append("\n\n");
        sb.append(details).append("\n\n");
        sb.append(ctaLine).append("\n\n");
        sb.append(messages.get("email.common.signature", lang));

        String htmlBody = EmailTemplates.structuredInfo(
                new EmailTemplates.StructuredInfoView(
                        title,
                        headline,
                        badgeLabel,
                        tone,
                        null,
                        EmailDesignTokens.escapeHtml(headline),
                        null,
                        null,
                        null,
                        rows,
                        lang == SupportedLanguage.EN ? "Event details" : "Thông tin chi tiết",
                        null,
                        ctaButton,
                        ctaUrl,
                        properties.getSupportPhone(),
                        properties.effectiveSupportEmail(),
                        lang
                )
        );
        return new RenderedEmail(recipient.email(), subject, sb.toString(), htmlBody);
    }

    private Map<String, Object> parsePayload(String json) {
        if (json == null || json.isBlank()) {
            return Map.of();
        }
        try {
            return objectMapper.readValue(json, new TypeReference<Map<String, Object>>() {});
        } catch (Exception e) {
            log.warn("Failed to parse delivery payload JSON: {}", json);
            return Map.of();
        }
    }

    private String formatVietnamTime(Object timestampObj) {
        if (timestampObj == null) {
            return OffsetDateTime.now(VN_ZONE).format(VN_TIME_FMT);
        }
        if (timestampObj instanceof OffsetDateTime odt) {
            return odt.atZoneSameInstant(VN_ZONE).format(VN_TIME_FMT);
        }
        try {
            OffsetDateTime odt = OffsetDateTime.parse(timestampObj.toString());
            return odt.atZoneSameInstant(VN_ZONE).format(VN_TIME_FMT);
        } catch (Exception e) {
            return timestampObj.toString();
        }
    }

    private static String safeText(Object value, String fallback) {
        if (value == null) {
            return fallback;
        }
        String str = value.toString().trim();
        return str.isEmpty() ? fallback : str;
    }
}
