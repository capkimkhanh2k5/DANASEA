package com.danasea.backend.modules.ai.infrastructure.persistence.repositories;

import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

import com.danasea.backend.modules.ai.infrastructure.persistence.entities.AiKnowledgeSectionJpaEntity;

public interface JpaAiKnowledgeSectionRepository extends JpaRepository<AiKnowledgeSectionJpaEntity, UUID> {
    void deleteByDocumentId(UUID documentId);

    List<AiKnowledgeSectionJpaEntity> findByDocumentIdOrderBySectionOrderAsc(UUID documentId);
}
