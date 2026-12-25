package com.danasea.backend.modules.communication.infrastructure.email.renderers;

import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.stereotype.Component;

import com.danasea.backend.modules.account.infrastructure.persistence.repositories.JpaUserRepository;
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
import com.danasea.backend.modules.dispute.infrastructure.persistence.repositories.JpaDisputeRepository;
import com.danasea.backend.modules.settlement.infrastructure.persistence.repositories.JpaSettlementRepository;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

@Slf4j
@Component
@RequiredArgsConstructor
public class CaseAndAccountEmailRenderer implements TransactionalEmailRenderer {

    private static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final DateTimeFormatter VN_TIME_FMT = DateTimeFormatter.ofPattern("HH:mm:ss dd/MM/yyyy");

    private final LocalizedMessageService messages;
    private final TransactionalEmailProperties properties;
    private final JpaDisputeRepository disputeRepository;
    private final JpaSettlementRepository settlementRepository;
    private final JpaUserRepository userRepository;
    private final ObjectMapper objectMapper;

    public boolean supports(TransactionalEmailType type) {
        return type == TransactionalEmailType.DISPUTE_RESOLVED
                || type == TransactionalEmailType.PASSWORD_CHANGED
                || type == TransactionalEmailType.ACCOUNT_LOCKED
                || type == TransactionalEmailType.SECURITY_ALERT
                || type == TransactionalEmailType.SETTLEMENT_FINALIZED;
    }

    @Override
    public RenderedEmail render(TransactionalEmailDeliveryJpaEntity entity, ResolvedRecipient recipient) {
        SupportedLanguage lang = SupportedLanguage.fromTag(recipient.locale()).orElse(SupportedLanguage.VI);
        Map<String, Object> payload = parsePayload(entity.getPayload());

        return switch (entity.getType()) {
            case DISPUTE_RESOLVED -> renderDisputeResolved(entity, recipient, payload, lang);
            case PASSWORD_CHANGED -> renderPasswordChanged(entity, recipient, payload, lang);
            case ACCOUNT_LOCKED -> renderAccountLocked(entity, recipient, payload, lang);
            case SETTLEMENT_FINALIZED -> renderSettlementFinalized(entity, recipient, payload, lang);
            case SECURITY_ALERT -> renderSecurityAlert(entity, recipient, payload, lang);
            default -> throw new IllegalArgumentException("Unsupported email type: " + entity.getType());
        };
    }

