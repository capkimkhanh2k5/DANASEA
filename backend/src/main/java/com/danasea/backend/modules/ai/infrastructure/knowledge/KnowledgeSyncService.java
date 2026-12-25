package com.danasea.backend.modules.ai.infrastructure.knowledge;

import java.sql.Connection;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.danasea.backend.modules.ai.infrastructure.persistence.entities.AiKnowledgeCorpusSyncJpaEntity;
import com.danasea.backend.modules.ai.infrastructure.persistence.entities.AiKnowledgeDocumentJpaEntity;
import com.danasea.backend.modules.ai.infrastructure.persistence.entities.AiKnowledgeSectionJpaEntity;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiKnowledgeCorpusSyncRepository;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiKnowledgeDocumentRepository;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiKnowledgeSectionRepository;

/**
 * Validates the complete corpus in memory before applying transactional upserts and revocations,
 * guaranteeing a failed sync leaves the currently served corpus untouched.
 */
@Service
public class KnowledgeSyncService {

    private static final Logger log = LoggerFactory.getLogger(KnowledgeSyncService.class);
    private static final long KNOWLEDGE_SYNC_ADVISORY_LOCK_KEY = 847_291_042L;

    private final AiKnowledgeProperties properties;
    private final KnowledgeManifestLoader loader;
    private final KnowledgeMetadataValidator validator;
    private final JpaAiKnowledgeDocumentRepository documentRepository;
    private final JpaAiKnowledgeSectionRepository sectionRepository;
    private final JpaAiKnowledgeCorpusSyncRepository syncRepository;
    private AiKnowledgeMetrics metrics;
    private JdbcTemplate jdbcTemplate;

    @Autowired
    public KnowledgeSyncService(
            AiKnowledgeProperties properties,
            KnowledgeManifestLoader loader,
            KnowledgeMetadataValidator validator,
            JpaAiKnowledgeDocumentRepository documentRepository,
            JpaAiKnowledgeSectionRepository sectionRepository,
            JpaAiKnowledgeCorpusSyncRepository syncRepository) {
        this.properties = properties;
        this.loader = loader;
        this.validator = validator;
        this.documentRepository = documentRepository;
        this.sectionRepository = sectionRepository;
        this.syncRepository = syncRepository;
    }

    @Autowired(required = false)
    public void setMetrics(AiKnowledgeMetrics metrics) {
        this.metrics = metrics;
    }

