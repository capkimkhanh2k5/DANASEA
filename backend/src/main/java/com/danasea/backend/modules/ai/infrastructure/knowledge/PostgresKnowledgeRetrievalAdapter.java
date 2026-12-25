package com.danasea.backend.modules.ai.infrastructure.knowledge;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Supplier;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.danasea.backend.modules.ai.application.ports.KnowledgeRetrievalPort;
import com.danasea.backend.modules.ai.domain.models.KnowledgeAccessScope;
import com.danasea.backend.shared.i18n.SupportedLanguage;

/**
 * PostgreSQL full-text retrieval adapter enforcing strict {@link KnowledgeAccessScope} predicates
 * in SQL before top-k cutoff across primary queries, vi<->en fallback, and document inspection.
 */
@Repository
public class PostgresKnowledgeRetrievalAdapter implements KnowledgeRetrievalPort {

    private static final int SNIPPET_MAX_CHARS = 1200;
    private static final int RERANK_CANDIDATES = 20;

    private final NamedParameterJdbcTemplate jdbcTemplate;
    private final AiKnowledgeProperties properties;
    private final ObjectProvider<AiKnowledgeMetrics> metricsProvider;
    private PlatformTransactionManager transactionManager;

    public PostgresKnowledgeRetrievalAdapter(
            NamedParameterJdbcTemplate jdbcTemplate,
            AiKnowledgeProperties properties,
            ObjectProvider<AiKnowledgeMetrics> metricsProvider) {
        this.jdbcTemplate = jdbcTemplate;
        this.properties = properties;
        this.metricsProvider = metricsProvider;
    }

    @Autowired(required = false)
    public void setTransactionManager(PlatformTransactionManager transactionManager) {
        this.transactionManager = transactionManager;
    }

    @Override
    public KnowledgeSearchResult search(KnowledgeSearchQuery query) {
        long startNs = System.nanoTime();
        String requestedLocale = query.language() == SupportedLanguage.EN ? "en" : "vi";
        String fallbackLocale = "vi".equals(requestedLocale) ? "en" : "vi";
        KnowledgeAccessScope scope = query.scope();
        int limit = properties.boundedMaxResults(query.limit());

        if (!properties.isEnabledForRole(scope.role().name())) {
            long latencyMs = elapsedMs(startNs);
            recordMetrics(scope, requestedLocale, requestedLocale, "DISABLED", 0, latencyMs, null);
            return new KnowledgeSearchResult("DISABLED", requestedLocale, requestedLocale, null, List.of(), latencyMs);
        }

        String tsQuery = KnowledgeTextNormalizer.buildPostgresTsQuery(query.query());
        if (tsQuery.isBlank()) {
            long latencyMs = elapsedMs(startNs);
            recordMetrics(scope, requestedLocale, requestedLocale, "NO_MATCH", 0, latencyMs, null);
            return new KnowledgeSearchResult("NO_MATCH", requestedLocale, requestedLocale, null, List.of(), latencyMs);
        }

        return runWithRetrievalTimeout(() -> executeSearch(query, startNs, requestedLocale, fallbackLocale, scope, limit, tsQuery));
    }

