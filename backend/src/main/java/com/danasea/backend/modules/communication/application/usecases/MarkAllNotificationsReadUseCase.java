package com.danasea.backend.modules.communication.application.usecases;

import com.danasea.backend.modules.communication.application.realtime.RealtimeNotificationReadEvent;
import com.danasea.backend.modules.communication.infrastructure.persistence.repositories.JpaNotificationRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class MarkAllNotificationsReadUseCase {

    private final JpaNotificationRepository notificationRepository;

    @Autowired(required = false)
    private ApplicationEventPublisher eventPublisher;

    @Transactional
    public int execute(UUID currentUserId) {
        if (currentUserId == null) {
            throw new AccessDeniedException("User must be authenticated");
        }
        int updated = notificationRepository.markAllAsRead(currentUserId, OffsetDateTime.now());
        if (updated > 0 && eventPublisher != null) {
            eventPublisher.publishEvent(new RealtimeNotificationReadEvent(currentUserId, null, true));
        }
        return updated;
    }
}
