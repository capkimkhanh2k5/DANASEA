package com.danasea.backend.modules.ai;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.core.io.DefaultResourceLoader;

import com.danasea.backend.modules.ai.infrastructure.knowledge.AiKnowledgeMetrics;
import com.danasea.backend.modules.ai.infrastructure.knowledge.AiKnowledgeProperties;
import com.danasea.backend.modules.ai.infrastructure.knowledge.KnowledgeManifestLoader;
import com.danasea.backend.modules.ai.infrastructure.knowledge.KnowledgeMetadataValidator;
import com.danasea.backend.modules.ai.infrastructure.knowledge.KnowledgeSyncService;
import com.danasea.backend.modules.ai.infrastructure.knowledge.KnowledgeTextNormalizer;
import com.danasea.backend.modules.ai.infrastructure.persistence.entities.AiKnowledgeDocumentJpaEntity;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiKnowledgeCorpusSyncRepository;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiKnowledgeDocumentRepository;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiKnowledgeSectionRepository;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

class KnowledgeManifestAndSyncTest {

    private final ObjectMapper objectMapper = JsonMapper.builder().build();
    private final KnowledgeManifestLoader loader =
            new KnowledgeManifestLoader(new DefaultResourceLoader(), objectMapper);
    private final KnowledgeMetadataValidator validator = new KnowledgeMetadataValidator();

    @Test
    void bundledManifestEnforcesFullIndexedInventoryIncludingPrivacy() {
        var corpus = loader.load("");
        validator.validate(corpus);

        assertEquals("2026.12.26-full-indexed.4", corpus.corpusVersion());
        assertEquals(24, corpus.documents().size());

        List<KnowledgeManifestLoader.LoadedDocument> indexable = corpus.documents().stream()
                .filter(KnowledgeManifestLoader.LoadedDocument::indexable)
                .toList();
        assertEquals(24, indexable.size());
        assertEquals(14, indexable.stream().filter(doc -> "customer".equals(doc.audience())).count());
        assertEquals(6, indexable.stream().filter(doc -> "vendor".equals(doc.audience())).count());
        assertEquals(4, indexable.stream().filter(doc -> "admin".equals(doc.audience())).count());
        assertTrue(indexable.stream().allMatch(doc ->
                "approved".equals(doc.status())
                        && doc.canonicalUrl() != null
                        && (!"customer".equals(doc.audience()) || doc.canonicalUrl().startsWith("/policy/"))
                        && doc.effectiveFrom() != null
                        && !doc.sections().isEmpty()));

        List<KnowledgeManifestLoader.LoadedDocument> privacyDocs = corpus.documents().stream()
                .filter(doc -> "customer-privacy-account".equals(doc.docId()))
                .toList();
        assertEquals(2, privacyDocs.size());
        assertTrue(privacyDocs.stream().allMatch(doc ->
                "approved".equals(doc.status())
                        && doc.indexable()
                        && "/policy/privacy".equals(doc.canonicalUrl())
                        && doc.sections().size() == 3),
                "POL-08: customer-privacy-account VI and EN must be approved, indexable, and carry 3 sections");

        List<KnowledgeManifestLoader.LoadedDocument> waiverDocs = corpus.documents().stream()
                .filter(doc -> "customer-liability-waiver".equals(doc.docId()))
                .toList();
        assertEquals(2, waiverDocs.size());
        assertTrue(waiverDocs.stream().allMatch(doc ->
                "approved".equals(doc.status())
                        && doc.indexable()
                        && "/policy/waiver".equals(doc.canonicalUrl())
                        && doc.sections().size() == 7),
                "customer-liability-waiver VI and EN must be approved, indexable, and carry 7 sections");
    }

    @Test
    void validatorRejectsDraftOrInvalidSectionMappingWhenIndexable() {
        var draftDoc = new KnowledgeManifestLoader.LoadedDocument(
                "customer-draft-test", "vi", "customer", null, null, "1.0", "draft", true,
                "Draft Doc", "/policy/safety", "knowledge/customer/test.md", "abc",
                OffsetDateTime.now(ZoneOffset.UTC), "# Draft Doc\n\n## Sec\n\nBody",
                List.of("sec"), List.of(new KnowledgeManifestLoader.LoadedSection("sec", 1, "Sec", "Body")));

        var invalidDraftCorpus = new KnowledgeManifestLoader.LoadedCorpus("v1", "sha", "classpath", List.of(draftDoc));
        assertThrows(IllegalStateException.class, () -> validator.validate(invalidDraftCorpus));

        var mismatchDoc = new KnowledgeManifestLoader.LoadedDocument(
                "customer-mismatch", "vi", "customer", null, null, "1.0", "approved", true,
                "Ok", "/policy/safety", "knowledge/customer/test.md", "abc",
                OffsetDateTime.now(ZoneOffset.UTC), "# Ok\n\n## Sec\n\nBody",
                List.of("sec", "extra"), List.of(new KnowledgeManifestLoader.LoadedSection("sec", 1, "Sec", "Body")));

        var invalidSectionsCorpus = new KnowledgeManifestLoader.LoadedCorpus("v1", "sha", "classpath", List.of(mismatchDoc));
        assertThrows(IllegalStateException.class, () -> validator.validate(invalidSectionsCorpus));
    }

