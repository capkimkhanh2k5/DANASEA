package com.danasea.backend.modules.communication.infrastructure.email.renderers;

import java.text.NumberFormat;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.Map;

import org.springframework.stereotype.Component;

import com.danasea.backend.modules.communication.application.email.RenderedEmail;
import com.danasea.backend.modules.communication.application.email.ResolvedRecipient;
import com.danasea.backend.modules.communication.domain.models.TransactionalEmailType;
import com.danasea.backend.modules.communication.infrastructure.email.TransactionalEmailProperties;
import com.danasea.backend.modules.communication.infrastructure.email.entities.TransactionalEmailDeliveryJpaEntity;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;

@Slf4j
@Component
@RequiredArgsConstructor
public class OpsAlertEmailRenderer {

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

    public RenderedEmail render(TransactionalEmailDeliveryJpaEntity entity, ResolvedRecipient recipient) {
        SupportedLanguage lang = "en".equalsIgnoreCase(recipient.locale())
                ? SupportedLanguage.EN
                : SupportedLanguage.VI;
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
        String alertKind = safeText(payload.get("alertKind"), "FINANCIAL_ALERT");
        String timeStr = formatVietnamTime(payload.get("occurredAt") != null ? payload.get("occurredAt") : entity.getOccurredAt());
        String ctaUrl = normalizeBaseUrl() + "/admin/payouts";

        if ("PAYOUT_REQUESTED".equalsIgnoreCase(alertKind)) {
            String payoutRequestId = safeText(payload.get("payoutRequestId"), "N/A");
            String settlementId = safeText(payload.get("settlementId"), "N/A");
            String vendorId = safeText(payload.get("vendorId"), "N/A");
            String amountStr = formatCurrency(payload.get("amount"));
            String remainingStr = formatCurrency(payload.get("remainingBalanceAfter"));
            String vendorNote = safeText(payload.get("vendorNote"), lang == SupportedLanguage.EN ? "None" : "Không có");

            String subject = messages.get("email.ops_financial_alert.payout_requested.subject", lang, payoutRequestId);
            String headline = messages.get("email.ops_financial_alert.payout_requested.headline", lang);
            String details = messages.get("email.ops_financial_alert.payout_requested.details", lang,
                    payoutRequestId, settlementId, vendorId, amountStr, remainingStr, vendorNote, timeStr);
            String ctaLine = messages.get("email.ops_financial_alert.payout_requested.cta", lang, ctaUrl);
            String ctaButton = lang == SupportedLanguage.EN
                    ? "Open Admin Payouts"
                    : "Mở trang Đối soát & Quyết toán";

            return buildRenderedEmail(recipient, subject, "OPS · PAYOUT",
                    TransactionalEmailHtmlLayout.Theme.WARNING, headline, details, ctaLine, ctaButton, ctaUrl, lang);
        }

        String reference = safeText(payload.get("reference"), safeText(entity.getBusinessKey(), "N/A"));
        String amountStr = formatCurrency(payload.get("amount"));
        String detailText = safeText(payload.get("detail"), safeText(payload.get("reason"), lang == SupportedLanguage.EN ? "Requires review" : "Cần kiểm tra"));

        String subject = messages.get("email.ops_financial_alert.generic.subject", lang, alertKind);
        String headline = messages.get("email.ops_financial_alert.generic.headline", lang);
        String details = messages.get("email.ops_financial_alert.generic.details", lang,
                alertKind, reference, amountStr, detailText, timeStr);
        String ctaLine = messages.get("email.ops_financial_alert.generic.cta", lang, ctaUrl);
        String ctaButton = lang == SupportedLanguage.EN
                ? "Open Admin Payouts"
                : "Mở trang Đối soát & Quyết toán";

        return buildRenderedEmail(recipient, subject, "OPS · FINANCE",
                TransactionalEmailHtmlLayout.Theme.DANGER, headline, details, ctaLine, ctaButton, ctaUrl, lang);
    }

