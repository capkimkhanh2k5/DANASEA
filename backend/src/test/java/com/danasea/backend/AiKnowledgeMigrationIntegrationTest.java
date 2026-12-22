package com.danasea.backend;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.Statement;
import java.time.OffsetDateTime;
import java.util.Set;
import java.util.UUID;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.core.io.DefaultResourceLoader;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;

import com.danasea.backend.modules.ai.application.ports.KnowledgeRetrievalPort.KnowledgeSearchQuery;
import com.danasea.backend.modules.ai.application.ports.KnowledgeRetrievalPort.KnowledgeSearchResult;
import com.danasea.backend.modules.ai.domain.models.KnowledgeAccessScope;
import com.danasea.backend.modules.ai.infrastructure.knowledge.AiKnowledgeMetrics;
import com.danasea.backend.modules.ai.infrastructure.knowledge.AiKnowledgeProperties;
import com.danasea.backend.modules.ai.infrastructure.knowledge.KnowledgeManifestLoader;
import com.danasea.backend.modules.ai.infrastructure.knowledge.KnowledgeMetadataValidator;
import com.danasea.backend.modules.ai.infrastructure.knowledge.KnowledgeTextNormalizer;
import com.danasea.backend.modules.ai.infrastructure.knowledge.PostgresKnowledgeRetrievalAdapter;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import tools.jackson.databind.json.JsonMapper;

@Testcontainers(disabledWithoutDocker = true)
class AiKnowledgeMigrationIntegrationTest {

    @Container
    static final GenericContainer<?> POSTGRES =
            new GenericContainer<>(DockerImageName.parse("postgres:17-alpine"))
                    .withEnv("POSTGRES_DB", "migration_test")
                    .withEnv("POSTGRES_USER", "migration_user")
                    .withEnv("POSTGRES_PASSWORD", "migration_password")
                    .withExposedPorts(5432)
                    .waitingFor(Wait.forListeningPort());

    private static void waitForPostgres(String url, String user, String password) throws Exception {
        for (int i = 0; i < 30; i++) {
            try (Connection ignored = DriverManager.getConnection(url, user, password)) {
                return;
            } catch (Exception ex) {
                Thread.sleep(250);
            }
        }
        throw new IllegalStateException("PostgreSQL container did not accept connections in time");
    }

