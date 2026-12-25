package com.danasea.backend.modules.communication.infrastructure.messaging;

import java.io.UnsupportedEncodingException;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.util.List;

import org.springframework.amqp.AmqpRejectAndDontRequeueException;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Component;

import com.danasea.backend.configs.RabbitMQConfig;
import com.danasea.backend.modules.communication.domain.events.NotificationEmailEvent;
import com.danasea.backend.modules.communication.domain.models.NotificationStatus;
import com.danasea.backend.modules.communication.infrastructure.email.EmailInlineAssetHelper;
import com.danasea.backend.modules.communication.infrastructure.email.TransactionalEmailProperties;
import com.danasea.backend.modules.communication.infrastructure.email.design.EmailDesignTokens;
import com.danasea.backend.modules.communication.infrastructure.email.design.EmailDesignTokens.Tone;
import com.danasea.backend.modules.communication.infrastructure.email.design.EmailTemplates;
import com.danasea.backend.modules.communication.infrastructure.persistence.repositories.JpaNotificationRepository;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;

import jakarta.mail.MessagingException;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;

@Slf4j
@Component
@RequiredArgsConstructor
public class NotificationEmailConsumer {

    private final JavaMailSender mailSender;
    private final JpaNotificationRepository notificationRepository;

    @Autowired
    private LocalizedMessageService messages = LocalizedMessageService.standalone();

    @Autowired(required = false)
    private TransactionalEmailProperties emailProperties;

    @Value("${spring.mail.username:noreply@danasea.vn}")
    private String fromEmail = "noreply@danasea.vn";

    @RabbitListener(queues = RabbitMQConfig.NOTIFICATION_EMAIL_QUEUE)
    public void handleNotificationEmail(NotificationEmailEvent event) {
        log.info("Processing NotificationEmailEvent for: {} (Subject: {})", event.toEmail(), event.subject());
        try {
            SupportedLanguage language = SupportedLanguage.fromTag(event.locale()).orElse(SupportedLanguage.VI);
            boolean isEn = language == SupportedLanguage.EN;
            String rawSubject = event.subject() != null ? event.subject().trim() : (isEn ? "Notification" : "Thông báo");
            String subject = rawSubject.startsWith("[DANASEA]") ? rawSubject : "[DANASEA] " + rawSubject;
            String textBody = event.content() + "\n\n---\n" + messages.get("email.brand.footer", language);

            String supportPhone = emailProperties != null ? emailProperties.getSupportPhone() : EmailDesignTokens.DEFAULT_SUPPORT_PHONE;
            String supportEmail = emailProperties != null ? emailProperties.effectiveSupportEmail() : EmailDesignTokens.DEFAULT_SUPPORT_EMAIL;
            String senderName = emailProperties != null ? emailProperties.effectiveSenderName() : EmailDesignTokens.BRAND_NAME;
            String baseUrl = emailProperties != null ? emailProperties.normalizedPublicBaseUrl() : "https://danasea.tailfc3563.ts.net";

            MimeMessage mimeMessage = mailSender.createMimeMessage();
            if (mimeMessage != null) {
                String contentHtml = EmailDesignTokens.escapeHtml(event.content()).replace("\r\n", "\n").replace("\n", "<br/>");
                String htmlBody = EmailTemplates.structuredInfo(
                        new EmailTemplates.StructuredInfoView(
                                rawSubject,
                                event.content(),
                                isEn ? "Notification" : "Thông báo",
                                Tone.BRAND,
                                null,
                                contentHtml,
                                null,
                                null,
                                null,
                                List.of(),
                                null,
                                null,
                                isEn ? "Open DANASEA" : "Xem trên DANASEA",
                                baseUrl,
                                supportPhone,
                                supportEmail,
                                language
                        )
                );
                MimeMessageHelper helper = new MimeMessageHelper(mimeMessage, true, StandardCharsets.UTF_8.name());
                String resolvedFrom = (fromEmail == null || fromEmail.isBlank()) ? "noreply@danasea.vn" : fromEmail.trim();
                try {
                    helper.setFrom(new InternetAddress(resolvedFrom, senderName, StandardCharsets.UTF_8.name()));
                } catch (UnsupportedEncodingException e) {
                    helper.setFrom(resolvedFrom);
                }
                helper.setTo(event.toEmail());
                helper.setSubject(subject);
                helper.setText(textBody, htmlBody);
                EmailInlineAssetHelper.attachInlineAssets(helper, htmlBody);
                mailSender.send(mimeMessage);
            } else {
                SimpleMailMessage message = new SimpleMailMessage();
                message.setFrom(fromEmail);
                message.setTo(event.toEmail());
                message.setSubject(subject);
                message.setText(textBody);
                mailSender.send(message);
            }

            log.info("Successfully sent notification email to: {}", event.toEmail());

            if (event.notificationId() != null) {
                notificationRepository.findById(event.notificationId()).ifPresent(entity -> {
                    entity.setStatus(NotificationStatus.SENT);
                    entity.setSentAt(OffsetDateTime.now());
                    notificationRepository.save(entity);
                });
            }
        } catch (Exception e) {
            log.error("Failed to send notification email to: {}", event.toEmail(), e);
            if (event.notificationId() != null) {
                notificationRepository.findById(event.notificationId()).ifPresent(entity -> {
                    entity.setStatus(NotificationStatus.FAILED);
                    notificationRepository.save(entity);
                });
            }
            throw new AmqpRejectAndDontRequeueException("Notification email send failed", e);
        }
    }
}
