package com.danasea.backend.security.authentication.infrastructure.messaging;

import java.io.UnsupportedEncodingException;
import java.nio.charset.StandardCharsets;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.AmqpRejectAndDontRequeueException;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.mail.autoconfigure.MailProperties;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Component;

import com.danasea.backend.configs.RabbitMQConfig;
import com.danasea.backend.modules.communication.infrastructure.email.EmailInlineAssetHelper;
import com.danasea.backend.modules.communication.infrastructure.email.TransactionalEmailProperties;
import com.danasea.backend.modules.communication.infrastructure.email.design.EmailDesignTokens;
import com.danasea.backend.modules.communication.infrastructure.email.design.EmailTemplates;
import com.danasea.backend.security.authentication.domain.events.PasswordResetRequestedEvent;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;

import jakarta.mail.MessagingException;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import lombok.RequiredArgsConstructor;

@Component
@RequiredArgsConstructor
public class PasswordResetEmailConsumer {

    private static final Logger log = LoggerFactory.getLogger(PasswordResetEmailConsumer.class);

    private final JavaMailSender mailSender;
    private final MailProperties mailProperties;

    @Autowired
    private LocalizedMessageService messages = LocalizedMessageService.standalone();

    @Autowired(required = false)
    private TransactionalEmailProperties emailProperties;

    @RabbitListener(queues = RabbitMQConfig.NOTIFICATION_PASSWORD_RESET_EMAIL_QUEUE)
    public void handlePasswordResetRequestedEvent(PasswordResetRequestedEvent event) {
        log.info("Received PasswordResetRequestedEvent for email: {}", event.email());
        if (mailProperties == null || mailProperties.getUsername() == null || mailProperties.getUsername().isBlank()) {
            log.error("Cannot send password reset email to {}: spring.mail.username is not configured", event.email());
            throw new AmqpRejectAndDontRequeueException("spring.mail.username is not configured");
        }
        try {
            SupportedLanguage language = SupportedLanguage.fromTag(event.locale()).orElse(SupportedLanguage.VI);
            boolean isEn = language == SupportedLanguage.EN;
            String subject = messages.get("email.password_reset.subject", language);
            String textBody = messages.get("email.password_reset.body", language, event.otpCode());

            String supportPhone = emailProperties != null ? emailProperties.getSupportPhone() : EmailDesignTokens.DEFAULT_SUPPORT_PHONE;
            String supportEmail = emailProperties != null ? emailProperties.effectiveSupportEmail() : EmailDesignTokens.DEFAULT_SUPPORT_EMAIL;
            String senderName = emailProperties != null ? emailProperties.effectiveSenderName() : EmailDesignTokens.BRAND_NAME;

            MimeMessage mimeMessage = mailSender.createMimeMessage();
            if (mimeMessage != null) {
                String htmlBody = EmailTemplates.otpVerification(
                        isEn ? "Reset your password" : "Đặt lại mật khẩu tài khoản",
                        isEn ? "Password Reset" : "Đặt lại mật khẩu",
                        isEn
                                ? "Use the verification code below to reset the password for your <strong>DANASEA</strong> account."
                                : "Sử dụng mã xác thực dưới đây để đặt lại mật khẩu cho tài khoản <strong>DANASEA</strong> của bạn.",
                        event.otpCode(),
                        15,
                        isEn
                                ? "If you did not request a password reset, you can safely ignore this email."
                                : "Nếu bạn không yêu cầu đặt lại mật khẩu, vui lòng bỏ qua email này.",
                        supportPhone,
                        supportEmail,
                        language
                );
                MimeMessageHelper helper = new MimeMessageHelper(mimeMessage, true, StandardCharsets.UTF_8.name());
                applyFromHeader(helper, mailProperties.getUsername().trim(), senderName);
                helper.setTo(event.email());
                helper.setSubject(subject);
                helper.setText(textBody, htmlBody);
                EmailInlineAssetHelper.attachInlineAssets(helper, htmlBody);
                mailSender.send(mimeMessage);
            } else {
                SimpleMailMessage message = new SimpleMailMessage();
                message.setFrom(mailProperties.getUsername().trim());
                message.setTo(event.email());
                message.setSubject(subject);
                message.setText(textBody);
                mailSender.send(message);
            }

            log.info("Password reset OTP email sent successfully to: {}", event.email());
        } catch (MailException | MessagingException e) {
            log.error("Password reset OTP email send failed for: {}", event.email(), e);
            throw new AmqpRejectAndDontRequeueException("Password reset OTP email send failed", e);
        }
    }

    private static void applyFromHeader(MimeMessageHelper helper, String fromEmail, String senderName) throws MessagingException {
        try {
            helper.setFrom(new InternetAddress(fromEmail, senderName, StandardCharsets.UTF_8.name()));
        } catch (UnsupportedEncodingException e) {
            helper.setFrom(fromEmail);
        }
    }
}
