package com.danasea.backend.modules.communication.application.usecases;

import com.danasea.backend.modules.account.application.api.AccountInternalApi;
import com.danasea.backend.modules.account.domain.models.User;
import com.danasea.backend.modules.communication.application.dtos.MessageResponse;
import com.danasea.backend.modules.communication.application.dtos.NotificationCommand;
import com.danasea.backend.modules.communication.application.dtos.SendMessageRequest;
import com.danasea.backend.modules.communication.application.mappers.CommunicationMapper;
import com.danasea.backend.modules.communication.application.realtime.RealtimeChatMessageEvent;
import com.danasea.backend.modules.communication.application.realtime.RealtimeNotificationEvent;
import com.danasea.backend.modules.communication.domain.exceptions.ConversationNotFoundException;
import com.danasea.backend.modules.communication.domain.exceptions.UnauthorizedChatAccessException;
import com.danasea.backend.modules.communication.domain.models.NotificationChannel;
import com.danasea.backend.modules.communication.infrastructure.persistence.entities.ConversationJpaEntity;
import com.danasea.backend.modules.communication.infrastructure.persistence.entities.MessageJpaEntity;
import com.danasea.backend.modules.communication.infrastructure.persistence.entities.NotificationJpaEntity;
import com.danasea.backend.modules.communication.infrastructure.persistence.repositories.JpaConversationRepository;
import com.danasea.backend.modules.communication.infrastructure.persistence.repositories.JpaMessageRepository;
import com.danasea.backend.modules.communication.infrastructure.persistence.repositories.JpaNotificationRepository;
import com.danasea.backend.modules.communication.presentation.dtos.NotificationResponse;
import com.danasea.backend.modules.vendor.application.api.VendorInternalApi;
import com.danasea.backend.modules.vendor.domain.models.Vendor;
import com.danasea.backend.security.infrastructure.SecurityUtils;
import com.danasea.backend.shared.i18n.LocalizedMessageRef;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import java.time.OffsetDateTime;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Slf4j
@Service
@RequiredArgsConstructor
public class SendMessageUseCase {

    private static final String CHAT_NOTIFICATION_TYPE = "NEW_CHAT_MESSAGE";
    private static final String CHAT_RELATED_ENTITY_TYPE = "CONVERSATION";
    private static final int COALESCE_WINDOW_MINUTES = 2;
    private static final int MAX_PREVIEW_LENGTH = 100;
    private static final Pattern ATTACHMENT_PREFIX_PATTERN =
            Pattern.compile("^\\[(?:Về|Đính kèm|About|Attached)\\s+[^\\]\\n]+\\]\\s*");

    private final JpaConversationRepository conversationRepository;
    private final JpaMessageRepository messageRepository;
    private final VendorInternalApi vendorInternalApi;

    @Autowired(required = false)
    private ApplicationEventPublisher eventPublisher;

    @Autowired(required = false)
    private SendNotificationUseCase sendNotificationUseCase;

    @Autowired(required = false)
    private JpaNotificationRepository notificationRepository;

    @Autowired(required = false)
    private AccountInternalApi accountInternalApi;

    @Autowired(required = false)
    private LocalizedMessageService localizedMessageService;

    @Transactional
    public MessageResponse execute(UUID conversationId, SendMessageRequest request) {
        UUID currentUserId = SecurityUtils.getCurrentUserId()
                .orElseThrow(() -> new UnauthorizedChatAccessException("User is not authenticated"));
        return execute(conversationId, request, currentUserId);
    }