    @Autowired(required = false)
    public void setJdbcTemplate(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    @Transactional
    public SyncReport syncNow() {
        KnowledgeManifestLoader.LoadedCorpus corpus;
        try {
            corpus = loader.load(properties.getSourceDir());
            validator.validate(corpus);
        } catch (RuntimeException ex) {
            if (metrics != null) {
                metrics.recordSync("failed");
            }
            throw ex;
        }

        acquireSyncAdvisoryLockIfPostgres();

        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        Map<String, AiKnowledgeDocumentJpaEntity> existingByKey = documentRepository.findAll().stream()
                .collect(Collectors.toMap(
                        doc -> doc.getDocId() + "|" + doc.getLocale(),
                        Function.identity()));

        Set<String> seenKeys = new HashSet<>();
        int totalSections = 0;

        for (KnowledgeManifestLoader.LoadedDocument doc : corpus.documents()) {
            String key = doc.compositeKey();
            seenKeys.add(key);

            AiKnowledgeDocumentJpaEntity entity = existingByKey.get(key);
            boolean isNew = entity == null;
            boolean contentChanged = isNew
                    || !Objects.equals(entity.getContentSha256(), doc.contentSha256())
                    || !Objects.equals(entity.getCorpusVersion(), corpus.corpusVersion())
                    || !Objects.equals(entity.getAudience(), doc.audience())
                    || !Objects.equals(entity.getOwnerVendorId(), doc.ownerVendorId())
                    || !Objects.equals(entity.getRequiredPermission(), doc.requiredPermission())
                    || entity.isIndexable() != doc.indexable();

            if (isNew) {
                entity = new AiKnowledgeDocumentJpaEntity();
                entity.setDocId(doc.docId());
                entity.setLocale(doc.locale());
            }

            boolean wasActive = !isNew && entity.isIndexable() && "approved".equals(entity.getStatus());
            boolean willBeActive = doc.indexable() && "approved".equals(doc.status());

            entity.setAudience(doc.audience());
            entity.setOwnerVendorId(doc.ownerVendorId());
            entity.setRequiredPermission(doc.requiredPermission());
            entity.setVersion(doc.version() == null ? "0.1" : doc.version());
            entity.setStatus(doc.status());
            entity.setIndexable(doc.indexable());
            entity.setTitle(doc.title());
            entity.setCanonicalUrl(doc.canonicalUrl());
            entity.setSourcePath(doc.sourcePath());
            entity.setContentSha256(doc.contentSha256());
            entity.setEffectiveFrom(doc.effectiveFrom());
            entity.setCorpusVersion(corpus.corpusVersion());
            entity.setBodyMarkdown(doc.bodyMarkdown());

            if (willBeActive) {
                entity.setRevokedAt(null);
            } else if (wasActive && entity.getRevokedAt() == null) {
                entity.setRevokedAt(now);
            }

            AiKnowledgeDocumentJpaEntity savedDoc = documentRepository.saveAndFlush(entity);

            if (contentChanged) {
                sectionRepository.deleteByDocumentId(savedDoc.getId());
                sectionRepository.flush();

                List<AiKnowledgeSectionJpaEntity> sectionEntities = new ArrayList<>();
                for (KnowledgeManifestLoader.LoadedSection sec : doc.sections()) {
                    AiKnowledgeSectionJpaEntity secEntity = new AiKnowledgeSectionJpaEntity();
                    secEntity.setDocumentId(savedDoc.getId());
                    secEntity.setDocId(doc.docId());
                    secEntity.setLocale(doc.locale());
                    secEntity.setAudience(doc.audience());
                    secEntity.setOwnerVendorId(doc.ownerVendorId());
                    secEntity.setRequiredPermission(doc.requiredPermission());
                    secEntity.setSectionId(sec.sectionId());
                    secEntity.setSectionOrder(sec.order());
                    secEntity.setSectionTitle(sec.sectionTitle());
                    secEntity.setContent(sec.content());
                    secEntity.setNormalizedTitle(KnowledgeTextNormalizer.enrichForIndex(sec.sectionTitle()));
                    secEntity.setNormalizedContent(KnowledgeTextNormalizer.enrichForIndex(sec.content()));
                    sectionEntities.add(secEntity);
                }
                sectionRepository.saveAll(sectionEntities);
                totalSections += sectionEntities.size();
            } else {
                totalSections += doc.sections().size();
            }
        }

        int revokedCount = 0;
        for (Map.Entry<String, AiKnowledgeDocumentJpaEntity> existing : existingByKey.entrySet()) {
            if (!seenKeys.contains(existing.getKey())) {
                AiKnowledgeDocumentJpaEntity obsolete = existing.getValue();
                if (obsolete.isIndexable() || !"revoked".equals(obsolete.getStatus())) {
                    obsolete.setStatus("revoked");
                    obsolete.setIndexable(false);
                    if (obsolete.getRevokedAt() == null) {
                        obsolete.setRevokedAt(now);
                    }
                    documentRepository.save(obsolete);
                    revokedCount++;
                }
            }
        }

        AiKnowledgeCorpusSyncJpaEntity syncLog = new AiKnowledgeCorpusSyncJpaEntity();
        syncLog.setCorpusVersion(corpus.corpusVersion());
        syncLog.setManifestSha256(corpus.manifestSha256());
        syncLog.setSourceOrigin(corpus.sourceOrigin());
        syncLog.setDocumentCount(corpus.documents().size());
        syncLog.setSectionCount(totalSections);
        syncLog.setStatus("SUCCESS");
        syncLog.setSyncedAt(now);
        syncRepository.save(syncLog);

        if (metrics != null) {
            metrics.recordSync("success");
        }
        log.info("AI knowledge corpus synced version={} origin={} documents={} sections={} revoked={}",
                corpus.corpusVersion(), corpus.sourceOrigin(), corpus.documents().size(), totalSections, revokedCount);

        return new SyncReport(
                corpus.corpusVersion(),
                corpus.manifestSha256(),
                corpus.sourceOrigin(),
                corpus.documents().size(),
                totalSections,
                revokedCount);
    }

    private void acquireSyncAdvisoryLockIfPostgres() {
        if (jdbcTemplate == null || jdbcTemplate.getDataSource() == null) {
            return;
        }
        jdbcTemplate.execute((Connection connection) -> {
            String product = connection.getMetaData().getDatabaseProductName();
            if (product != null && product.toLowerCase(Locale.ROOT).contains("postgres")) {
                try (var stmt = connection.prepareStatement("SELECT pg_advisory_xact_lock(?)")) {
                    stmt.setLong(1, KNOWLEDGE_SYNC_ADVISORY_LOCK_KEY);
                    stmt.execute();
                }
            }
            return null;
        });
    }

    public record SyncReport(
            String corpusVersion,
            String manifestSha256,
            String sourceOrigin,
            int documentCount,
            int sectionCount,
            int revokedCount) { }
}
