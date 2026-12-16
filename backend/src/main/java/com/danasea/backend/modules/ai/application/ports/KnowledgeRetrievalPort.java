package com.danasea.backend.modules.ai.application.ports;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;

import com.danasea.backend.modules.ai.domain.models.KnowledgeAccessScope;
import com.danasea.backend.shared.i18n.SupportedLanguage;

public interface KnowledgeRetrievalPort {

    KnowledgeSearchResult search(KnowledgeSearchQuery query);

    Optional<KnowledgeDocumentView> findApprovedDocument(
            String docId,
            String locale,
            KnowledgeAccessScope scope);

    record KnowledgeSearchQuery(
            String query,
            SupportedLanguage language,
            KnowledgeAccessScope scope,
            int limit) {
        public KnowledgeSearchQuery {
            limit = limit <= 0 ? 5 : Math.min(limit, 5);
            scope = scope == null ? KnowledgeAccessScope.guest() : scope;
            language = language == null ? SupportedLanguage.VI : language;
        }
    }

    record KnowledgeSearchHit(
            String docId,
            String sectionId,
            String sectionTitle,
            String docTitle,
            String locale,
            String version,
            OffsetDateTime effectiveFrom,
            String canonicalUrl,
            String snippet,
            double score,
            boolean localeFallback) { }

    record KnowledgeSearchResult(
            String status,
            String requestedLocale,
            String resolvedLocale,
            String corpusVersion,
            List<KnowledgeSearchHit> hits,
            long latencyMs) { }

    record KnowledgeSectionView(
            String sectionId,
            String sectionTitle,
            String content) { }

    record KnowledgeDocumentView(
            String docId,
            String locale,
            String version,
            String title,
            OffsetDateTime effectiveFrom,
            String canonicalUrl,
            String corpusVersion,
            List<KnowledgeSectionView> sections) { }
}