    private RenderedEmail renderDisputeResolved(
            TransactionalEmailDeliveryJpaEntity entity,
            ResolvedRecipient recipient,
            Map<String, Object> payload,
            SupportedLanguage lang
    ) {
        boolean isEn = lang == SupportedLanguage.EN;
        String recipientRole = payload.get("recipientRole") != null ? payload.get("recipientRole").toString() : "CUSTOMER";
        boolean isVendor = "VENDOR".equalsIgnoreCase(recipientRole);

        String disputeId = payload.get("disputeId") != null ? payload.get("disputeId").toString() : "N/A";
        String resolution = payload.get("resolution") != null ? payload.get("resolution").toString() : "RESOLVED";
        String refundAmountStr = EmailDesignTokens.formatVnd(payload.get("refundAmount"), lang);
        boolean hasRefund = payload.get("refundAmount") != null && ((Number) payload.get("refundAmount")).doubleValue() > 0;

        if (isVendor) {
            String subject = messages.get("email.dispute_resolved.vendor.subject", lang, disputeId);
            String headline = messages.get("email.dispute_resolved.vendor.headline", lang);
            String financialImpact = hasRefund
                    ? messages.get("email.dispute_resolved.vendor.deduction_info", lang, refundAmountStr)
                    : messages.get("email.dispute_resolved.vendor.no_deduction", lang);
            String ctaUrl = properties.normalizedPublicBaseUrl() + "/vendor/disputes/" + disputeId;

            StringBuilder sb = new StringBuilder();
            sb.append(headline).append("\n\n");
            sb.append(messages.get("email.dispute_resolved.vendor.details", lang, disputeId, resolution, financialImpact)).append("\n\n");
            sb.append(messages.get("email.dispute_resolved.vendor.cta", lang, ctaUrl)).append("\n\n");
            sb.append(messages.get("email.common.signature", lang));

            List<KeyValueRow> rows = List.of(
                    KeyValueRow.mono(isEn ? "Case ID" : "Mã vụ việc", "#" + disputeId),
                    KeyValueRow.bold(isEn ? "Outcome" : "Kết quả", resolution),
                    KeyValueRow.of(isEn ? "Settlement impact" : "Ảnh hưởng đối soát", financialImpact)
            );

            String htmlBody = EmailTemplates.structuredInfo(
                    new EmailTemplates.StructuredInfoView(
                            isEn ? "Partner dispute resolved" : "Kết quả giải quyết khiếu nại",
                            "#" + disputeId + " · " + resolution,
                            isEn ? "Dispute Resolved" : "Đã giải quyết",
                            Tone.BRAND,
                            null,
                            EmailDesignTokens.escapeHtml(headline),
                            null,
                            null,
                            null,
                            rows,
                            isEn ? "Case summary" : "Thông tin vụ việc",
                            null,
                            isEn ? "View Dispute Case" : "Xem hồ sơ khiếu nại",
                            ctaUrl,
                            properties.getSupportPhone(),
                            properties.effectiveSupportEmail(),
                            lang
                    )
            );
            return new RenderedEmail(recipient.email(), subject, sb.toString(), htmlBody);
        }

        String recipientName = resolveRecipientName(entity.getRecipientKey(), lang);
        String subject = messages.get("email.dispute_resolved.customer.subject", lang, disputeId);
        String headline = messages.get("email.dispute_resolved.customer.headline", lang);

        String reason = payload.get("adminNote") != null && !payload.get("adminNote").toString().isBlank()
                ? payload.get("adminNote").toString()
                : (payload.get("reason") != null ? payload.get("reason").toString()
                        : (isEn ? "Resolved per platform policy" : "Giải quyết theo chính sách nền tảng"));

        String refundInfo = hasRefund
                ? messages.get("email.dispute_resolved.customer.refund_info", lang, refundAmountStr)
                : "";

        String orderId = payload.get("orderId") != null ? payload.get("orderId").toString() : "";
        String link = properties.normalizedPublicBaseUrl() + "/profile/orders" + (orderId.isBlank() ? "" : "?orderId=" + orderId);

        StringBuilder sb = new StringBuilder();
        sb.append(messages.get("email.common.greeting", lang, recipientName)).append("\n\n");
        sb.append(headline).append("\n\n");
        sb.append(messages.get("email.dispute_resolved.customer.details", lang, disputeId, resolution, reason, refundInfo)).append("\n\n");
        sb.append(messages.get("email.dispute_resolved.customer.cta", lang, link)).append("\n\n");
        sb.append(messages.get("email.common.signature", lang));

        List<KeyValueRow> rows = new ArrayList<>();
        rows.add(KeyValueRow.mono(isEn ? "Case ID" : "Mã vụ việc", "#" + disputeId));
        rows.add(KeyValueRow.bold(isEn ? "Resolution" : "Kết quả phân xử", resolution));
        rows.add(KeyValueRow.of(isEn ? "Reason" : "Lý do", reason));
        if (hasRefund) {
            rows.add(KeyValueRow.colored(isEn ? "Refund amount" : "Số tiền hoàn", refundAmountStr, "#0f6b4b"));
        }

        String htmlBody = EmailTemplates.structuredInfo(
                new EmailTemplates.StructuredInfoView(
                        isEn ? "Dispute resolution" : "Kết quả giải quyết khiếu nại",
                        "#" + disputeId + " · " + resolution,
                        isEn ? "Dispute Resolved" : "Đã giải quyết",
                        hasRefund ? Tone.SUCCESS : Tone.BRAND,
                        messages.get("email.common.greeting", lang, recipientName),
                        EmailDesignTokens.escapeHtml(headline),
                        hasRefund ? (isEn ? "Refund status" : "Tiến trình hoàn tiền") : null,
                        hasRefund ? EmailDesignTokens.escapeHtml(refundInfo) : null,
                        Tone.SUCCESS,
                        rows,
                        isEn ? "Case summary" : "Chi tiết vụ việc",
                        null,
                        isEn ? "View Case & Order Details" : "Xem kết quả & Chi tiết đơn hàng",
                        link,
                        properties.getSupportPhone(),
                        properties.effectiveSupportEmail(),
                        lang
                )
        );
        return new RenderedEmail(recipient.email(), subject, sb.toString(), htmlBody);
    }

