package com.danasea.backend.modules.ai.infrastructure.persistence.entities;

import java.time.OffsetDateTime;

import com.danasea.backend.shared.core.infrastructure.persistence.entities.BaseJpaEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.Setter;

@Entity
@Getter
@Setter
@Table(name = "ai_knowledge_corpus_syncs")
public class AiKnowledgeCorpusSyncJpaEntity extends BaseJpaEntity {

    @Column(name = "corpus_version", nullable = false, length = 120)
    private String corpusVersion;

    @Column(name = "manifest_sha256", nullable = false, length = 64)
    private String manifestSha256;

    @Column(name = "source_origin", nullable = false, length = 120)
    private String sourceOrigin;

    @Column(name = "document_count", nullable = false)
    private int documentCount;

    @Column(name = "section_count", nullable = false)
    private int sectionCount;

    @Column(name = "status", nullable = false, length = 32)
    private String status;

    @Column(name = "error_summary", columnDefinition = "TEXT")
    private String errorSummary;

    @Column(name = "synced_at", nullable = false)
    private OffsetDateTime syncedAt;
}
