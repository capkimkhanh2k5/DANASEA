package com.danasea.backend.modules.communication.infrastructure.email;

import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Primary;
import org.springframework.stereotype.Component;

import com.danasea.backend.modules.communication.application.email.RenderedEmail;
import com.danasea.backend.modules.communication.application.email.ResolvedRecipient;
import com.danasea.backend.modules.communication.application.email.TransactionalEmailRenderer;
import com.danasea.backend.modules.communication.infrastructure.email.design.EmailComponents.KeyValueRow;
import com.danasea.backend.modules.communication.infrastructure.email.design.EmailDesignTokens;
import com.danasea.backend.modules.communication.infrastructure.email.design.EmailDesignTokens.Tone;
import com.danasea.backend.modules.communication.infrastructure.email.design.EmailTemplates;
import com.danasea.backend.modules.communication.infrastructure.email.entities.TransactionalEmailDeliveryJpaEntity;
import com.danasea.backend.modules.communication.infrastructure.email.renderers.BookingEmailRenderer;
import com.danasea.backend.modules.communication.infrastructure.email.renderers.CaseAndAccountEmailRenderer;
import com.danasea.backend.modules.communication.infrastructure.email.renderers.OpsAlertEmailRenderer;
import com.danasea.backend.modules.communication.infrastructure.email.renderers.RefundVoucherEmailRenderer;
import com.danasea.backend.modules.communication.infrastructure.email.renderers.TripChangeEmailRenderer;
import com.danasea.backend.modules.communication.infrastructure.email.renderers.TripReminderEmailRenderer;
import com.danasea.backend.modules.communication.infrastructure.email.renderers.TripReviewEmailRenderer;
import com.danasea.backend.shared.i18n.SupportedLanguage;

@Primary
@Component
public class DefaultTransactionalEmailRenderer implements TransactionalEmailRenderer {

    private final BookingEmailRenderer bookingEmailRenderer;
    private final TripReminderEmailRenderer tripReminderEmailRenderer;
    private final TripChangeEmailRenderer tripChangeEmailRenderer;
    private final RefundVoucherEmailRenderer refundVoucherEmailRenderer;
    private final CaseAndAccountEmailRenderer caseAndAccountEmailRenderer;
    private final TripReviewEmailRenderer tripReviewEmailRenderer;
    private final OpsAlertEmailRenderer opsAlertEmailRenderer;

    @Autowired(required = false)
    private TransactionalEmailProperties properties;

    public DefaultTransactionalEmailRenderer(
            @Autowired(required = false) BookingEmailRenderer bookingEmailRenderer,
            @Autowired(required = false) TripReminderEmailRenderer tripReminderEmailRenderer,
            @Autowired(required = false) TripChangeEmailRenderer tripChangeEmailRenderer,
            @Autowired(required = false) RefundVoucherEmailRenderer refundVoucherEmailRenderer,
            @Autowired(required = false) CaseAndAccountEmailRenderer caseAndAccountEmailRenderer,
            @Autowired(required = false) TripReviewEmailRenderer tripReviewEmailRenderer,
            @Autowired(required = false) OpsAlertEmailRenderer opsAlertEmailRenderer
    ) {
        this.bookingEmailRenderer = bookingEmailRenderer;
        this.tripReminderEmailRenderer = tripReminderEmailRenderer;
        this.tripChangeEmailRenderer = tripChangeEmailRenderer;
        this.refundVoucherEmailRenderer = refundVoucherEmailRenderer;
        this.caseAndAccountEmailRenderer = caseAndAccountEmailRenderer;
        this.tripReviewEmailRenderer = tripReviewEmailRenderer;
        this.opsAlertEmailRenderer = opsAlertEmailRenderer;
    }