    @Transactional
    public MessageResponse execute(UUID conversationId, SendMessageRequest request, UUID currentUserId) {
        if (request == null || request.content() == null || request.content().isBlank()) {
            throw new IllegalArgumentException("Message content cannot be blank");
        }

        ConversationJpaEntity conv = conversationRepository.findByIdForUpdate(conversationId)
                .orElseThrow(() -> new ConversationNotFoundException(conversationId));

        boolean isCustomer = conv.getCustomerId().equals(currentUserId);
        boolean isVendor = false;
        Optional<Vendor> vendorOpt = vendorInternalApi.findByUserId(currentUserId);
        if (vendorOpt.isPresent() && conv.getVendorId().equals(vendorOpt.get().getId())) {
            isVendor = true;
        }

        if (!isCustomer && !isVendor) {
            throw new UnauthorizedChatAccessException("User is not authorized to send messages in this conversation");
        }

        long sequence = Math.addExact(conv.getLastMessageSequence(), 1L);
        conv.setLastMessageSequence(sequence);
        MessageJpaEntity message = MessageJpaEntity.builder()
                .sequence(sequence)
                .conversationId(conv.getId())
                .senderId(currentUserId)
                .content(request.content().trim())
                .attachmentUrl(request.attachmentUrl())
                .isRead(false)
                .build();
        message = messageRepository.saveAndFlush(message);

        conv.setUpdatedAt(OffsetDateTime.now());
        conversationRepository.save(conv);

        MessageResponse response = CommunicationMapper.toMessageResponse(message);
        if (eventPublisher != null || sendNotificationUseCase != null) {
            Vendor convVendor = vendorInternalApi.findById(conv.getVendorId()).orElse(null);
            UUID vendorUserId = convVendor != null ? convVendor.getUserId() : null;
            if (eventPublisher != null) {
                eventPublisher.publishEvent(new RealtimeChatMessageEvent(
                        conv.getCustomerId(),
                        vendorUserId,
                        response
                ));
            }
            if (sendNotificationUseCase != null) {
                notifyRecipientSafely(conv, message, isCustomer, currentUserId, convVendor, vendorUserId);
            }
        }
        return response;
    }

    private void notifyRecipientSafely(
            ConversationJpaEntity conv,
            MessageJpaEntity message,
            boolean senderIsCustomer,
            UUID senderUserId,
            Vendor convVendor,
            UUID vendorUserId) {
        try {
            UUID recipientUserId = senderIsCustomer ? vendorUserId : conv.getCustomerId();
            if (recipientUserId == null || recipientUserId.equals(senderUserId)) {
                return;
            }

            String senderName = resolveSenderName(senderIsCustomer, senderUserId, convVendor);
            LocalizedMessageRef titleRef = (senderName != null && !senderName.isBlank())
                    ? LocalizedMessageRef.of("notification.chat.new_message.title", senderName)
                    : LocalizedMessageRef.of("notification.chat.new_message.title.generic");

            String preview = extractPreviewText(message.getContent());
            LocalizedMessageRef bodyRef = !preview.isBlank()
                    ? LocalizedMessageRef.of("notification.chat.new_message.body", preview)
                    : LocalizedMessageRef.of("notification.chat.new_message.attachment");

            if (notificationRepository != null) {
                Optional<NotificationJpaEntity> recentUnreadOpt = notificationRepository
                        .findFirstByUserIdAndTypeAndRelatedEntityTypeAndRelatedEntityIdAndIsReadFalseOrderByCreatedAtDesc(
                                recipientUserId,
                                CHAT_NOTIFICATION_TYPE,
                                CHAT_RELATED_ENTITY_TYPE,
                                conv.getId());
                if (recentUnreadOpt.isPresent()) {
                    NotificationJpaEntity existing = recentUnreadOpt.get();
                    OffsetDateTime now = OffsetDateTime.now();
                    OffsetDateTime existingTime = existing.getSentAt() != null
                            ? existing.getSentAt()
                            : existing.getCreatedAt();
                    if (existingTime != null && !existingTime.isBefore(now.minusMinutes(COALESCE_WINDOW_MINUTES))) {
                        SupportedLanguage lang = resolveRecipientLanguage(recipientUserId, existing.getLocale());
                        boolean isEn = lang == SupportedLanguage.EN;
                        String titleFallback = (senderName != null && !senderName.isBlank())
                                ? (isEn ? "New message from " + senderName : "Tin nhắn mới từ " + senderName)
                                : (isEn ? "You have a new message" : "Bạn có tin nhắn mới");
                        String bodyFallback = !preview.isBlank()
                                ? preview
                                : (isEn ? "[Sent an attachment]" : "[Đã gửi một tệp đính kèm]");
                        String formattedTitle = formatRef(titleRef, lang, titleFallback);
                        String formattedBody = formatRef(bodyRef, lang, bodyFallback);
                        existing.setLocale(lang.code());
                        existing.setTitle(formattedTitle);
                        existing.setBody(formattedBody);
                        existing.setSentAt(now);
                        NotificationJpaEntity saved = notificationRepository.save(existing);
                        publishRealtimeNotification(saved);
                        return;
                    }
                }
            }

            sendNotificationUseCase.execute(new NotificationCommand(
                    recipientUserId,
                    CHAT_NOTIFICATION_TYPE,
                    NotificationChannel.IN_APP,
                    titleRef,
                    bodyRef,
                    CHAT_RELATED_ENTITY_TYPE,
                    conv.getId(),
                    null));
        } catch (Exception ex) {
            log.warn("Failed to create in-app chat notification for conversation {}: {}", conv.getId(), ex.getMessage());
        }
    }