    private KnowledgeSearchResult executeSearch(
            KnowledgeSearchQuery query,
            long startNs,
            String requestedLocale,
            String fallbackLocale,
            KnowledgeAccessScope scope,
            int limit,
            String tsQuery) {
        List<RowHit> primaryRows = queryLocale(query.query(), tsQuery, requestedLocale, scope, limit, false);
        double primaryBest = primaryRows.isEmpty() ? 0.0 : primaryRows.getFirst().relevanceScore();
        String resolvedLocale = requestedLocale;
        String status;
        List<RowHit> selectedRows = primaryRows;

        if (!primaryRows.isEmpty() && primaryBest >= 3.5) {
            status = "OK";
        } else {
            List<RowHit> fallbackRows = queryLocale(query.query(), tsQuery, fallbackLocale, scope, limit, true);
            double fallbackBest = fallbackRows.isEmpty() ? 0.0 : fallbackRows.getFirst().relevanceScore();
            if ((primaryRows.isEmpty() && !fallbackRows.isEmpty())
                    || (!fallbackRows.isEmpty() && fallbackBest >= primaryBest + 2.5)) {
                List<RowHit> translated = resolveRequestedLocaleTranslations(fallbackRows, requestedLocale, scope);
                boolean anyFallbackRemaining = translated.stream().anyMatch(row -> row.hit().localeFallback());
                selectedRows = translated;
                resolvedLocale = anyFallbackRemaining ? fallbackLocale : requestedLocale;
                status = anyFallbackRemaining ? "LOCALE_FALLBACK_AVAILABLE" : "OK";
            } else if (!primaryRows.isEmpty()) {
                status = "OK";
            } else {
                selectedRows = List.of();
                status = "NO_MATCH";
            }
        }

        String corpusVersion = selectedRows.isEmpty() ? null : selectedRows.getFirst().corpusVersion();
        List<KnowledgeSearchHit> hits = selectedRows.stream().map(RowHit::hit).toList();
        long latencyMs = elapsedMs(startNs);

        recordMetrics(scope, requestedLocale, resolvedLocale, status, hits.size(), latencyMs, corpusVersion);
        return new KnowledgeSearchResult(status, requestedLocale, resolvedLocale, corpusVersion, hits, latencyMs);
    }

    @Override
    public Optional<KnowledgeDocumentView> findApprovedDocument(
            String docId,
            String locale,
            KnowledgeAccessScope scope) {
        if (docId == null || docId.isBlank() || scope == null) {
            return Optional.empty();
        }
        if (!properties.isEnabledForRole(scope.role().name())) {
            return Optional.empty();
        }

        MapSqlParameterSource params = new MapSqlParameterSource();
        params.addValue("docId", docId.trim());

        StringBuilder sql = new StringBuilder("""
                SELECT d.id, d.doc_id, d.locale, d.version, d.title, d.effective_from,
                       d.canonical_url, d.corpus_version
                FROM ai_knowledge_documents d
                WHERE d.doc_id = :docId
                """);
        if (locale != null && !locale.isBlank()) {
            params.addValue("locale", locale.trim().toLowerCase(Locale.ROOT));
            sql.append(" AND d.locale = :locale");
        }
        sql.append(" AND ");
        appendScopePredicate(sql, params, scope);
        sql.append(" ORDER BY CASE WHEN d.locale = 'vi' THEN 0 ELSE 1 END LIMIT 1");

        List<DocumentHeader> headers = runWithRetrievalTimeout(() -> jdbcTemplate.query(sql.toString(), params, (rs, rowNum) -> new DocumentHeader(
                rs.getObject("id", UUID.class),
                rs.getString("doc_id"),
                rs.getString("locale"),
                rs.getString("version"),
                rs.getString("title"),
                rs.getObject("effective_from", OffsetDateTime.class),
                rs.getString("canonical_url"),
                rs.getString("corpus_version"))));

        if (headers.isEmpty()) {
            return Optional.empty();
        }
        DocumentHeader header = headers.getFirst();

        List<KnowledgeSectionView> sections = runWithRetrievalTimeout(() -> jdbcTemplate.query(
                """
                SELECT section_id, section_title, content
                FROM ai_knowledge_sections
                WHERE document_id = :documentId
                ORDER BY section_order ASC
                """,
                new MapSqlParameterSource("documentId", header.id()),
                (rs, rowNum) -> new KnowledgeSectionView(
                        rs.getString("section_id"),
                        rs.getString("section_title"),
                        rs.getString("content"))));

        return Optional.of(new KnowledgeDocumentView(
                header.docId(),
                header.locale(),
                header.version(),
                header.title(),
                header.effectiveFrom(),
                header.canonicalUrl(),
                header.corpusVersion(),
                sections));
    }

