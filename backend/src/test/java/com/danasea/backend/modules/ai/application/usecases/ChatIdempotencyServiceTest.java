package com.danasea.backend.modules.ai.application.usecases;

import com.danasea.backend.modules.ai.domain.exceptions.AiStateConflictException;
import com.danasea.backend.modules.ai.infrastructure.persistence.entities.AiChatRequestJpaEntity;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiChatRequestRepository;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.support.SimpleTransactionStatus;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

import java.time.OffsetDateTime;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ChatIdempotencyServiceTest {

    private JpaAiChatRequestRepository repository;
    private ChatIdempotencyService service;

    @BeforeEach
    void setUp() {
        repository = mock(JpaAiChatRequestRepository.class);
        ObjectMapper mapper = JsonMapper.builder().findAndAddModules().build();
        PlatformTransactionManager txManager = mock(PlatformTransactionManager.class);
        when(txManager.getTransaction(any())).thenReturn(new SimpleTransactionStatus());
        service = new ChatIdempotencyService(repository, mapper, txManager);
    }

    @Test
    void allowsRetryOnFailedIdempotencyKey() {
        UUID actorId = UUID.randomUUID();
        UUID rowId = UUID.randomUUID();
        UUID convId = UUID.randomUUID();

        AiChatRequestJpaEntity failed = new AiChatRequestJpaEntity();
        failed.setId(rowId);
        failed.setActorId(actorId);
        failed.setRequestKey("retry-key-1");
        failed.setStatus("FAILED");
        failed.setExpiresAt(OffsetDateTime.now().plusHours(12));

        when(repository.findByActorIdAndRequestKey(actorId, "retry-key-1")).thenReturn(Optional.of(failed));
        when(repository.findById(rowId)).thenReturn(Optional.of(failed));

        ChatIdempotencyService.Claim claim = service.begin(actorId, "retry-key-1", convId, "hello", SupportedLanguage.EN);

        assertThat(claim.id()).isEqualTo(rowId);
        assertThat(claim.replay()).isFalse();
        assertThat(failed.getStatus()).isEqualTo("PROCESSING");
        assertThat(failed.getResponseJson()).isNull();
        verify(repository).saveAndFlush(failed);
    }

    @Test
    void allowsRetryOnExpiredIdempotencyKeyEvenIfPreviouslyComplete() {
        UUID actorId = UUID.randomUUID();
        UUID rowId = UUID.randomUUID();
        UUID convId = UUID.randomUUID();

        AiChatRequestJpaEntity expired = new AiChatRequestJpaEntity();
        expired.setId(rowId);
        expired.setActorId(actorId);
        expired.setRequestKey("expired-key-1");
        expired.setStatus("COMPLETE");
        expired.setResponseJson("{\"status\":\"ok\"}");
        expired.setExpiresAt(OffsetDateTime.now().minusMinutes(5));

        when(repository.findByActorIdAndRequestKey(actorId, "expired-key-1")).thenReturn(Optional.of(expired));
        when(repository.findById(rowId)).thenReturn(Optional.of(expired));

        ChatIdempotencyService.Claim claim = service.begin(actorId, "expired-key-1", convId, "new msg", SupportedLanguage.VI);

        assertThat(claim.id()).isEqualTo(rowId);
        assertThat(claim.replay()).isFalse();
        assertThat(expired.getStatus()).isEqualTo("PROCESSING");
        assertThat(expired.getResponseJson()).isNull();
        assertThat(expired.getExpiresAt()).isAfter(OffsetDateTime.now().plusHours(23));
        verify(repository).saveAndFlush(expired);
    }

    @Test
    void inFlightProcessingKeyStillThrowsAiStateConflictException() {
        UUID actorId = UUID.randomUUID();
        UUID convId = UUID.randomUUID();

        // Prime first request to compute exact fingerprint via a clean spy/capture or test mismatched vs processing:
        AiChatRequestJpaEntity active = new AiChatRequestJpaEntity();
        active.setId(UUID.randomUUID());
        active.setActorId(actorId);
        active.setRequestKey("inflight-key");
        active.setStatus("PROCESSING");
        active.setRequestFingerprint("different-fp");
        active.setExpiresAt(OffsetDateTime.now().plusHours(12));

        when(repository.findByActorIdAndRequestKey(actorId, "inflight-key")).thenReturn(Optional.of(active));

        assertThatThrownBy(() -> service.begin(actorId, "inflight-key", convId, "hello", SupportedLanguage.EN))
                .isInstanceOf(AiStateConflictException.class);
    }

    @Test
    void cleanupExpiredDeletesRowsBeforeNow() {
        service.cleanupExpired();
        verify(repository).deleteByExpiresAtBefore(any(OffsetDateTime.class));
    }
}
