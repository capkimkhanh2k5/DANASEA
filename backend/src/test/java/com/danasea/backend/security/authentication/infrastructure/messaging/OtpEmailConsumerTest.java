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

import com.danasea.backend.security.authentication.domain.events.OtpEmailRequestedEvent;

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
class OtpEmailConsumerTest {

    @Mock
    private JavaMailSender mailSender;

    private OtpEmailConsumer otpEmailConsumer;

    @BeforeEach
    void setUp() {
        MailProperties mailProperties = new MailProperties();
        mailProperties.setUsername("noreply@test.com");
        otpEmailConsumer = new OtpEmailConsumer(mailSender, mailProperties);
    }

    @Test
    void handleOtpEmailRequestedEvent_whenMailSenderFails_throwsAmqpRejectAndDontRequeueException() {
        OtpEmailRequestedEvent event = new OtpEmailRequestedEvent(UUID.randomUUID(), "user@test.com", "123456");

        doThrow(new MailSendException("SMTP error")).when(mailSender).send(any(SimpleMailMessage.class));

        assertThrows(AmqpRejectAndDontRequeueException.class, () -> {
            otpEmailConsumer.handleOtpEmailRequestedEvent(event);
        });

        verify(mailSender).send(any(SimpleMailMessage.class));
    }

    @Test
    void handleOtpEmailRequestedEvent_whenSuccess_doesNotThrow() {
        OtpEmailRequestedEvent event = new OtpEmailRequestedEvent(UUID.randomUUID(), "user@test.com", "123456");

        otpEmailConsumer.handleOtpEmailRequestedEvent(event);

        verify(mailSender).send(any(SimpleMailMessage.class));
    }

    @Test
    void handleOtpEmailRequestedEvent_whenMimeMessageSupported_sendsStyledHtmlAndBrandSender() throws Exception {
        when(mailSender.createMimeMessage()).thenReturn(new MimeMessage(Session.getInstance(new Properties())));
        OtpEmailRequestedEvent event = new OtpEmailRequestedEvent(UUID.randomUUID(), "user@test.com", "654321", "vi");

        otpEmailConsumer.handleOtpEmailRequestedEvent(event);

        ArgumentCaptor<MimeMessage> captor = ArgumentCaptor.forClass(MimeMessage.class);
        verify(mailSender).send(captor.capture());
        MimeMessage sent = captor.getValue();
        sent.saveChanges();

        assertEquals(List.of(new InternetAddress("noreply@test.com", "DANASEA", StandardCharsets.UTF_8.name())),
                List.of(sent.getFrom()));
        assertEquals("[DANASEA] Xác minh địa chỉ email", sent.getSubject());

        MimeMultipart mixed = assertInstanceOf(MimeMultipart.class, sent.getContent());
        MimeMultipart related = assertInstanceOf(MimeMultipart.class, mixed.getBodyPart(0).getContent());
        MimeMultipart alt = assertInstanceOf(MimeMultipart.class, related.getBodyPart(0).getContent());
        String html = alt.getBodyPart(1).getContent().toString();
        assertTrue(html.contains("654321"));
        assertTrue(html.contains("cid:danasea-logo"));
        assertTrue(html.contains("1900 6868"));
        assertTrue(html.contains("support@danasea.vn"));

        MimeBodyPart logoPart = assertInstanceOf(MimeBodyPart.class, related.getBodyPart(1));
        assertEquals("<danasea-logo>", logoPart.getContentID());
    }
}