    private RenderedEmail renderPasswordChanged(
            TransactionalEmailDeliveryJpaEntity entity,
            ResolvedRecipient recipient,
            Map<String, Object> payload,
            SupportedLanguage lang
    ) {
        boolean isEn = lang == SupportedLanguage.EN;
        String recipientName = resolveRecipientName(entity.getRecipientKey(), lang);
        String subject = messages.get("email.password_changed.subject", lang);
        String headline = messages.get("email.password_changed.headline", lang);

        String changeType = payload.get("changeType") != null ? payload.get("changeType").toString() : "DIRECT";
        String methodText = "OTP".equalsIgnoreCase(changeType)
                ? messages.get("email.password_changed.otp", lang)
                : messages.get("email.password_changed.direct", lang);

        String timeStr = formatVietnamTime(payload.get("timestamp"));
        String recoveryUrl = properties.normalizedPublicBaseUrl() + "/auth/forgot-password";

        StringBuilder sb = new StringBuilder();
        sb.append(messages.get("email.common.greeting", lang, recipientName)).append("\n\n");
        sb.append(headline).append("\n\n");
        sb.append(messages.get("email.password_changed.details", lang, timeStr, methodText)).append("\n\n");
        sb.append(messages.get("email.password_changed.security_warning", lang, recoveryUrl)).append("\n\n");
        sb.append(messages.get("email.common.signature", lang));

        List<KeyValueRow> rows = List.of(
                KeyValueRow.of(isEn ? "Time (GMT+7)" : "Thời gian (GMT+7)", timeStr),
                KeyValueRow.of(isEn ? "Method" : "Phương thức", methodText)
        );

        String htmlBody = EmailTemplates.structuredInfo(
                new EmailTemplates.StructuredInfoView(
                        isEn ? "Account password changed" : "Mật khẩu tài khoản đã được thay đổi",
                        timeStr + " · " + methodText,
                        isEn ? "Security Notice" : "Bảo mật",
                        Tone.WARNING,
                        messages.get("email.common.greeting", lang, recipientName),
                        EmailDesignTokens.escapeHtml(headline),
                        isEn ? "Didn't make this change?" : "Không phải bạn thực hiện?",
                        EmailDesignTokens.escapeHtml(isEn
                                ? "If you did not request this password change, reset your password immediately or contact hotline " + properties.getSupportPhone() + "."
                                : "Nếu không phải bạn thực hiện, hãy đặt lại mật khẩu ngay lập tức hoặc liên hệ hotline " + properties.getSupportPhone() + "."),
                        Tone.DANGER,
                        rows,
                        isEn ? "Activity details" : "Chi tiết hoạt động",
                        isEn
                                ? "If you made this change, you can safely ignore this email."
                                : "Nếu bạn là người thực hiện thay đổi này, bạn có thể yên tâm bỏ qua email này.",
                        isEn ? "Recover Account Password" : "Đặt lại mật khẩu ngay",
                        recoveryUrl,
                        properties.getSupportPhone(),
                        properties.effectiveSupportEmail(),
                        lang
                )
        );
        return new RenderedEmail(recipient.email(), subject, sb.toString(), htmlBody);
    }

