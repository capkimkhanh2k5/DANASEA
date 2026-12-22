package com.danasea.backend.modules.ai.infrastructure.persistence.repositories;

import java.util.List;
import java.util.UUID;

import com.danasea.backend.modules.ai.domain.models.AiMessageRole;
import com.danasea.backend.modules.ai.infrastructure.persistence.entities.AiMessageJpaEntity;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

@Repository
public interface JpaAiMessageRepository extends JpaRepository<AiMessageJpaEntity, UUID> {
    List<AiMessageJpaEntity> findByConversationIdOrderByCreatedAtDesc(UUID conversationId, Pageable pageable);

    @Query("""
            SELECT m FROM AiMessageJpaEntity m
            WHERE m.conversationId = :conversationId
              AND (
                m.role = com.danasea.backend.modules.ai.domain.models.AiMessageRole.USER
                OR (
                  m.role = com.danasea.backend.modules.ai.domain.models.AiMessageRole.ASSISTANT
                  AND (m.toolCalls IS NULL OR TRIM(m.toolCalls) = '' OR TRIM(m.toolCalls) = '[]')
                  AND (
                    (m.content IS NOT NULL AND TRIM(m.content) <> '')
                    OR (m.responsePayload IS NOT NULL AND TRIM(m.responsePayload) <> '')
                  )
                )
              )
            ORDER BY m.createdAt DESC
            """)
    List<AiMessageJpaEntity> findVisibleByConversationIdOrderByCreatedAtDesc(
            @Param("conversationId") UUID conversationId,
            Pageable pageable);

    long countByConversationIdAndRole(UUID conversationId, AiMessageRole role);
}
