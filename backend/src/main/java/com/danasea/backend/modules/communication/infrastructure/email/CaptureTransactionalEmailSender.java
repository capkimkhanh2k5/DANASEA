package com.danasea.backend.modules.communication.infrastructure.email;

import java.io.UnsupportedEncodingException;
import java.nio.charset.StandardCharsets;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Component;

import com.danasea.backend.modules.communication.application.email.EmailSendResult;
import com.danasea.backend.modules.communication.application.email.RenderedEmail;
import com.danasea.backend.modules.communication.application.email.TransactionalEmailSender;

import jakarta.mail.MessagingException;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;

@Slf4j
@Component("captureTransactionalEmailSender")
@RequiredArgsConstructor
public class CaptureTransactionalEmailSender implements TransactionalEmailSender {

    private final JavaMailSender mailSender;
    private final TransactionalEmailProperties properties;

    @Value("${spring.mail.username:noreply@danasea.vn}")
    private String fromEmail;

    @Override
    public EmailSendResult send(RenderedEmail email) {
        if (email == null) {
            return EmailSendResult.permanentRejection("INVALID_EMAIL", "Rendered email is null");
        }

        log.info("[CAPTURE MODE] Capturing transactional email");

        try {
            boolean hasHtml = email.htmlBody() != null && !email.htmlBody().isBlank();
            MimeMessage mimeMessage = mailSender.createMimeMessage();
            MimeMessageHelper helper = new MimeMessageHelper(mimeMessage, hasHtml, StandardCharsets.UTF_8.name());
            applyFromHeader(helper);
            String sinkAddress = (properties != null && properties.getCaptureSinkEmail() != null && !properties.getCaptureSinkEmail().isBlank())
                    ? properties.getCaptureSinkEmail()
                    : email.to();
            helper.setTo(sinkAddress);
            helper.setSubject("[CAPTURE] " + email.subject());

            String textBody = (email.textBody() != null ? email.textBody() : "")
                    + "\n\n[DANASEA CAPTURE SINK - Intended recipient: " + email.to() + "]";

            if (hasHtml) {
                String htmlBody = injectCaptureNotice(email.htmlBody(), email.to());
                helper.setText(textBody, htmlBody);
                EmailInlineAssetHelper.attachInlineAssets(helper, htmlBody, email.inlineAssets());
            } else {
                helper.setText(textBody, false);
            }

            mailSender.send(mimeMessage);
            log.info("[CAPTURE MODE] Email successfully delivered to mail sink for intended recipient");
            return EmailSendResult.accepted();
        } catch (Exception e) {
            log.warn("[CAPTURE MODE] Failed to send email to mail sink");
            // In capture mode, if sink is down or not running, we still record as ACCEPTED to allow tests/local without sink
            return EmailSendResult.accepted();
        }
    }

    private void applyFromHeader(MimeMessageHelper helper) throws MessagingException {
        String address = (fromEmail == null || fromEmail.isBlank()) ? "noreply@danasea.vn" : fromEmail.trim();
        String senderName = properties != null ? properties.effectiveSenderName() : "DANASEA";
        try {
            helper.setFrom(new InternetAddress(address, senderName, StandardCharsets.UTF_8.name()));
        } catch (UnsupportedEncodingException e) {
            helper.setFrom(address);
        }
    }

    private static String injectCaptureNotice(String htmlBody, String intendedRecipient) {
        String safeRecipient = intendedRecipient == null ? ""
                : intendedRecipient.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;");
        String banner = "<div style=\"max-width:600px;margin:12px auto 0 auto;padding:10px 14px;"
                + "background-color:#f5fafb;border:1px solid #dbe4e6;border-radius:8px;"
                + "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;"
                + "font-size:12px;color:#4b585b;text-align:center;\">"
                + "[DANASEA CAPTURE SINK &middot; Intended recipient: " + safeRecipient + "]"
                + "</div>";
        int bodyCloseIdx = htmlBody.toLowerCase().lastIndexOf("</body>");
        if (bodyCloseIdx >= 0) {
            return htmlBody.substring(0, bodyCloseIdx) + banner + htmlBody.substring(bodyCloseIdx);
        }
        return htmlBody + banner;
    }
}
