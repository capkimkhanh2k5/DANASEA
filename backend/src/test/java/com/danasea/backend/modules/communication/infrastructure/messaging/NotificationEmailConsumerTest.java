package com.danasea.backend.modules.communication.infrastructure.messaging;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Optional;
import java.util.Properties;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.mail.javamail.JavaMailSender;

import com.danasea.backend.modules.communication.domain.events.NotificationEmailEvent;
import com.danasea.backend.modules.communication.domain.models.NotificationStatus;
import com.danasea.backend.modules.communication.infrastructure.persistence.entities.NotificationJpaEntity;
import com.danasea.backend.modules.communication.infrastructure.persistence.repositories.JpaNotificationRepository;

import jakarta.mail.Session;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import jakarta.mail.internet.MimeMultipart;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class NotificationEmailConsumerTest {

    @Mock
    private JavaMailSender mailSender;

    @Mock
    private JpaNotificationRepository notificationRepository;

    @Test
    void handleNotificationEmail_rendersMasterHtmlShellWithBrandSenderAndMarksSent() throws Exception {
        UUID notifId = UUID.randomUUID();
        NotificationJpaEntity entity = new NotificationJpaEntity();
        entity.setId(notifId);
        entity.setStatus(NotificationStatus.PENDING);

        when(mailSender.createMimeMessage()).thenReturn(new MimeMessage(Session.getInstance(new Properties())));
        when(notificationRepository.findById(notifId)).thenReturn(Optional.of(entity));

        NotificationEmailConsumer consumer = new NotificationEmailConsumer(mailSender, notificationRepository);
        consumer.handleNotificationEmail(new NotificationEmailEvent(
                notifId,
                "traveler@example.com",
                "Cập nhật thời tiết chuyến đi",
                "Thời tiết biển đang chuyển biến tốt cho chuyến lặn sáng mai.",
                "vi"
        ));

        ArgumentCaptor<MimeMessage> captor = ArgumentCaptor.forClass(MimeMessage.class);
        verify(mailSender).send(captor.capture());
        MimeMessage sent = captor.getValue();
        sent.saveChanges();

        assertEquals(List.of(new InternetAddress("noreply@danasea.vn", "DANASEA", StandardCharsets.UTF_8.name())),
                List.of(sent.getFrom()));
        assertEquals("[DANASEA] Cập nhật thời tiết chuyến đi", sent.getSubject());

        MimeMultipart mixed = assertInstanceOf(MimeMultipart.class, sent.getContent());
        MimeMultipart related = assertInstanceOf(MimeMultipart.class, mixed.getBodyPart(0).getContent());
        MimeMultipart alt = assertInstanceOf(MimeMultipart.class, related.getBodyPart(0).getContent());
        String html = alt.getBodyPart(1).getContent().toString();
        assertTrue(html.contains("cid:danasea-logo"));
        assertTrue(html.contains("Thời tiết biển đang chuyển biến tốt"));
        assertTrue(html.contains("1900 6868"));
        assertTrue(html.contains("support@danasea.vn"));
        assertEquals(NotificationStatus.SENT, entity.getStatus());
    }
}