    private RenderedEmail renderAccountLocked(
            TransactionalEmailDeliveryJpaEntity entity,
            ResolvedRecipient recipient,
            Map<String, Object> payload,
            SupportedLanguage lang
    ) {
        boolean isEn = lang == SupportedLanguage.EN;
        String recipientName = resolveRecipientName(entity.getRecipientKey(), lang);
        String subject = messages.get("email.account_locked.subject", lang);
        String headline = messages.get("email.account_locked.headline", lang);

        String timeStr = formatVietnamTime(payload.get("timestamp"));
        String reason = payload.get("reason") != null && !payload.get("reason").toString().isBlank()
                ? payload.get("reason").toString()
                : messages.get("email.account_locked.reason_default", lang);
        String supportText = messages.get("email.account_locked.support", lang);

        StringBuilder sb = new StringBuilder();
        sb.append(messages.get("email.common.greeting", lang, recipientName)).append("\n\n");
        sb.append(headline).append("\n\n");
        sb.append(messages.get("email.account_locked.details", lang, timeStr, reason)).append("\n\n");
        sb.append(supportText).append("\n\n");
        sb.append(messages.get("email.common.signature", lang));

        List<KeyValueRow> rows = List.of(
                KeyValueRow.of(isEn ? "Locked at (GMT+7)" : "Thời gian khóa (GMT+7)", timeStr),
                KeyValueRow.of(isEn ? "Reason" : "Lý do", reason)
        );

        String htmlBody = EmailTemplates.structuredInfo(
                new EmailTemplates.StructuredInfoView(
                        isEn ? "Account temporarily locked" : "Tài khoản đã bị tạm khóa",
                        reason,
                        isEn ? "Account Locked" : "Tài khoản tạm khóa",
                        Tone.DANGER,
                        messages.get("email.common.greeting", lang, recipientName),
                        EmailDesignTokens.escapeHtml(headline),
                        isEn ? "Need assistance?" : "Hỗ trợ mở khóa",
                        EmailDesignTokens.escapeHtml(supportText),
                        Tone.WARNING,
                        rows,
                        isEn ? "Lock details" : "Thông tin chi tiết",
                        null,
                        null,
                        null,
                        properties.getSupportPhone(),
                        properties.effectiveSupportEmail(),
                        lang
                )
        );
        return new RenderedEmail(recipient.email(), subject, sb.toString(), htmlBody);
    }

    private RenderedEmail renderSettlementFinalized(
            TransactionalEmailDeliveryJpaEntity entity,
            ResolvedRecipient recipient,
            Map<String, Object> payload,
            SupportedLanguage lang
    ) {
        boolean isEn = lang == SupportedLanguage.EN;
        String settlementId = payload.get("settlementId") != null ? payload.get("settlementId").toString() : "N/A";
        String periodStart = payload.get("periodStart") != null ? payload.get("periodStart").toString() : "";
        String periodEnd = payload.get("periodEnd") != null ? payload.get("periodEnd").toString() : "";

        String grossStr = EmailDesignTokens.formatVnd(payload.get("grossAmount"), lang);
        String commissionStr = EmailDesignTokens.formatVnd(payload.get("commissionAmount"), lang);
        String compensationDeductedStr = EmailDesignTokens.formatVnd(payload.get("compensationDeductedAmount"), lang);
        String netPayableStr = EmailDesignTokens.formatVnd(payload.get("netPayableAmount"), lang);

        String subject = messages.get("email.settlement_finalized.subject", lang, settlementId);
        String ctaUrl = properties.normalizedPublicBaseUrl() + "/vendor/revenue?settlementId=" + settlementId;

        StringBuilder sb = new StringBuilder();
        sb.append(messages.get("email.settlement_finalized.headline", lang)).append("\n\n");
        sb.append(messages.get("email.settlement_finalized.details", lang,
                settlementId,
                periodStart,
                periodEnd,
                grossStr,
                commissionStr,
                compensationDeductedStr,
                netPayableStr
        )).append("\n\n");
        sb.append(messages.get("email.settlement_finalized.cta", lang, ctaUrl)).append("\n\n");
        sb.append(messages.get("email.common.signature", lang));

        String periodLabel = periodStart + (periodEnd.isBlank() ? "" : (isEn ? " to " : " đến ") + periodEnd);
        String htmlBody = EmailTemplates.settlementFinalized(
                new EmailTemplates.SettlementView(
                        subject,
                        "#" + settlementId,
                        periodLabel,
                        grossStr,
                        commissionStr,
                        compensationDeductedStr,
                        netPayableStr,
                        isEn ? "View Settlement Statement" : "Xem bảng kê đối soát doanh thu",
                        ctaUrl,
                        properties.getSupportPhone(),
                        properties.effectiveSupportEmail(),
                        lang
                )
        );
        return new RenderedEmail(recipient.email(), subject, sb.toString(), htmlBody);
    }

