package com.danasea.backend.modules.communication.infrastructure.email.renderers;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.stereotype.Component;

import com.danasea.backend.modules.account.infrastructure.persistence.repositories.JpaUserRepository;
import com.danasea.backend.modules.communication.application.email.RenderedEmail;
import com.danasea.backend.modules.communication.application.email.ResolvedRecipient;
import com.danasea.backend.modules.communication.application.email.TransactionalEmailRenderer;
import com.danasea.backend.modules.communication.domain.exceptions.SupersededEmailException;
import com.danasea.backend.modules.communication.domain.models.EmailDeliveryMode;
import com.danasea.backend.modules.communication.domain.models.EmailDeliveryStatus;
import com.danasea.backend.modules.communication.domain.models.TransactionalEmailFamily;
import com.danasea.backend.modules.communication.domain.models.TransactionalEmailType;
import com.danasea.backend.modules.communication.infrastructure.email.TransactionalEmailProperties;
import com.danasea.backend.modules.communication.infrastructure.email.design.EmailComponents.KeyValueRow;
import com.danasea.backend.modules.communication.infrastructure.email.design.EmailDesignTokens;
import com.danasea.backend.modules.communication.infrastructure.email.design.EmailDesignTokens.Tone;
import com.danasea.backend.modules.communication.infrastructure.email.design.EmailTemplates;
import com.danasea.backend.modules.communication.infrastructure.email.entities.TransactionalEmailDeliveryJpaEntity;
import com.danasea.backend.modules.communication.infrastructure.email.repositories.JpaTransactionalEmailDeliveryRepository;
import com.danasea.backend.modules.order.domain.models.DiscountType;
import com.danasea.backend.modules.order.domain.models.RefundStatus;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.DiscountCodeJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.RefundJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaDiscountCodeRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaRefundRepository;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import java.time.format.DateTimeFormatter;

@Slf4j
@Component
@RequiredArgsConstructor
public class RefundVoucherEmailRenderer implements TransactionalEmailRenderer {

    private final JpaRefundRepository refundRepository;
    private final JpaDiscountCodeRepository discountCodeRepository;
    private final JpaTransactionalEmailDeliveryRepository deliveryRepository;
    private final JpaUserRepository userRepository;
    private final TransactionalEmailProperties properties;
    private final LocalizedMessageService messages;
    private final ObjectMapper objectMapper;

    public boolean supports(TransactionalEmailType type) {
        return type == TransactionalEmailType.REFUND_REQUESTED
                || type == TransactionalEmailType.REFUND_PROCESSED
                || type == TransactionalEmailType.REFUND_NEEDS_ATTENTION
                || type == TransactionalEmailType.PERSONAL_VOUCHER_ISSUED;
    }

    @Override
    public RenderedEmail render(TransactionalEmailDeliveryJpaEntity entity, ResolvedRecipient recipient) {
        SupportedLanguage lang = SupportedLanguage.fromTag(recipient.locale()).orElse(SupportedLanguage.VI);
        Map<String, Object> payload = parsePayload(entity.getPayload());

        return switch (entity.getType()) {
            case REFUND_REQUESTED -> renderRefundRequested(entity, recipient, payload, lang);
            case REFUND_PROCESSED -> renderRefundProcessed(entity, recipient, payload, lang);
            case REFUND_NEEDS_ATTENTION -> renderRefundNeedsAttention(entity, recipient, payload, lang);
            case PERSONAL_VOUCHER_ISSUED -> renderPersonalVoucherIssued(entity, recipient, payload, lang);
            default -> throw new IllegalArgumentException("Unsupported email type: " + entity.getType());
        };
    }

