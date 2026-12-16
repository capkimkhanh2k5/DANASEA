package com.danasea.backend.modules.ai.infrastructure.persistence.repositories;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

import com.danasea.backend.modules.ai.infrastructure.persistence.entities.AiKnowledgeDocumentJpaEntity;

public interface JpaAiKnowledgeDocumentRepository extends JpaRepository<AiKnowledgeDocumentJpaEntity, UUID> {
    Optional<AiKnowledgeDocumentJpaEntity> findByDocIdAndLocale(String docId, String locale);

    List<AiKnowledgeDocumentJpaEntity> findAllByStatus(String status);
}
