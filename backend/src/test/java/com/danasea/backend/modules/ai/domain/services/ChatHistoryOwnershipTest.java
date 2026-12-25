package com.danasea.backend.modules.ai.domain.services;

import com.danasea.backend.modules.ai.infrastructure.persistence.entities.AiConversationJpaEntity;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiConversationRepository;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiMessageRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.access.AccessDeniedException;

import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class ChatHistoryOwnershipTest {

    @Mock
    private JpaAiConversationRepository conversationRepository;

    @Mock
    private JpaAiMessageRepository messageRepository;

    private ChatHistoryService service;

    @BeforeEach
    void setUp() {
        service = new ChatHistoryService(conversationRepository, messageRepository);
    }

    @Test
    void getOrCreateConversation_rejectsConversationOwnedByAnotherUser() {
        UUID conversationId = UUID.randomUUID();
        UUID ownerId = UUID.randomUUID();
        UUID attackerId = UUID.randomUUID();
        AiConversationJpaEntity conversation = conversation(conversationId, ownerId);
        when(conversationRepository.findForUpdate(conversationId)).thenReturn(Optional.of(conversation));

        assertThatThrownBy(() -> service.getOrCreateConversation(conversationId, attackerId))
                .isInstanceOf(AccessDeniedException.class);
    }

    @Test
    void getOrCreateConversationWithGuestAuth_rejectsGuestContinuationOrClaimWithoutValidToken() {
        UUID conversationId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();
        AiConversationJpaEntity guestConversation = conversation(conversationId, null);
        String rawToken = ChatHistoryService.generateGuestToken();
        guestConversation.setGuestTokenHash(ChatHistoryService.hashGuestToken(rawToken));
        when(conversationRepository.findForUpdate(conversationId)).thenReturn(Optional.of(guestConversation));

        assertThatThrownBy(() -> service.getOrCreateConversationWithGuestAuth(conversationId, null, null, null))
                .isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> service.getOrCreateConversationWithGuestAuth(conversationId, null, null, "wrong-token"))
                .isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> service.getOrCreateConversation(conversationId, userId))
                .isInstanceOf(AccessDeniedException.class);
    }

    @Test
    void getOrCreateConversationWithGuestAuth_claimsGuestConversationWhenGuestTokenMatches() {
        UUID conversationId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();
        AiConversationJpaEntity guestConversation = conversation(conversationId, null);
        String rawToken = ChatHistoryService.generateGuestToken();
        guestConversation.setGuestTokenHash(ChatHistoryService.hashGuestToken(rawToken));
        when(conversationRepository.findForUpdate(conversationId)).thenReturn(Optional.of(guestConversation));
        when(conversationRepository.save(guestConversation)).thenReturn(guestConversation);

        ChatHistoryService.GuestConversationResult result = service
                .getOrCreateConversationWithGuestAuth(conversationId, userId, null, rawToken);

        assertThat(result.userClaimed()).isTrue();
        assertThat(result.conversation().getUserId()).isEqualTo(userId);
        assertThat(result.conversation().getGuestTokenHash()).isNull();
        verify(conversationRepository).save(guestConversation);
    }

    @Test
    void claimGuestConversation_rejectsConversationOwnedByAnotherUser() {
        UUID conversationId = UUID.randomUUID();
        UUID ownerId = UUID.randomUUID();
        UUID attackerId = UUID.randomUUID();
        AiConversationJpaEntity conversation = conversation(conversationId, ownerId);
        when(conversationRepository.findForUpdate(conversationId)).thenReturn(Optional.of(conversation));

        assertThatThrownBy(() -> service.claimGuestConversation(conversationId, attackerId))
                .isInstanceOf(AccessDeniedException.class);
    }

    @Test
    void claimGuestConversation_requiresMatchingGuestTokenAndIsIdempotentForOwner() {
        UUID conversationId = UUID.randomUUID();
        UUID ownerId = UUID.randomUUID();
        AiConversationJpaEntity guestConversation = conversation(conversationId, null);
        String rawToken = ChatHistoryService.generateGuestToken();
        guestConversation.setGuestTokenHash(ChatHistoryService.hashGuestToken(rawToken));
        when(conversationRepository.findForUpdate(conversationId)).thenReturn(Optional.of(guestConversation));
        when(conversationRepository.save(guestConversation)).thenReturn(guestConversation);

        assertThatThrownBy(() -> service.claimGuestConversation(conversationId, ownerId))
                .isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> service.claimGuestConversation(conversationId, ownerId, "invalid-token"))
                .isInstanceOf(AccessDeniedException.class);

        Optional<AiConversationJpaEntity> claimed = service.claimGuestConversation(conversationId, ownerId, rawToken);
        Optional<AiConversationJpaEntity> repeated = service.claimGuestConversation(conversationId, ownerId);

        assertThat(claimed).isPresent();
        assertThat(claimed.get().getUserId()).isEqualTo(ownerId);
        assertThat(claimed.get().getGuestTokenHash()).isNull();
        assertThat(repeated).isPresent();
        assertThat(repeated.get().getUserId()).isEqualTo(ownerId);
        verify(conversationRepository).save(guestConversation);
    }

    @Test
    void getConversationForUser_rejectsConversationOwnedByAnotherUser() {
        UUID conversationId = UUID.randomUUID();
        UUID ownerId = UUID.randomUUID();
        UUID attackerId = UUID.randomUUID();
        AiConversationJpaEntity conversation = conversation(conversationId, ownerId);
        when(conversationRepository.findById(conversationId)).thenReturn(Optional.of(conversation));

        assertThatThrownBy(() -> service.getConversationForUser(conversationId, attackerId))
                .isInstanceOf(AccessDeniedException.class);
    }

    @Test
    void getRecentMessagesForUser_rejectsConversationOwnedByAnotherUser() {
        UUID conversationId = UUID.randomUUID();
        UUID ownerId = UUID.randomUUID();
        UUID attackerId = UUID.randomUUID();
        AiConversationJpaEntity conversation = conversation(conversationId, ownerId);
        when(conversationRepository.findById(conversationId)).thenReturn(Optional.of(conversation));

        assertThatThrownBy(() -> service.getRecentMessagesForUser(conversationId, attackerId, 20))
                .isInstanceOf(AccessDeniedException.class);
    }

    private AiConversationJpaEntity conversation(UUID conversationId, UUID userId) {
        AiConversationJpaEntity conversation = new AiConversationJpaEntity();
        conversation.setId(conversationId);
        conversation.setUserId(userId);
        return conversation;
    }
}