    private RenderedEmail renderSecurityAlert(
            TransactionalEmailDeliveryJpaEntity entity,
            ResolvedRecipient recipient,
            Map<String, Object> payload,
            SupportedLanguage lang
    ) {
        boolean isEn = lang == SupportedLanguage.EN;
        String recipientName = resolveRecipientName(entity.getRecipientKey(), lang);
        String subject = messages.get("email.security_alert.subject", lang);
        String headline = messages.get("email.security_alert.headline", lang);
        String defaultMsg = isEn
                ? "Unusual security activity was detected on your DANASEA account."
                : "Phát hiện hoạt động bảo mật mới trên tài khoản DANASEA của bạn.";
        String message = payload.get("message") != null && !payload.get("message").toString().isBlank()
                ? payload.get("message").toString()
                : defaultMsg;
        String recoveryUrl = properties.normalizedPublicBaseUrl() + "/auth/forgot-password";

        StringBuilder sb = new StringBuilder();
        sb.append(messages.get("email.common.greeting", lang, recipientName)).append("\n\n");
        sb.append(message).append("\n\n");
        sb.append(messages.get("email.common.signature", lang));

        String htmlBody = EmailTemplates.structuredInfo(
                new EmailTemplates.StructuredInfoView(
                        isEn ? "Account security alert" : "Cảnh báo bảo mật tài khoản",
                        message,
                        isEn ? "Security Alert" : "Cảnh báo bảo mật",
                        Tone.WARNING,
                        messages.get("email.common.greeting", lang, recipientName),
                        EmailDesignTokens.escapeHtml(headline),
                        isEn ? "Details" : "Thông tin cảnh báo",
                        EmailDesignTokens.escapeHtml(message),
                        Tone.WARNING,
                        List.of(),
                        null,
                        null,
                        isEn ? "Review Account Security" : "Kiểm tra bảo mật tài khoản",
                        recoveryUrl,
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
        try {
            OffsetDateTime odt = OffsetDateTime.parse(timestampObj.toString());
            return odt.atZoneSameInstant(VN_ZONE).format(VN_TIME_FMT);
        } catch (Exception e) {
            return timestampObj.toString();
        }
    }

    private String resolveRecipientName(String recipientKey, SupportedLanguage lang) {
        String fallback = lang == SupportedLanguage.EN ? "Valued Customer" : "Quý khách";
        if (recipientKey == null || !recipientKey.startsWith("USER:")) {
            return fallback;
        }
        try {
            UUID userId = UUID.fromString(recipientKey.substring("USER:".length()));
            return userRepository.findById(userId)
                    .map(u -> (u.getFullName() != null && !u.getFullName().isBlank()) ? u.getFullName() : fallback)
                    .orElse(fallback);
        } catch (Exception e) {
            return fallback;
        }
    }
}