    private RenderedEmail renderRefundRequested(
            TransactionalEmailDeliveryJpaEntity entity,
            ResolvedRecipient recipient,
            Map<String, Object> payload,
            SupportedLanguage lang
    ) {
        String refundIdStr = payload.get("refundId") != null ? payload.get("refundId").toString() : null;
        UUID refundId = parseUuid(refundIdStr);

        if (refundId != null) {
            RefundJpaEntity refund = refundRepository.findById(refundId).orElse(null);
            if (refund != null) {
                if (refund.getStatus() == RefundStatus.PROCESSED) {
                    throw new SupersededEmailException("SUPERSEDED_BY_REFUND_PROCESSED",
                            "Refund " + refundId + " has already transitioned to PROCESSED.");
                }
                if (refund.getStatus() == RefundStatus.FAILED) {
                    throw new SupersededEmailException("SUPERSEDED_BY_REFUND_FAILED",
                            "Refund " + refundId + " has already failed.");
                }
            }
        }

        boolean disruptionEnabled = properties.isFamilyEnabled(TransactionalEmailFamily.DISRUPTION)
                && properties.getDeliveryMode() != EmailDeliveryMode.OFF;

        if (disruptionEnabled && entity.getRecipientKey() != null) {
            String subOrderIdStr = payload.get("subOrderId") != null ? payload.get("subOrderId").toString() : null;
            var deliveries = deliveryRepository.findByTypeAndRecipientKey(
                    TransactionalEmailType.TRIP_CANCELLED,
                    entity.getRecipientKey()
            );
            boolean coveredInCancellation = deliveries.stream()
                    .filter(d -> d.getStatus() != EmailDeliveryStatus.SKIPPED)
                    .anyMatch(d -> {
                        String pStr = d.getPayload();
                        if (pStr == null) return false;
                        if (refundIdStr != null && pStr.contains(refundIdStr)) return true;
                        return subOrderIdStr != null && pStr.contains(subOrderIdStr);
                    });

            if (coveredInCancellation) {
                throw new SupersededEmailException("SUPERSEDED_BY_TRIP_CANCELLED",
                        "Refund " + refundIdStr + " is already covered in a cancellation email.");
            }
        }

        boolean casesEnabled = properties.isFamilyEnabled(TransactionalEmailFamily.CASES)
                && properties.getDeliveryMode() != EmailDeliveryMode.OFF;

        if (casesEnabled && entity.getRecipientKey() != null) {
            String subOrderIdStr = payload.get("subOrderId") != null ? payload.get("subOrderId").toString() : null;
            var deliveries = deliveryRepository.findByTypeAndRecipientKey(
                    TransactionalEmailType.DISPUTE_RESOLVED,
                    entity.getRecipientKey()
            );
            boolean coveredInDispute = deliveries.stream()
                    .filter(d -> d.getStatus() != EmailDeliveryStatus.SKIPPED)
                    .anyMatch(d -> {
                        String pStr = d.getPayload();
                        if (pStr == null) return false;
                        if (refundIdStr != null && pStr.contains(refundIdStr)) return true;
                        return subOrderIdStr != null && pStr.contains(subOrderIdStr);
                    });

            if (coveredInDispute) {
                throw new SupersededEmailException("SUPERSEDED_BY_DISPUTE_RESOLUTION",
                        "Refund " + refundIdStr + " is already covered in a dispute resolution email.");
            }
        }

        boolean isEn = lang == SupportedLanguage.EN;
        String recipientName = resolveRecipientName(entity.getRecipientKey(), lang);
        String amountStr = EmailDesignTokens.formatVnd(payload.get("amount"), lang);
        String refDisplay = refundIdStr != null ? "#" + refundIdStr : "N/A";

        String subject = messages.get("email.refund_requested.subject", lang);
        String headline = messages.get("email.refund_requested.headline", lang);
        String ctaUrl = properties.normalizedPublicBaseUrl() + "/profile/orders";

        StringBuilder sb = new StringBuilder();
        sb.append(messages.get("email.common.greeting", lang, recipientName)).append("\n\n");
        sb.append(headline).append("\n\n");
        sb.append(messages.get("email.refund_requested.details", lang, amountStr, refundIdStr != null ? refundIdStr : "N/A")).append("\n\n");
        sb.append(messages.get("email.refund_requested.cta", lang, ctaUrl)).append("\n\n");
        sb.append(messages.get("email.common.signature", lang));

        String htmlBody = EmailTemplates.refundStatus(
                new EmailTemplates.RefundStatusView(
                        subject,
                        isEn ? "Refund Processing" : "Đang xử lý hoàn tiền",
                        Tone.WARNING,
                        recipientName,
                        headline,
                        null,
                        amountStr,
                        refDisplay,
                        isEn ? "Processing" : "Đang xử lý",
                        isEn ? "Track Refund Status" : "Theo dõi trạng thái hoàn tiền",
                        ctaUrl,
                        properties.getSupportPhone(),
                        properties.effectiveSupportEmail(),
                        lang
                )
        );
        return new RenderedEmail(recipient.email(), subject, sb.toString(), htmlBody);
    }