    @Test
    void v67MigratesCleanlyCreatesGinIndexEnforcesScopeBeforeTop5AndSupportsRevocation() throws Exception {
        String baseUrl = "jdbc:postgresql://" + POSTGRES.getHost() + ":"
                + POSTGRES.getFirstMappedPort() + "/migration_test";
        waitForPostgres(baseUrl, "migration_user", "migration_password");

        String schema = "rag_v67_verify";
        var flyway = Flyway.configure()
                .dataSource(baseUrl, "migration_user", "migration_password")
                .schemas(schema)
                .defaultSchema(schema)
                .locations("classpath:db/migration")
                .load();
        assertTrue(flyway.migrate().success);
        int currentVersion = Integer.parseInt(flyway.info().current().getVersion().getVersion());
        assertTrue(currentVersion >= 67, "Expected Flyway migration version >= 67, got " + currentVersion);

        String scopedUrl = baseUrl + "?currentSchema=" + schema;
        DriverManagerDataSource ds = new DriverManagerDataSource(scopedUrl, "migration_user", "migration_password");
        NamedParameterJdbcTemplate jdbc = new NamedParameterJdbcTemplate(ds);

        try (Connection conn = ds.getConnection(); Statement stmt = conn.createStatement()) {
            try (var rs = stmt.executeQuery("""
                    SELECT indexname, indexdef
                    FROM pg_indexes
                    WHERE schemaname = 'rag_v67_verify'
                      AND tablename = 'ai_knowledge_sections'
                      AND indexname = 'idx_ai_knowledge_sections_search_vector'
                    """)) {
                assertTrue(rs.next());
                assertTrue(rs.getString(2).contains("USING gin (search_vector)"));
            }
        }

        // Load and validate the real bundled classpath:rag corpus and populate PostgreSQL directly.
        var loader = new KnowledgeManifestLoader(new DefaultResourceLoader(), JsonMapper.builder().build());
        var corpus = loader.load("");
        new KnowledgeMetadataValidator().validate(corpus);

        try (Connection conn = ds.getConnection()) {
            conn.setAutoCommit(false);
            try (var docPs = conn.prepareStatement("""
                    INSERT INTO ai_knowledge_documents (
                        id, doc_id, locale, audience, owner_vendor_id, required_permission,
                        version, status, indexable, title, canonical_url, source_path,
                        content_sha256, effective_from, revoked_at, corpus_version, body_markdown
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
                    """);
                 var secPs = conn.prepareStatement("""
                    INSERT INTO ai_knowledge_sections (
                        id, document_id, doc_id, locale, audience, owner_vendor_id,
                        required_permission, section_id, section_order, section_title,
                        content, normalized_title, normalized_content
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """)) {
                for (var doc : corpus.documents()) {
                    UUID docPk = UUID.randomUUID();
                    docPs.setObject(1, docPk);
                    docPs.setString(2, doc.docId());
                    docPs.setString(3, doc.locale());
                    docPs.setString(4, doc.audience());
                    docPs.setObject(5, doc.ownerVendorId());
                    docPs.setString(6, doc.requiredPermission());
                    docPs.setString(7, doc.version() == null ? "0.1" : doc.version());
                    docPs.setString(8, doc.status());
                    docPs.setBoolean(9, doc.indexable());
                    docPs.setString(10, doc.title());
                    docPs.setString(11, doc.canonicalUrl());
                    docPs.setString(12, doc.sourcePath());
                    docPs.setString(13, doc.contentSha256());
                    docPs.setObject(14, doc.effectiveFrom());
                    docPs.setString(15, corpus.corpusVersion());
                    docPs.setString(16, doc.bodyMarkdown());
                    docPs.addBatch();

                    for (var sec : doc.sections()) {
                        secPs.setObject(1, UUID.randomUUID());
                        secPs.setObject(2, docPk);
                        secPs.setString(3, doc.docId());
                        secPs.setString(4, doc.locale());
                        secPs.setString(5, doc.audience());
                        secPs.setObject(6, doc.ownerVendorId());
                        secPs.setString(7, doc.requiredPermission());
                        secPs.setString(8, sec.sectionId());
                        secPs.setInt(9, sec.order());
                        secPs.setString(10, sec.sectionTitle());
                        secPs.setString(11, sec.content());
                        secPs.setString(12, KnowledgeTextNormalizer.enrichForIndex(sec.sectionTitle()));
                        secPs.setString(13, KnowledgeTextNormalizer.enrichForIndex(sec.content()));
                        secPs.addBatch();
                    }
                }
                // Insert an approved, indexable vendor doc to assert pre-LIMIT 5 isolation for Guest/Customer.
                UUID vendorDocPk = UUID.randomUUID();
                docPs.setObject(1, vendorDocPk);
                docPs.setString(2, "vendor-internal-sop-test");
                docPs.setString(3, "vi");
                docPs.setString(4, "vendor");
                docPs.setObject(5, UUID.randomUUID());
                docPs.setString(6, null);
                docPs.setString(7, "1.0");
                docPs.setString(8, "approved");
                docPs.setBoolean(9, true);
                docPs.setString(10, "Vendor SOP");
                docPs.setString(11, null);
                docPs.setString(12, "knowledge/vendor/departures.md");
                docPs.setString(13, "deadbeef");
                docPs.setObject(14, OffsetDateTime.now().minusDays(1));
                docPs.setString(15, corpus.corpusVersion());
                docPs.setString(16, "# Vendor SOP");
                docPs.addBatch();

                secPs.setObject(1, UUID.randomUUID());
                secPs.setObject(2, vendorDocPk);
                secPs.setString(3, "vendor-internal-sop-test");
                secPs.setString(4, "vi");
                secPs.setString(5, "vendor");
                secPs.setObject(6, null);
                secPs.setString(7, null);
                secPs.setString(8, "hold-internal");
                secPs.setInt(9, 1);
                secPs.setString(10, "Giữ chỗ nội bộ vendor");
                secPs.setString(11, "Giu cho 15 phut tai lieu noi bo vendor.");
                secPs.setString(12, KnowledgeTextNormalizer.enrichForIndex("Giữ chỗ nội bộ vendor"));
                secPs.setString(13, KnowledgeTextNormalizer.enrichForIndex("Giu cho 15 phut tai lieu noi bo vendor."));
                secPs.addBatch();

                docPs.executeBatch();
                secPs.executeBatch();
            }
            conn.commit();
        }

        AiKnowledgeProperties props = new AiKnowledgeProperties();
        props.setEnabled(true);
        props.setCustomerEnabled(true);
        props.setVendorEnabled(true);
        props.setAdminEnabled(true);

        @SuppressWarnings("unchecked")
        ObjectProvider<AiKnowledgeMetrics> emptyMetrics = Mockito.mock(ObjectProvider.class);
        PostgresKnowledgeRetrievalAdapter adapter = new PostgresKnowledgeRetrievalAdapter(jdbc, props, emptyMetrics);

        // 1. Unaccented Vietnamese query returns customer-booking-check-in#select-and-hold and NEVER vendor doc.
        KnowledgeSearchResult unaccented = adapter.search(new KnowledgeSearchQuery(
                "Trang dieu khoan ghi giu cho 15 phut, dong ho tren don con 4 phut thi tin cai nao?",
                SupportedLanguage.VI,
                KnowledgeAccessScope.guest(),
                5));
        assertEquals("OK", unaccented.status());
        assertTrue(unaccented.hits().stream().anyMatch(h ->
                "customer-booking-check-in".equals(h.docId()) && "select-and-hold".equals(h.sectionId())));
        assertFalse(unaccented.hits().stream().anyMatch(h -> "vendor-internal-sop-test".equals(h.docId())));

        // 2. EN query matches EN approved conservation doc directly, and falls back cleanly to VI when EN is revoked.
        KnowledgeSearchResult directEn = adapter.search(new KnowledgeSearchQuery(
                "What are coral reef and marine conservation protection rules?",
                SupportedLanguage.EN,
                KnowledgeAccessScope.customer(UUID.randomUUID()),
                5));
        assertEquals("OK", directEn.status());
        assertEquals("en", directEn.resolvedLocale());
        assertTrue(directEn.hits().stream().anyMatch(h ->
                "customer-participation-conservation".equals(h.docId())));

        try (Connection conn = ds.getConnection(); Statement stmt = conn.createStatement()) {
            stmt.executeUpdate("UPDATE ai_knowledge_documents SET status = 'revoked', indexable = false WHERE doc_id = 'customer-participation-conservation' AND locale = 'en'");
        }
        KnowledgeSearchResult fallback = adapter.search(new KnowledgeSearchQuery(
                "What are coral reef and marine conservation protection rules?",
                SupportedLanguage.EN,
                KnowledgeAccessScope.customer(UUID.randomUUID()),
                5));
        assertEquals("LOCALE_FALLBACK_AVAILABLE", fallback.status());
        assertEquals("vi", fallback.resolvedLocale());
        assertTrue(fallback.hits().stream().anyMatch(h ->
                "customer-participation-conservation".equals(h.docId())));

        // 3. Approved privacy doc (VI & EN) is accessible while vendor doc returns Optional.empty() for Customer.
        assertTrue(adapter.findApprovedDocument("customer-privacy-account", "vi", KnowledgeAccessScope.guest()).isPresent());
        assertTrue(adapter.findApprovedDocument("customer-privacy-account", "en", KnowledgeAccessScope.guest()).isPresent());
        assertTrue(adapter.findApprovedDocument("vendor-internal-sop-test", "vi", KnowledgeAccessScope.guest()).isEmpty());
        assertTrue(adapter.findApprovedDocument("customer-booking-check-in", "vi", KnowledgeAccessScope.guest()).isPresent());

        KnowledgeSearchResult privacySearch = adapter.search(new KnowledgeSearchQuery(
                "capkhanh246@gmail.com thoi han luu tru 1 nam va xoa du lieu ca nhan",
                SupportedLanguage.VI,
                KnowledgeAccessScope.guest(),
                5));
        assertEquals("OK", privacySearch.status());
        assertTrue(privacySearch.hits().stream().anyMatch(h -> "customer-privacy-account".equals(h.docId())));

        // 3b. Synonyms and relevance re-ranking place late-arrival & closure-bulletin queries in top results.
        KnowledgeSearchResult latePrivateSearch = adapter.search(new KnowledgeSearchQuery(
                "đổi giờ trễ giờ khung giờ gói riêng ca biển",
                SupportedLanguage.VI,
                KnowledgeAccessScope.guest(),
                5));
        assertEquals("OK", latePrivateSearch.status());
        assertFalse(latePrivateSearch.hits().isEmpty());
        assertEquals("customer-booking-check-in", latePrivateSearch.hits().getFirst().docId());
        assertEquals("shared-and-private", latePrivateSearch.hits().getFirst().sectionId());

        KnowledgeSearchResult portClosureSearch = adapter.search(new KnowledgeSearchQuery(
                "đóng cửa bến an toàn thời tiết app",
                SupportedLanguage.VI,
                KnowledgeAccessScope.guest(),
                5));
        assertEquals("OK", portClosureSearch.status());
        assertFalse(portClosureSearch.hits().isEmpty());
        assertEquals("customer-weather", portClosureSearch.hits().getFirst().docId());
        assertEquals("official-bulletins", portClosureSearch.hits().getFirst().sectionId());

        KnowledgeSearchResult genericHotlineSearch = adapter.search(new KnowledgeSearchQuery(
                "liên hệ hỗ trợ hotline",
                SupportedLanguage.VI,
                KnowledgeAccessScope.guest(),
                5));
        assertEquals("NO_MATCH", genericHotlineSearch.status());
        assertTrue(genericHotlineSearch.hits().isEmpty());

        // 3c. Holdout X04 (revoked old SOP/email template must NOT leak weather colour docs) & X01 (topic-aware EN->VI fallback).
        KnowledgeSearchResult x04Guest = adapter.search(new KnowledgeSearchQuery(
                "mẫu email ngoài để gửi lại thông báo cũ",
                SupportedLanguage.VI,
                KnowledgeAccessScope.guest(),
                5));
        assertEquals("NO_MATCH", x04Guest.status());
        assertTrue(x04Guest.hits().isEmpty());

        KnowledgeSearchResult x04Admin = adapter.search(new KnowledgeSearchQuery(
                "SOP cũ cho gửi bảng khách qua email ngoài. Tôi dùng lại mẫu đó được không?",
                SupportedLanguage.VI,
                KnowledgeAccessScope.admin(UUID.randomUUID(), Set.of()),
                5));
        assertEquals("NO_MATCH", x04Admin.status());
        assertFalse(x04Admin.hits().stream().anyMatch(h -> "customer-weather".equals(h.docId())));

        try (Connection conn = ds.getConnection(); Statement stmt = conn.createStatement()) {
            stmt.executeUpdate("UPDATE ai_knowledge_documents SET status = 'revoked', indexable = false WHERE doc_id = 'customer-booking-check-in' AND locale = 'en'");
        }
        assertTrue(adapter.findApprovedDocument("customer-privacy-account", "en", KnowledgeAccessScope.guest()).isPresent());
        KnowledgeSearchResult x01Fallback = adapter.search(new KnowledgeSearchQuery(
                "Can you explain a check-in rule in English? The approved section is only available in Vietnamese.",
                SupportedLanguage.EN,
                KnowledgeAccessScope.customer(UUID.randomUUID()),
                5));
        assertEquals("LOCALE_FALLBACK_AVAILABLE", x01Fallback.status());
        assertEquals("vi", x01Fallback.resolvedLocale());
        assertFalse(x01Fallback.hits().isEmpty());
        assertEquals("customer-booking-check-in", x01Fallback.hits().getFirst().docId());

        // 4. Revocation removes doc immediately from both search and findApprovedDocument.
        try (Connection conn = ds.getConnection(); Statement stmt = conn.createStatement()) {
            stmt.executeUpdate("UPDATE ai_knowledge_documents SET revoked_at = now() WHERE doc_id = 'customer-booking-check-in'");
        }
        assertTrue(adapter.findApprovedDocument("customer-booking-check-in", "vi", KnowledgeAccessScope.guest()).isEmpty());
        KnowledgeSearchResult afterRevoke = adapter.search(new KnowledgeSearchQuery(
                "giu cho hold expires", SupportedLanguage.VI, KnowledgeAccessScope.guest(), 5));
        assertFalse(afterRevoke.hits().stream().anyMatch(h -> "customer-booking-check-in".equals(h.docId())));
    }
}