    private RenderedEmail renderOpsDisputeOpened(
            TransactionalEmailDeliveryJpaEntity entity,
            ResolvedRecipient recipient,
            Map<String, Object> payload,
            SupportedLanguage lang
    ) {
        String disputeId = safeText(payload.get("disputeId"), "N/A");
        String orderId = safeText(payload.get("orderId"), "N/A");
        String subOrderId = safeText(payload.get("subOrderId"), "N/A");
        String reason = safeText(payload.get("reason"), "OTHER");
        String evidenceCount = safeText(payload.get("evidenceCount"), "0");
        String description = safeText(payload.get("description"), lang == SupportedLanguage.EN ? "None" : "Không có");
        String timeStr = formatVietnamTime(payload.get("occurredAt") != null ? payload.get("occurredAt") : entity.getOccurredAt());

        String ctaUrl = normalizeBaseUrl() + "/admin/disputes";
        String subject = messages.get("email.ops_dispute_opened.subject", lang, disputeId);
        String headline = messages.get("email.ops_dispute_opened.headline", lang);
        String details = messages.get("email.ops_dispute_opened.details", lang,
                disputeId, orderId, subOrderId, reason, evidenceCount, description, timeStr);
        String ctaLine = messages.get("email.ops_dispute_opened.cta", lang, ctaUrl);
        String ctaButton = lang == SupportedLanguage.EN
                ? "Open Admin Disputes"
                : "Mở trang Khiếu nại & Tranh chấp";

        return buildRenderedEmail(recipient, subject, "OPS · DISPUTE",
                TransactionalEmailHtmlLayout.Theme.DANGER, headline, details, ctaLine, ctaButton, ctaUrl, lang);
    }

    private RenderedEmail renderOpsSupportRequested(
            TransactionalEmailDeliveryJpaEntity entity,
            ResolvedRecipient recipient,
            Map<String, Object> payload,
            SupportedLanguage lang
    ) {
        String requestId = safeText(payload.get("requestId"), "N/A");
        String orderId = safeText(payload.get("orderId"), "N/A");
        String kind = safeText(payload.get("kind"), "HANDOFF");
        String desiredDate = safeText(payload.get("desiredDate"), safeText(payload.get("desiredSlotId"), "N/A"));
        String message = safeText(payload.get("message"), lang == SupportedLanguage.EN ? "None" : "Không có");
        String timeStr = formatVietnamTime(payload.get("occurredAt") != null ? payload.get("occurredAt") : entity.getOccurredAt());

        String ctaUrl = normalizeBaseUrl() + "/admin/copilot";
        String subject = messages.get("email.ops_support_requested.subject", lang, requestId);
        String headline = messages.get("email.ops_support_requested.headline", lang);
        String details = messages.get("email.ops_support_requested.details", lang,
                requestId, orderId, kind, desiredDate, message, timeStr);
        String ctaLine = messages.get("email.ops_support_requested.cta", lang, ctaUrl);
        String ctaButton = lang == SupportedLanguage.EN
                ? "Open Admin Support Queue"
                : "Mở trang Quản trị & Trợ lý";

        return buildRenderedEmail(recipient, subject, "OPS · SUPPORT",
                TransactionalEmailHtmlLayout.Theme.WARNING, headline, details, ctaLine, ctaButton, ctaUrl, lang);
    }

    private RenderedEmail buildRenderedEmail(
            ResolvedRecipient recipient,
            String subject,
            String badgeLabel,
            TransactionalEmailHtmlLayout.Theme theme,
            String headline,
            String details,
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

        String body = sb.toString();
        String htmlBody = TransactionalEmailHtmlLayout.fromPlainText(
                subject,
                badgeLabel,
                theme,
                body,
                ctaButton,
                ctaUrl,
                properties.getSupportPhone(),
                lang
        );
        return new RenderedEmail(recipient.email(), subject, body, htmlBody);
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

    private String normalizeBaseUrl() {
        String baseUrl = properties.getPublicBaseUrl();
        if (baseUrl == null || baseUrl.isBlank()) {
            return "https://danasea.vn";
        }
        String trimmed = baseUrl.trim();
        while (trimmed.endsWith("/")) {
            trimmed = trimmed.substring(0, trimmed.length() - 1);
        }
        return trimmed.isEmpty() ? "https://danasea.vn" : trimmed;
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

    private String formatCurrency(Object amountObj) {
        if (amountObj == null) {
            return "0 đ";
        }
        try {
            double val;
            if (amountObj instanceof Number num) {
                val = num.doubleValue();
            } else {
                val = Double.parseDouble(amountObj.toString());
            }
            NumberFormat nf = NumberFormat.getInstance(Locale.forLanguageTag("vi-VN"));
            return nf.format(val) + " đ";
        } catch (Exception e) {
            return amountObj + " đ";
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