    private <T> T runWithRetrievalTimeout(Supplier<T> action) {
        if (transactionManager == null) {
            return action.get();
        }
        long timeoutMs = Math.max(1L, Math.min(properties.getRetrievalTimeoutMs(), 30_000L));
        TransactionTemplate tx = new TransactionTemplate(transactionManager);
        tx.setReadOnly(true);
        return tx.execute(status -> {
            applyPostgresStatementTimeout(timeoutMs);
            return action.get();
        });
    }

    private void applyPostgresStatementTimeout(long timeoutMs) {
        if (jdbcTemplate.getJdbcOperations() instanceof JdbcTemplate springJdbc && springJdbc.getDataSource() != null) {
            springJdbc.execute((Connection connection) -> {
                String product = connection.getMetaData().getDatabaseProductName();
                if (product != null && product.toLowerCase(Locale.ROOT).contains("postgres")) {
                    try (var stmt = connection.createStatement()) {
                        stmt.execute("SET LOCAL statement_timeout = " + timeoutMs);
                    }
                }
                return null;
            });
        }
    }

    private List<RowHit> queryLocale(
            String rawQuery,
            String tsQuery,
            String locale,
            KnowledgeAccessScope scope,
            int limit,
            boolean localeFallback) {
        int boundedLimit = Math.max(1, Math.min(limit, 5));
        MapSqlParameterSource params = new MapSqlParameterSource();
        params.addValue("locale", locale);
        params.addValue("tsQuery", tsQuery);
        params.addValue("candidateLimit", RERANK_CANDIDATES);

        StringBuilder sql = new StringBuilder("""
                SELECT d.doc_id,
                       s.section_id,
                       s.section_order,
                       s.section_title,
                       d.title AS doc_title,
                       d.locale,
                       d.version,
                       d.effective_from,
                       d.canonical_url,
                       d.corpus_version,
                       s.content,
                       s.normalized_title,
                       s.normalized_content,
                       ts_rank_cd(s.search_vector, to_tsquery('simple', :tsQuery)) AS rank_score
                FROM ai_knowledge_sections s
                JOIN ai_knowledge_documents d ON d.id = s.document_id
                WHERE d.locale = :locale
                  AND s.search_vector @@ to_tsquery('simple', :tsQuery)
                  AND
                """);
        appendScopePredicate(sql, params, scope);
        sql.append(" ORDER BY rank_score DESC, s.section_order ASC, d.doc_id ASC, s.section_id ASC LIMIT :candidateLimit");

        List<RowHit> rawHits = jdbcTemplate.query(sql.toString(), params, (rs, rowNum) -> mapRow(rs, localeFallback));
        record ScoredHit(double relevanceScore, RowHit row) { }
        List<ScoredHit> filtered = new ArrayList<>();
        for (RowHit row : rawHits) {
            double relevanceScore = KnowledgeTextNormalizer.relevanceScoreFromEnriched(
                    rawQuery, row.normalizedTitle(), row.normalizedContent());
            if (relevanceScore > 0.0) {
                filtered.add(new ScoredHit(relevanceScore, row));
            }
        }
        filtered.sort(Comparator.comparingDouble(ScoredHit::relevanceScore).reversed()
                .thenComparing(Comparator.comparingDouble((ScoredHit s) -> s.row().hit().score()).reversed())
                .thenComparingInt(s -> s.row().sectionOrder())
                .thenComparing(s -> s.row().hit().docId())
                .thenComparing(s -> s.row().hit().sectionId()));
        if (filtered.size() > 1) {
            double topScore = filtered.getFirst().relevanceScore();
            if (topScore >= 3.5) {
                double minAllowed = topScore * (topScore >= 10.0 ? 0.55 : 0.50);
                filtered = filtered.stream()
                        .filter(s -> s.relevanceScore() >= minAllowed)
                        .toList();
            }
        }
        return filtered.stream()
                .limit(boundedLimit)
                .map(s -> new RowHit(
                        s.row().corpusVersion(),
                        s.row().normalizedTitle(),
                        s.row().normalizedContent(),
                        s.row().sectionOrder(),
                        s.relevanceScore(),
                        s.row().hit()))
                .toList();
    }