    @Override
    public RenderedEmail render(TransactionalEmailDeliveryJpaEntity entity, ResolvedRecipient recipient) {
        if (bookingEmailRenderer != null && bookingEmailRenderer.supports(entity.getType())) {
            return bookingEmailRenderer.render(entity, recipient);
        }
        if (tripReminderEmailRenderer != null && tripReminderEmailRenderer.supports(entity.getType())) {
            return tripReminderEmailRenderer.render(entity, recipient);
        }
        if (tripChangeEmailRenderer != null && tripChangeEmailRenderer.supports(entity.getType())) {
            return tripChangeEmailRenderer.render(entity, recipient);
        }
        if (refundVoucherEmailRenderer != null && refundVoucherEmailRenderer.supports(entity.getType())) {
            return refundVoucherEmailRenderer.render(entity, recipient);
        }
        if (caseAndAccountEmailRenderer != null && caseAndAccountEmailRenderer.supports(entity.getType())) {
            return caseAndAccountEmailRenderer.render(entity, recipient);
        }
        if (tripReviewEmailRenderer != null && tripReviewEmailRenderer.supports(entity.getType())) {
            return tripReviewEmailRenderer.render(entity, recipient);
        }
        if (opsAlertEmailRenderer != null && opsAlertEmailRenderer.supports(entity.getType())) {
            return opsAlertEmailRenderer.render(entity, recipient);
        }

        SupportedLanguage lang = SupportedLanguage.fromTag(recipient.locale()).orElse(SupportedLanguage.VI);
        boolean isEn = lang == SupportedLanguage.EN;
        String supportPhone = properties != null ? properties.getSupportPhone() : EmailDesignTokens.DEFAULT_SUPPORT_PHONE;
        String supportEmail = properties != null ? properties.effectiveSupportEmail() : EmailDesignTokens.DEFAULT_SUPPORT_EMAIL;
        String baseUrl = properties != null ? properties.normalizedPublicBaseUrl() : "https://danasea.tailfc3563.ts.net";

        String subject = isEn
                ? "[DANASEA] Notification: " + entity.getType().name()
                : "[DANASEA] Thông báo từ hệ thống: " + entity.getType().name();
        String text = isEn
                ? "Hello,\n\nYou have a new notification from DANASEA regarding reference: " + entity.getBusinessKey()
                        + "\nType: " + entity.getType().name()
                        + "\nTime: " + entity.getOccurredAt()
                        + "\n\nBest regards,\nThe DANASEA Team"
                : "Xin chào,\n\nBạn có thông báo mới từ DANASEA về giao dịch: " + entity.getBusinessKey()
                        + "\nLoại thông báo: " + entity.getType().name()
                        + "\nThời gian: " + entity.getOccurredAt()
                        + "\n\nTrân trọng,\nĐội ngũ DANASEA";

        String html = EmailTemplates.structuredInfo(
                new EmailTemplates.StructuredInfoView(
                        isEn ? "System notification" : "Thông báo từ hệ thống",
                        entity.getBusinessKey(),
                        isEn ? "Notification" : "Thông báo",
                        Tone.BRAND,
                        isEn ? "Hello," : "Xin chào,",
                        isEn
                                ? "You have a new update from DANASEA regarding the reference below."
                                : "Bạn có thông báo cập nhật mới từ hệ thống DANASEA.",
                        null,
                        null,
                        null,
                        List.of(
                                KeyValueRow.mono(isEn ? "Reference" : "Mã giao dịch", String.valueOf(entity.getBusinessKey())),
                                KeyValueRow.of(isEn ? "Type" : "Phân loại", entity.getType().name()),
                                KeyValueRow.of(isEn ? "Time" : "Thời gian", String.valueOf(entity.getOccurredAt()))
                        ),
                        isEn ? "Notification details" : "Chi tiết thông báo",
                        null,
                        isEn ? "Open DANASEA" : "Truy cập DANASEA",
                        baseUrl,
                        supportPhone,
                        supportEmail,
                        lang
                )
        );

        return RenderedEmail.builder()
                .to(recipient.email())
                .subject(subject)
                .textBody(text)
                .htmlBody(html)
                .build();
    }
}
