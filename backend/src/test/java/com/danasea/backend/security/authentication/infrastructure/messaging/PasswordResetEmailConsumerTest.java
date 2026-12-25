package com.danasea.backend.security.authentication.infrastructure.messaging;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Properties;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.amqp.AmqpRejectAndDontRequeueException;
import org.springframework.boot.mail.autoconfigure.MailProperties;
import org.springframework.mail.MailSendException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;

import com.danasea.backend.security.authentication.domain.events.PasswordResetRequestedEvent;

import jakarta.mail.Session;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeBodyPart;
import jakarta.mail.internet.MimeMessage;
import jakarta.mail.internet.MimeMultipart;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class PasswordResetEmailConsumerTest {

    @Mock
    private JavaMailSender mailSender;

    private PasswordResetEmailConsumer consumer;

    @BeforeEach
    void setUp() {
        MailProperties mailProperties = new MailProperties();
        mailProperties.setUsername("noreply@danasea.com");
        consumer = new PasswordResetEmailConsumer(mailSender, mailProperties);
    }

    @Test
    void handlePasswordResetRequestedEvent_whenMailSenderFails_throwsAmqpRejectAndDontRequeueException() {
        PasswordResetRequestedEvent event = new PasswordResetRequestedEvent(UUID.randomUUID(), "user@example.com", "123456", "vi");

        doThrow(new MailSendException("SMTP error")).when(mailSender).send(any(SimpleMailMessage.class));

        assertThrows(AmqpRejectAndDontRequeueException.class, () -> {
            consumer.handlePasswordResetRequestedEvent(event);
        });

        verify(mailSender).send(any(SimpleMailMessage.class));
    }

    @Test
    void handlePasswordResetRequestedEvent_whenSuccess_sendsEmail() {
        PasswordResetRequestedEvent event = new PasswordResetRequestedEvent(UUID.randomUUID(), "user@example.com", "123456", "en");

        consumer.handlePasswordResetRequestedEvent(event);

        verify(mailSender).send(any(SimpleMailMessage.class));
    }

    @Test
    void handlePasswordResetRequestedEvent_whenMimeMessageSupported_sendsStyledHtmlAndBrandSender() throws Exception {
        when(mailSender.createMimeMessage()).thenReturn(new MimeMessage(Session.getInstance(new Properties())));
        PasswordResetRequestedEvent event = new PasswordResetRequestedEvent(UUID.randomUUID(), "user@example.com", "987654", "en");

        consumer.handlePasswordResetRequestedEvent(event);

        ArgumentCaptor<MimeMessage> captor = ArgumentCaptor.forClass(MimeMessage.class);
        verify(mailSender).send(captor.capture());
        MimeMessage sent = captor.getValue();
        sent.saveChanges();

        assertEquals(List.of(new InternetAddress("noreply@danasea.com", "DANASEA", StandardCharsets.UTF_8.name())),
                List.of(sent.getFrom()));
        assertEquals("[DANASEA] Reset your account password", sent.getSubject());

        MimeMultipart mixed = assertInstanceOf(MimeMultipart.class, sent.getContent());
        MimeMultipart related = assertInstanceOf(MimeMultipart.class, mixed.getBodyPart(0).getContent());
        MimeMultipart alt = assertInstanceOf(MimeMultipart.class, related.getBodyPart(0).getContent());
        String html = alt.getBodyPart(1).getContent().toString();
        assertTrue(html.contains("987654"));
        assertTrue(html.contains("15 minutes"));
        assertTrue(html.contains("cid:danasea-logo"));
        assertTrue(html.contains("support@danasea.vn"));

        MimeBodyPart logoPart = assertInstanceOf(MimeBodyPart.class, related.getBodyPart(1));
        assertEquals("<danasea-logo>", logoPart.getContentID());
    }
}