    private List<RowHit> resolveRequestedLocaleTranslations(
            List<RowHit> fallbackRows,
            String requestedLocale,
            KnowledgeAccessScope scope) {
        if (fallbackRows.isEmpty() || requestedLocale == null || requestedLocale.isBlank()) {
            return fallbackRows;
        }
        List<String> docIds = fallbackRows.stream()
                .map(row -> row.hit().docId())
                .filter(id -> id != null && !id.isBlank())
                .distinct()
                .toList();
        if (docIds.isEmpty()) {
            return fallbackRows;
        }
        MapSqlParameterSource params = new MapSqlParameterSource();
        params.addValue("locale", requestedLocale);
        params.addValue("docIds", docIds);
        StringBuilder sql = new StringBuilder("""
                SELECT d.doc_id,
                       s.section_id,
                       s.section_order,
                       s.section_title,
                       d.title AS doc_title,
                       d.locale,
                       d.version,
                       d.effective_from,
                       d.canonical_url,
                       d.corpus_version,
                       s.content,
                       s.normalized_title,
                       s.normalized_content,
                       0.0::double precision AS rank_score
                FROM ai_knowledge_sections s
                JOIN ai_knowledge_documents d ON d.id = s.document_id
                WHERE d.locale = :locale
                  AND d.doc_id IN (:docIds)
                  AND
                """);
        appendScopePredicate(sql, params, scope);
        List<RowHit> translatedRows = jdbcTemplate.query(sql.toString(), params, (rs, rowNum) -> mapRow(rs, false));
        if (translatedRows.isEmpty()) {
            return fallbackRows;
        }
        Map<String, RowHit> byKey = new LinkedHashMap<>();
        for (RowHit tr : translatedRows) {
            byKey.putIfAbsent(tr.hit().docId() + "#" + tr.hit().sectionId(), tr);
        }
        List<RowHit> merged = new ArrayList<>(fallbackRows.size());
        for (RowHit orig : fallbackRows) {
            RowHit tr = byKey.get(orig.hit().docId() + "#" + orig.hit().sectionId());
            if (tr == null) {
                merged.add(orig);
            } else {
                KnowledgeSearchHit hit = new KnowledgeSearchHit(
                        tr.hit().docId(),
                        tr.hit().sectionId(),
                        tr.hit().sectionTitle(),
                        tr.hit().docTitle(),
                        tr.hit().locale(),
                        tr.hit().version(),
                        tr.hit().effectiveFrom(),
                        tr.hit().canonicalUrl(),
                        tr.hit().snippet(),
                        orig.hit().score(),
                        false);
                merged.add(new RowHit(
                        tr.corpusVersion(),
                        tr.normalizedTitle(),
                        tr.normalizedContent(),
                        tr.sectionOrder(),
                        orig.relevanceScore(),
                        hit));
            }
        }
        return merged;
    }