    private SupportedLanguage resolveRecipientLanguage(UUID recipientUserId, String fallbackLocale) {
        if (accountInternalApi != null && recipientUserId != null) {
            Optional<SupportedLanguage> accountLocale = accountInternalApi.findUserById(recipientUserId)
                    .flatMap(user -> SupportedLanguage.fromTag(user.getLocale()));
            if (accountLocale.isPresent()) {
                return accountLocale.get();
            }
        }
        return SupportedLanguage.fromTag(fallbackLocale).orElse(SupportedLanguage.VI);
    }

    private String resolveSenderName(boolean senderIsCustomer, UUID senderUserId, Vendor convVendor) {
        if (senderIsCustomer) {
            if (accountInternalApi != null && senderUserId != null) {
                return accountInternalApi.findUserById(senderUserId)
                        .map(User::getFullName)
                        .filter(name -> name != null && !name.isBlank())
                        .orElse(null);
            }
            return null;
        }
        return convVendor != null && convVendor.getBusinessName() != null && !convVendor.getBusinessName().isBlank()
                ? convVendor.getBusinessName().trim()
                : null;
    }

    private String extractPreviewText(String rawContent) {
        if (rawContent == null) return "";
        String stripped = ATTACHMENT_PREFIX_PATTERN.matcher(rawContent.trim()).replaceFirst("").trim();
        if (stripped.isEmpty()) return "";
        String singleLine = stripped.replaceAll("\\s+", " ").trim();
        if (singleLine.length() > MAX_PREVIEW_LENGTH) {
            return singleLine.substring(0, MAX_PREVIEW_LENGTH - 3) + "...";
        }
        return singleLine;
    }

    private String formatRef(LocalizedMessageRef ref, SupportedLanguage lang, String fallback) {
        if (localizedMessageService == null) {
            return fallback;
        }
        try {
            return localizedMessageService.get(ref, lang);
        } catch (Exception ex) {
            return fallback;
        }
    }

    private void publishRealtimeNotification(NotificationJpaEntity entity) {
        if (eventPublisher == null || entity == null || entity.getUserId() == null) {
            return;
        }
        NotificationResponse dto = NotificationResponse.builder()
                .id(entity.getId())
                .userId(entity.getUserId())
                .type(entity.getType())
                .channel(entity.getChannel())
                .title(entity.getTitle())
                .body(entity.getBody())
                .relatedEntityType(entity.getRelatedEntityType())
                .relatedEntityId(entity.getRelatedEntityId())
                .status(entity.getStatus())
                .sentAt(entity.getSentAt())
                .createdAt(entity.getCreatedAt())
                .isRead(entity.isRead())
                .readAt(entity.getReadAt())
                .build();
        eventPublisher.publishEvent(new RealtimeNotificationEvent(entity.getUserId(), dto));
    }
}