    private RenderedEmail renderRefundProcessed(
            TransactionalEmailDeliveryJpaEntity entity,
            ResolvedRecipient recipient,
            Map<String, Object> payload,
            SupportedLanguage lang
    ) {
        boolean isEn = lang == SupportedLanguage.EN;
        String recipientName = resolveRecipientName(entity.getRecipientKey(), lang);
        String refundIdStr = payload.get("refundId") != null ? payload.get("refundId").toString() : null;
        String amountStr = EmailDesignTokens.formatVnd(payload.get("amount"), lang);
        String refDisplay = refundIdStr != null ? "#" + refundIdStr : "N/A";

        String subject = messages.get("email.refund_processed.subject", lang);
        String headline = messages.get("email.refund_processed.headline", lang);
        String disclaimer = messages.get("email.refund_processed.gateway_disclaimer", lang);
        String ctaUrl = properties.normalizedPublicBaseUrl() + "/profile/orders";

        StringBuilder sb = new StringBuilder();
        sb.append(messages.get("email.common.greeting", lang, recipientName)).append("\n\n");
        sb.append(headline).append("\n\n");
        sb.append(disclaimer).append("\n\n");
        sb.append(messages.get("email.refund_processed.details", lang, amountStr, refundIdStr != null ? refundIdStr : "N/A")).append("\n\n");
        sb.append(messages.get("email.refund_processed.cta", lang, ctaUrl)).append("\n\n");
        sb.append(messages.get("email.common.signature", lang));

        String htmlBody = EmailTemplates.refundStatus(
                new EmailTemplates.RefundStatusView(
                        subject,
                        isEn ? "Refund Processed" : "Hoàn tiền thành công",
                        Tone.SUCCESS,
                        recipientName,
                        headline,
                        disclaimer,
                        amountStr,
                        refDisplay,
                        isEn ? "Processed by payment gateway" : "Cổng thanh toán đã xử lý",
                        isEn ? "View Refund Details" : "Xem chi tiết giao dịch hoàn",
                        ctaUrl,
                        properties.getSupportPhone(),
                        properties.effectiveSupportEmail(),
                        lang
                )
        );
        return new RenderedEmail(recipient.email(), subject, sb.toString(), htmlBody);
    }

    private RenderedEmail renderRefundNeedsAttention(
            TransactionalEmailDeliveryJpaEntity entity,
            ResolvedRecipient recipient,
            Map<String, Object> payload,
            SupportedLanguage lang
    ) {
        String refundIdStr = payload.get("refundId") != null ? payload.get("refundId").toString() : null;
        UUID refundId = parseUuid(refundIdStr);

        if (entity.getBusinessKey() != null && entity.getBusinessKey().endsWith(":overdue")) {
            if (refundId != null) {
                var refundOpt = refundRepository.findById(refundId);
                if (refundOpt.isEmpty() || refundOpt.get().getStatus() != RefundStatus.PENDING) {
                    throw new SupersededEmailException("REFUND_NO_LONGER_PENDING",
                            "Refund " + refundId + " is no longer in PENDING status.");
                }
            }
        }

        boolean isEn = lang == SupportedLanguage.EN;
        String reason = payload.get("reason") != null ? payload.get("reason").toString() : "ATTENTION_REQUIRED";
        String lastError = payload.get("lastError") != null ? payload.get("lastError").toString() : "N/A";
        String amountStr = EmailDesignTokens.formatVnd(payload.get("amount"), lang);
        String refDisplay = refundIdStr != null ? "#" + refundIdStr : "N/A";

        String subject = messages.get("email.refund_needs_attention.subject", lang, reason);
        String headline = messages.get("email.refund_needs_attention.headline", lang, reason);
        String ctaUrl = properties.normalizedPublicBaseUrl() + "/admin/orders";

        StringBuilder sb = new StringBuilder();
        sb.append(headline).append("\n\n");
        sb.append(messages.get("email.refund_needs_attention.details", lang,
                refundIdStr != null ? refundIdStr : "N/A",
                amountStr,
                reason,
                lastError
        )).append("\n\n");
        sb.append(messages.get("email.refund_needs_attention.cta", lang, ctaUrl)).append("\n\n");
        sb.append(messages.get("email.common.signature", lang));

        List<KeyValueRow> rows = new ArrayList<>();
        rows.add(KeyValueRow.mono(isEn ? "Refund ID" : "Mã hoàn tiền", refDisplay));
        rows.add(KeyValueRow.bold(isEn ? "Amount" : "Số tiền", amountStr));
        rows.add(KeyValueRow.of(isEn ? "Alert reason" : "Lý do cảnh báo", reason));
        rows.add(KeyValueRow.of(isEn ? "Error / status" : "Lỗi / Trạng thái", lastError));

        String htmlBody = EmailTemplates.structuredInfo(
                new EmailTemplates.StructuredInfoView(
                        isEn ? "Refund requires manual attention" : "Yêu cầu hoàn tiền cần xử lý",
                        reason + " · " + amountStr,
                        isEn ? "Ops · Finance" : "Vận hành · Tài chính",
                        Tone.DANGER,
                        null,
                        EmailDesignTokens.escapeHtml(headline),
                        isEn ? "Manual intervention needed" : "Cần kiểm tra thủ công",
                        EmailDesignTokens.escapeHtml(lastError),
                        Tone.DANGER,
                        rows,
                        isEn ? "Refund details" : "Thông tin giao dịch",
                        null,
                        isEn ? "Open Admin Orders" : "Mở trang Quản trị Đơn hàng",
                        ctaUrl,
                        properties.getSupportPhone(),
                        properties.effectiveSupportEmail(),
                        lang
                )
        );
        return new RenderedEmail(recipient.email(), subject, sb.toString(), htmlBody);
    }