    private static void appendScopePredicate(
            StringBuilder sql,
            MapSqlParameterSource params,
            KnowledgeAccessScope scope) {
        params.addValue("allowedAudiences", scope.allowedAudiences());

        sql.append("""
                (
                    d.status = 'approved'
                    AND d.indexable = TRUE
                    AND d.revoked_at IS NULL
                    AND (d.effective_from IS NULL OR d.effective_from <= now())
                    AND d.audience IN (:allowedAudiences)
                """);

        switch (scope.role()) {
            case GUEST, CUSTOMER -> sql.append("""
                    AND d.audience = 'customer'
                    AND d.owner_vendor_id IS NULL
                    AND d.required_permission IS NULL
                    """);
            case VENDOR -> {
                if (scope.vendorId() == null) {
                    sql.append("""
                            AND (
                                (d.audience = 'customer' AND d.owner_vendor_id IS NULL AND d.required_permission IS NULL)
                                OR (d.audience = 'vendor' AND d.owner_vendor_id IS NULL AND d.required_permission IS NULL)
                            )
                            """);
                } else {
                    params.addValue("vendorId", scope.vendorId());
                    sql.append("""
                            AND (
                                (d.audience = 'customer' AND d.owner_vendor_id IS NULL AND d.required_permission IS NULL)
                                OR (d.audience = 'vendor' AND d.required_permission IS NULL AND (d.owner_vendor_id IS NULL OR d.owner_vendor_id = :vendorId))
                            )
                            """);
                }
            }
            case ADMIN -> {
                if (scope.permissions().isEmpty()) {
                    sql.append(" AND d.required_permission IS NULL ");
                } else {
                    params.addValue("permissions", new ArrayList<>(scope.permissions()));
                    sql.append(" AND (d.required_permission IS NULL OR d.required_permission IN (:permissions)) ");
                }
            }
        }
        sql.append(")");
    }

    private RowHit mapRow(ResultSet rs, boolean localeFallback) throws SQLException {
        String baseUrl = rs.getString("canonical_url");
        String sectionId = rs.getString("section_id");
        String resolvedUrl = buildSectionUrl(baseUrl, sectionId);
        String snippet = buildSnippet(rs.getString("content"));

        KnowledgeSearchHit hit = new KnowledgeSearchHit(
                rs.getString("doc_id"),
                sectionId,
                rs.getString("section_title"),
                rs.getString("doc_title"),
                rs.getString("locale"),
                rs.getString("version"),
                rs.getObject("effective_from", OffsetDateTime.class),
                resolvedUrl,
                snippet,
                rs.getDouble("rank_score"),
                localeFallback);

        return new RowHit(
                rs.getString("corpus_version"),
                rs.getString("normalized_title"),
                rs.getString("normalized_content"),
                rs.getInt("section_order"),
                0.0,
                hit);
    }

    private static String buildSectionUrl(String canonicalUrl, String sectionId) {
        if (canonicalUrl == null || canonicalUrl.isBlank()) {
            return null;
        }
        if (sectionId == null || sectionId.isBlank() || canonicalUrl.contains("#")) {
            return canonicalUrl;
        }
        return canonicalUrl + "#" + sectionId;
    }

    private static String buildSnippet(String content) {
        if (content == null || content.isBlank()) {
            return "";
        }
        String collapsed = content.replaceAll("\\s+", " ").trim();
        if (collapsed.length() <= SNIPPET_MAX_CHARS) {
            return collapsed;
        }
        int cut = collapsed.lastIndexOf(' ', SNIPPET_MAX_CHARS);
        if (cut < 120) {
            cut = SNIPPET_MAX_CHARS;
        }
        return collapsed.substring(0, cut).trim() + "...";
    }

    private static long elapsedMs(long startNs) {
        return Math.max(0L, (System.nanoTime() - startNs) / 1_000_000L);
    }

    private void recordMetrics(
            KnowledgeAccessScope scope,
            String requestedLocale,
            String resolvedLocale,
            String status,
            int hitCount,
            long latencyMs,
            String corpusVersion) {
        AiKnowledgeMetrics metrics = metricsProvider.getIfAvailable();
        if (metrics != null) {
            metrics.recordRetrieval(
                    scope.role().name(),
                    requestedLocale,
                    resolvedLocale,
                    status,
                    hitCount,
                    latencyMs,
                    corpusVersion);
        }
    }

    private record DocumentHeader(
            UUID id,
            String docId,
            String locale,
            String version,
            String title,
            OffsetDateTime effectiveFrom,
            String canonicalUrl,
            String corpusVersion) { }

    private record RowHit(
            String corpusVersion,
            String normalizedTitle,
            String normalizedContent,
            int sectionOrder,
            double relevanceScore,
            KnowledgeSearchHit hit) { }
}
