package com.danasea.backend.modules.ai.infrastructure.persistence.entities;

import java.util.UUID;

import com.danasea.backend.shared.core.infrastructure.persistence.entities.BaseJpaEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.Setter;

/**
 * JPA mapping omits PostgreSQL-only generated {@code search_vector} column so H2 unit-test
 * Hibernate schema generation remains compatible while V67 + NamedParameterJdbcTemplate
 * owns full-text indexing in PostgreSQL.
 */
@Entity
@Getter
@Setter
@Table(name = "ai_knowledge_sections")
public class AiKnowledgeSectionJpaEntity extends BaseJpaEntity {

    @Column(name = "document_id", nullable = false)
    private UUID documentId;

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

    @Column(name = "section_id", nullable = false, length = 120)
    private String sectionId;

    @Column(name = "section_order", nullable = false)
    private int sectionOrder;

    @Column(name = "section_title", nullable = false, columnDefinition = "TEXT")
    private String sectionTitle;

    @Column(name = "content", nullable = false, columnDefinition = "TEXT")
    private String content;

    @Column(name = "normalized_title", nullable = false, columnDefinition = "TEXT")
    private String normalizedTitle;

    @Column(name = "normalized_content", nullable = false, columnDefinition = "TEXT")
    private String normalizedContent;
}