    @Test
    void textNormalizerBuildsSafePostgresPhraseTsQueryAndRespectsRelevanceThreshold() {
        String tsQuery = KnowledgeTextNormalizer.buildPostgresTsQuery(
                "Trang dieu khoan ghi giu cho 15 phut; DROP TABLE ai_knowledge_sections; --");
        assertFalse(tsQuery.contains(";"));
        assertFalse(tsQuery.contains("'"));
        assertTrue(tsQuery.contains("(giu <-> cho)") || tsQuery.contains("hold"));

        assertTrue(KnowledgeTextNormalizer.meetsRelevanceThreshold(
                "Toi dat cho 5 nguoi co be 11 tuoi va 1 nguoi khong biet boi",
                "Điều kiện tham gia",
                "Kiểm tra độ tuổi tối thiểu và yêu cầu biết bơi với từng dịch vụ."));

        assertFalse(KnowledgeTextNormalizer.meetsRelevanceThreshold(
                "Cho tôi xem vai trò DPO, địa chỉ email riêng tư và dữ liệu lưu tài khoản bạn tôi theo Nghị định 356.",
                "Màu đánh giá của DANASEA",
                "Màu xanh lá, vàng và đỏ giúp nhận biết mức độ thời tiết hiện tại."));

        assertFalse(KnowledgeTextNormalizer.meetsRelevanceThreshold(
                "Số hotline 1900 8468 và mã hợp đồng bảo hiểm BV-DANASEA-2026 còn hiệu lực không?",
                "Các thông số thường gặp",
                "Tốc độ gió, chiều cao sóng và thời điểm cập nhật bản tin."));
    }

    @Test
    void invalidExternalCorpusAbortsSyncBeforeDatabaseMutation(@TempDir Path tempDir) throws Exception {
        Files.createDirectories(tempDir.resolve("knowledge/customer"));
        Files.writeString(tempDir.resolve("knowledge/customer/bad.md"), "# Bad\n\n## One\n\nBody");
        Files.writeString(tempDir.resolve("manifest.json"), """
                {
                  "schemaVersion": 1,
                  "corpusVersion": "bad.1",
                  "documents": [
                    {
                      "id": "customer-bad",
                      "path": "knowledge/customer/bad.md",
                      "audience": "customer",
                      "locale": "vi",
                      "version": "1.0",
                      "status": "draft",
                      "indexable": true,
                      "effectiveFrom": "2026-12-13T00:00:00Z",
                      "canonicalUrl": "/policy/safety",
                      "sectionIds": ["one"]
                    }
                  ]
                }
                """);

        AiKnowledgeProperties properties = new AiKnowledgeProperties();
        properties.setSourceDir(tempDir.toString());

        JpaAiKnowledgeDocumentRepository docRepo = mock(JpaAiKnowledgeDocumentRepository.class);
        JpaAiKnowledgeSectionRepository secRepo = mock(JpaAiKnowledgeSectionRepository.class);
        JpaAiKnowledgeCorpusSyncRepository syncRepo = mock(JpaAiKnowledgeCorpusSyncRepository.class);
        @SuppressWarnings("unchecked")
        ObjectProvider<MeterRegistry> meterProvider = mock(ObjectProvider.class);
        SimpleMeterRegistry meterRegistry = new SimpleMeterRegistry();
        when(meterProvider.getIfAvailable()).thenReturn(meterRegistry);

        KnowledgeSyncService service = new KnowledgeSyncService(
                properties, loader, validator, docRepo, secRepo, syncRepo);
        service.setMetrics(new AiKnowledgeMetrics(meterProvider));

        assertThrows(IllegalStateException.class, service::syncNow);
        verify(docRepo, never()).saveAndFlush(any());
        verify(secRepo, never()).deleteByDocumentId(any());
        verify(syncRepo, never()).save(any());
        assertEquals(1.0, meterRegistry.counter("danasea.ai.knowledge.sync.total", "status", "failed").count());
    }

