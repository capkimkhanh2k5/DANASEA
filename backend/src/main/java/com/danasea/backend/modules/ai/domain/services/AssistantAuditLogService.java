package com.danasea.backend.modules.ai.domain.services;

import com.danasea.backend.modules.ai.infrastructure.persistence.entities.AssistantAuditLogJpaEntity;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAssistantAuditLogRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class AssistantAuditLogService {

    private final JpaAssistantAuditLogRepository auditLogRepository;

    @Transactional
    public void logToolCall(UUID conversationId, UUID userId, String toolName, String requestPayload, String responsePayload) {
        String safePayload = SensitiveIdentitySanitizer.sanitizeForStorage(requestPayload);
        String safeResponse = SensitiveIdentitySanitizer.sanitizeForStorage(responsePayload);
        AssistantAuditLogJpaEntity log = AssistantAuditLogJpaEntity.builder()
                .conversationId(conversationId)
                .userId(userId)
                .toolName(toolName)
                .requestPayload(safePayload)
                .responsePayload(safeResponse)
                .executedAt(OffsetDateTime.now())
                .build();
        auditLogRepository.save(log);
    }

    @Transactional
    public void logChatAction(UUID conversationId, UUID userId, String requestMessage, String responseMessage, String keyMasked) {
        String safeMessage = SensitiveIdentitySanitizer.sanitizeForStorage(requestMessage);
        String safeResponse = SensitiveIdentitySanitizer.sanitizeForStorage(responseMessage);
        AssistantAuditLogJpaEntity log = AssistantAuditLogJpaEntity.builder()
                .conversationId(conversationId)
                .userId(userId)
                .toolName("chat")
                .requestPayload(safeMessage)
                .responsePayload(safeResponse)
                .executedAt(OffsetDateTime.now())
                .keyMasked(keyMasked)
                .build();
        auditLogRepository.save(log);
    }
}
