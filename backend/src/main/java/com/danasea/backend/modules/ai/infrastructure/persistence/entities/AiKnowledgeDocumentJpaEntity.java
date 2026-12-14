package com.danasea.backend.modules.ai.infrastructure.persistence.entities;

import java.time.OffsetDateTime;
import java.util.UUID;

import com.danasea.backend.shared.core.infrastructure.persistence.entities.BaseJpaEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.Setter;

@Entity
@Getter
@Setter
@Table(name = "ai_knowledge_documents")
public class AiKnowledgeDocumentJpaEntity extends BaseJpaEntity {

    @Column(name = "doc_id", nullable = false, length = 120)
    private String docId;

    @Column(name = "locale", nullable = false, length = 16)
    private String locale;

    @Column(name = "audience", nullable = false, length = 32)
    private String audience;

    @Column(name = "owner_vendor_id")
    private UUID ownerVendorId;

    @Column(name = "required_permission", length = 120)
    private String requiredPermission;

    @Column(name = "version", nullable = false, length = 32)
    private String version;

    @Column(name = "status", nullable = false, length = 32)
    private String status;

    @Column(name = "indexable", nullable = false)
    private boolean indexable;

    @Column(name = "title", nullable = false, columnDefinition = "TEXT")
    private String title;

    @Column(name = "canonical_url", columnDefinition = "TEXT")
    private String canonicalUrl;

    @Column(name = "source_path", nullable = false, columnDefinition = "TEXT")
    private String sourcePath;

    @Column(name = "content_sha256", nullable = false, length = 64)
    private String contentSha256;

    @Column(name = "effective_from")
    private OffsetDateTime effectiveFrom;

    @Column(name = "revoked_at")
    private OffsetDateTime revokedAt;

    @Column(name = "corpus_version", nullable = false, length = 120)
    private String corpusVersion;

    @Column(name = "body_markdown", nullable = false, columnDefinition = "TEXT")
    private String bodyMarkdown;
}