    private RenderedEmail renderPersonalVoucherIssued(
            TransactionalEmailDeliveryJpaEntity entity,
            ResolvedRecipient recipient,
            Map<String, Object> payload,
            SupportedLanguage lang
    ) {
        boolean isEn = lang == SupportedLanguage.EN;
        String recipientName = resolveRecipientName(entity.getRecipientKey(), lang);
        String voucherIdStr = payload.get("voucherId") != null ? payload.get("voucherId").toString() : null;
        UUID voucherId = parseUuid(voucherIdStr);

        String code = payload.get("code") != null ? payload.get("code").toString() : "DANASEA-VOUCHER";
        String discountValueStr = "";
        String minOrderStr = "";
        String validToStr = "";

        if (voucherId != null) {
            DiscountCodeJpaEntity voucher = discountCodeRepository.findById(voucherId).orElse(null);
            if (voucher != null) {
                code = voucher.getCode();
                if (voucher.getDiscountType() == DiscountType.PERCENTAGE) {
                    discountValueStr = voucher.getDiscountValue() + "%";
                } else {
                    discountValueStr = EmailDesignTokens.formatVnd(voucher.getDiscountValue(), lang);
                }
                minOrderStr = voucher.getMinOrderAmount() != null && voucher.getMinOrderAmount().signum() > 0
                        ? EmailDesignTokens.formatVnd(voucher.getMinOrderAmount(), lang)
                        : "0 VND";
                if (voucher.getValidTo() != null) {
                    validToStr = voucher.getValidTo().format(DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm"));
                }
            }
        }

        if (discountValueStr.isBlank()) {
            Object rawDiscount = payload.get("discountValue");
            if (rawDiscount != null && rawDiscount.toString().endsWith("%")) {
                discountValueStr = rawDiscount.toString();
            } else {
                discountValueStr = EmailDesignTokens.formatVnd(rawDiscount, lang);
            }
        }
        if (minOrderStr.isBlank()) {
            minOrderStr = "0 VND";
        }
        if (validToStr.isBlank()) {
            validToStr = isEn ? "30 days from receipt" : "30 ngày kể từ ngày nhận";
        }

        String subject = messages.get("email.personal_voucher.subject", lang, code);
        String ctaUrl = properties.normalizedPublicBaseUrl() + "/profile/vouchers";
        StringBuilder sb = new StringBuilder();
        sb.append(messages.get("email.common.greeting", lang, recipientName)).append("\n\n");
        sb.append(messages.get("email.personal_voucher.headline", lang)).append("\n\n");
        sb.append(messages.get("email.personal_voucher.details", lang, code, discountValueStr, minOrderStr, validToStr)).append("\n\n");
        sb.append(messages.get("email.personal_voucher.cta", lang, ctaUrl)).append("\n\n");
        sb.append(messages.get("email.common.signature", lang));

        String htmlBody = EmailTemplates.personalVoucher(
                subject,
                recipientName,
                code,
                discountValueStr,
                minOrderStr,
                validToStr,
                ctaUrl,
                properties.getSupportPhone(),
                properties.effectiveSupportEmail(),
                lang
        );
        return new RenderedEmail(recipient.email(), subject, sb.toString(), htmlBody);
    }

    private String resolveRecipientName(String recipientKey, SupportedLanguage lang) {
        String fallback = lang == SupportedLanguage.EN ? "Valued Customer" : "Quý khách";
        if (recipientKey != null && recipientKey.startsWith("USER:")) {
            try {
                UUID uid = UUID.fromString(recipientKey.substring(5));
                var uOpt = userRepository.findById(uid);
                if (uOpt.isPresent() && uOpt.get().getFullName() != null && !uOpt.get().getFullName().isBlank()) {
                    return uOpt.get().getFullName();
                }
            } catch (Exception ignored) {}
        }
        return fallback;
    }

    private Map<String, Object> parsePayload(String json) {
        if (json == null || json.isBlank()) {
            return Map.of();
        }
        try {
            return objectMapper.readValue(json, new TypeReference<Map<String, Object>>() {});
        } catch (Exception e) {
            log.warn("Failed to parse transactional email payload JSON: {}", json, e);
            return Map.of();
        }
    }

    private UUID parseUuid(String str) {
        if (str == null || str.isBlank()) return null;
        try {
            return UUID.fromString(str.trim());
        } catch (Exception e) {
            return null;
        }
    }
}