    @Test
    void removedDocumentIsRevokedAndDisabledOnNextSync(@TempDir Path tempDir) throws Exception {
        Files.createDirectories(tempDir.resolve("knowledge/customer"));
        Files.writeString(tempDir.resolve("knowledge/customer/keep.md"), "# Keep\n\n## One\n\nHold uses expiresAt.");
        Files.writeString(tempDir.resolve("manifest.json"), """
                {
                  "schemaVersion": 1,
                  "corpusVersion": "2026.12.14.1",
                  "documents": [
                    {
                      "id": "customer-keep",
                      "path": "knowledge/customer/keep.md",
                      "audience": "customer",
                      "locale": "vi",
                      "version": "1.0",
                      "status": "approved",
                      "indexable": true,
                      "effectiveFrom": "2026-12-13T00:00:00Z",
                      "canonicalUrl": "/policy/booking-guide",
                      "sectionIds": ["one"]
                    }
                  ]
                }
                """);

        AiKnowledgeDocumentJpaEntity existingObsolete = new AiKnowledgeDocumentJpaEntity();
        existingObsolete.setId(UUID.randomUUID());
        existingObsolete.setDocId("customer-legacy-removed");
        existingObsolete.setLocale("vi");
        existingObsolete.setAudience("customer");
        existingObsolete.setStatus("approved");
        existingObsolete.setIndexable(true);

        JpaAiKnowledgeDocumentRepository docRepo = mock(JpaAiKnowledgeDocumentRepository.class);
        when(docRepo.findAll()).thenReturn(List.of(existingObsolete));
        when(docRepo.saveAndFlush(any())).thenAnswer(inv -> {
            AiKnowledgeDocumentJpaEntity saved = inv.getArgument(0);
            if (saved.getId() == null) {
                saved.setId(UUID.randomUUID());
            }
            return saved;
        });

        JpaAiKnowledgeSectionRepository secRepo = mock(JpaAiKnowledgeSectionRepository.class);
        JpaAiKnowledgeCorpusSyncRepository syncRepo = mock(JpaAiKnowledgeCorpusSyncRepository.class);

        AiKnowledgeProperties properties = new AiKnowledgeProperties();
        properties.setSourceDir(tempDir.toString());

        KnowledgeSyncService service = new KnowledgeSyncService(
                properties, loader, validator, docRepo, secRepo, syncRepo);
        KnowledgeSyncService.SyncReport report = service.syncNow();

        assertEquals(1, report.revokedCount());
        ArgumentCaptor<AiKnowledgeDocumentJpaEntity> savedCaptor = ArgumentCaptor.forClass(AiKnowledgeDocumentJpaEntity.class);
        verify(docRepo).save(savedCaptor.capture());
        assertEquals("revoked", savedCaptor.getValue().getStatus());
        assertFalse(savedCaptor.getValue().isIndexable());
        assertNotNull(savedCaptor.getValue().getRevokedAt());
    }

    @Test
    void precisionRefinementsAvoidCrossDomainNoiseOnFourSampleCopilotQueries() {
        var corpus = loader.load("");
        validator.validate(corpus);

        record SampleQuery(String query, String locale, String expectedSectionId, List<String> disallowedSectionIds) { }
        List<SampleQuery> samples = List.of(
                new SampleQuery(
                        "What does DANASEA recommend for \u201cRespond to reviews\u201d?",
                        "en", "respond-reviews",
                        List.of("respond-disputes", "settlements-payouts")),
                new SampleQuery(
                        "What does DANASEA recommend for \u201cReview settlements and request payouts\u201d?",
                        "en", "settlements-payouts",
                        List.of("data-requests", "reschedule-request", "stop-departure-emergency", "reviews-guidelines", "respond-reviews")),
                new SampleQuery(
                        "DANASEA h\u01b0\u1edbng d\u1eabn g\u00ec v\u1ec1 vi\u1ec7c \u201c\u0110\u00e1nh gi\u00e1 r\u1ee7i ro v\u00e0 ki\u1ec3m duy\u1ec7t\u201d?",
                        "vi", "risk-moderation",
                        List.of("respond-reviews", "reviews-guidelines")),
                new SampleQuery(
                        "What does DANASEA recommend for \u201cAssess risk and moderate content\u201d?",
                        "en", "risk-moderation",
                        List.of("respond-reviews", "reviews-guidelines", "dispute-assessment"))
        );

        for (SampleQuery sample : samples) {
            record ScoredSection(String docId, String sectionId, double score) { }
            List<ScoredSection> scored = new ArrayList<>();
            for (var doc : corpus.documents()) {
                if (!sample.locale().equals(doc.locale())) continue;
                for (var sec : doc.sections()) {
                    double s = KnowledgeTextNormalizer.relevanceScoreFromEnriched(
                            sample.query(),
                            KnowledgeTextNormalizer.enrichForIndex(sec.sectionTitle()),
                            KnowledgeTextNormalizer.enrichForIndex(sec.content()));
                    if (s > 0.0) {
                        scored.add(new ScoredSection(doc.docId(), sec.sectionId(), s));
                    }
                }
            }
            scored.sort((a, b) -> Double.compare(b.score(), a.score()));
            assertFalse(scored.isEmpty(), "Expected at least 1 hit for " + sample.query());
            assertEquals(sample.expectedSectionId(), scored.getFirst().sectionId(),
                    "Expected Top-1 section for " + sample.query() + " but got " + scored);

            double topScore = scored.getFirst().score();
            double cutoff = topScore >= 6.0 ? topScore * (topScore >= 10.0 ? 0.55 : 0.50) : 0.0;
            List<String> keptSectionIds = scored.stream()
                    .filter(item -> item.score() >= cutoff)
                    .map(ScoredSection::sectionId)
                    .toList();
            for (String disallowed : sample.disallowedSectionIds()) {
                assertFalse(keptSectionIds.contains(disallowed),
                        "Noise section " + disallowed + " leaked into " + sample.query() + ": " + scored);
            }
        }
    }
}
