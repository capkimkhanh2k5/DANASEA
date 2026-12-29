package com.danasea.backend.modules.communication.application.usecases;

import com.danasea.backend.modules.communication.application.realtime.RealtimeNotificationReadEvent;
import com.danasea.backend.modules.communication.domain.exceptions.ConversationNotFoundException;
import com.danasea.backend.modules.communication.domain.exceptions.UnauthorizedChatAccessException;
import com.danasea.backend.modules.communication.infrastructure.persistence.entities.ConversationJpaEntity;
import com.danasea.backend.modules.communication.infrastructure.persistence.entities.NotificationJpaEntity;
import com.danasea.backend.modules.communication.infrastructure.persistence.repositories.JpaConversationRepository;
import com.danasea.backend.modules.communication.infrastructure.persistence.repositories.JpaMessageRepository;
import com.danasea.backend.modules.communication.infrastructure.persistence.repositories.JpaNotificationRepository;
import com.danasea.backend.modules.vendor.application.api.VendorInternalApi;
import com.danasea.backend.modules.vendor.domain.models.Vendor;
import com.danasea.backend.security.infrastructure.SecurityUtils;
import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Slf4j
@Service
@RequiredArgsConstructor
public class MarkMessagesAsReadUseCase {

    private static final String CHAT_NOTIFICATION_TYPE = "NEW_CHAT_MESSAGE";
    private static final String CHAT_RELATED_ENTITY_TYPE = "CONVERSATION";

    private final JpaConversationRepository conversationRepository;
    private final JpaMessageRepository messageRepository;
    private final VendorInternalApi vendorInternalApi;

    @Autowired(required = false)
    private JpaNotificationRepository notificationRepository;

    @Autowired(required = false)
    private ApplicationEventPublisher eventPublisher;

    @Transactional
    public void execute(UUID conversationId) {
        UUID currentUserId = SecurityUtils.getCurrentUserId()
                .orElseThrow(() -> new UnauthorizedChatAccessException("User is not authenticated"));
        execute(conversationId, currentUserId);
    }

    @Transactional
    public void execute(UUID conversationId, UUID currentUserId) {
        verifyParticipant(conversationId, currentUserId);
        int updated = messageRepository.markMessagesAsRead(conversationId, currentUserId);
        markChatNotificationsAsRead(conversationId, currentUserId);
        log.debug("Marked {} messages as read in conversation {} for user {}", updated, conversationId, currentUserId);
    }

    @Transactional
    public void execute(UUID conversationId, UUID currentUserId, Collection<UUID> messageIds) {
        if (messageIds.isEmpty()) {
            return;
        }
        verifyParticipant(conversationId, currentUserId);
        messageRepository.markDeliveredMessagesAsRead(conversationId, currentUserId, messageIds);
        if (notificationRepository != null &&
                messageRepository.countByConversationIdAndSenderIdNotAndIsReadFalse(conversationId, currentUserId) == 0) {
            markChatNotificationsAsRead(conversationId, currentUserId);
        }
    }

    private void markChatNotificationsAsRead(UUID conversationId, UUID currentUserId) {
        if (notificationRepository == null || conversationId == null || currentUserId == null) {
            return;
        }
        List<NotificationJpaEntity> unread = notificationRepository
                .findByUserIdAndTypeAndRelatedEntityTypeAndRelatedEntityIdAndIsReadFalse(
                        currentUserId, CHAT_NOTIFICATION_TYPE, CHAT_RELATED_ENTITY_TYPE, conversationId);
        if (unread == null || unread.isEmpty()) {
            return;
        }
        OffsetDateTime readAt = OffsetDateTime.now();
        for (NotificationJpaEntity notif : unread) {
            notif.setIsRead(true);
            notif.setReadAt(readAt);
        }
        notificationRepository.saveAll(unread);
        if (eventPublisher != null) {
            for (NotificationJpaEntity notif : unread) {
                if (notif.getId() != null) {
                    eventPublisher.publishEvent(new RealtimeNotificationReadEvent(currentUserId, notif.getId(), false));
                }
            }
        }
    }

    private void verifyParticipant(UUID conversationId, UUID currentUserId) {
        ConversationJpaEntity conv = conversationRepository.findByIdForUpdate(conversationId)
                .orElseThrow(() -> new ConversationNotFoundException(conversationId));

        boolean isCustomer = conv.getCustomerId().equals(currentUserId);
        boolean isVendor = false;
        Optional<Vendor> vendorOpt = vendorInternalApi.findByUserId(currentUserId);
        if (vendorOpt.isPresent() && conv.getVendorId().equals(vendorOpt.get().getId())) {
            isVendor = true;
        }

        if (!isCustomer && !isVendor) {
            throw new UnauthorizedChatAccessException("User is not a participant of this conversation");
        }
    }
}
