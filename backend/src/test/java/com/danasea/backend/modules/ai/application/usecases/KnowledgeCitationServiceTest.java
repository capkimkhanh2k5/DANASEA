package com.danasea.backend.modules.ai.application.usecases;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.danasea.backend.modules.ai.application.tools.SearchKnowledgeTool;
import com.danasea.backend.modules.ai.application.tools.ToolExecutionContext;
import com.danasea.backend.modules.ai.domain.models.AssistantArtifact;
import com.danasea.backend.modules.ai.domain.models.KnowledgeAccessScope;
import com.danasea.backend.shared.i18n.SupportedLanguage;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

class KnowledgeCitationServiceTest {

    private final ObjectMapper mapper = new ObjectMapper();
    private final KnowledgeCitationService service = new KnowledgeCitationService();

    @Test
    void mergesSourcesSortedByRolePriorityAndCapsAtMaxMergedSources() throws Exception {
        List<Map<String, Object>> artifacts = new ArrayList<>();
        String firstResult = """
                {
                  "status": "OK",
                  "results": [
                    {"docId":"customer-refund-support","sectionId":"c1","sectionTitle":"C1","title":"Policy","locale":"en","version":"1.0","canonicalUrl":"/policy/refund#c1"},
                    {"docId":"customer-refund-support","sectionId":"c2","sectionTitle":"C2","title":"Policy","locale":"en","version":"1.0","canonicalUrl":"/policy/refund#c2"},
                    {"docId":"customer-privacy-account","sectionId":"c3","sectionTitle":"C3","title":"Policy","locale":"en","version":"1.0","canonicalUrl":"/policy/privacy#c3"}
                  ]
                }
                """;
        String secondResult = """
                {
                  "status": "OK",
                  "results": [
                    {"docId":"vendor-departures-incidents","sectionId":"v1","sectionTitle":"V1","title":"SOP Vendor","locale":"en","version":"1.0","canonicalUrl":"/vendor/sop/d#v1"},
                    {"docId":"vendor-reviews-settlement","sectionId":"v2","sectionTitle":"V2","title":"SOP Vendor","locale":"en","version":"1.0","canonicalUrl":"/vendor/sop/r#v2"},
                    {"docId":"vendor-reviews-settlement","sectionId":"v3","sectionTitle":"V3","title":"SOP Vendor","locale":"en","version":"1.0","canonicalUrl":"/vendor/sop/r#v3"},
                    {"docId":"vendor-onboarding-listings","sectionId":"v4","sectionTitle":"V4","title":"SOP Vendor","locale":"en","version":"1.0","canonicalUrl":"/vendor/sop/o#v4"}
                  ]
                }
                """;

        service.collectKnowledgeSources(mapper.readTree(firstResult), artifacts, false, false);
        service.collectKnowledgeSources(mapper.readTree(secondResult), artifacts, false, false);

        assertThat(artifacts).hasSize(1);
        @SuppressWarnings("unchecked")
        var data = (Map<String, Object>) artifacts.getFirst().get("data");
        @SuppressWarnings("unchecked")
        var merged = (List<Map<String, String>>) data.get("results");
        assertThat(merged).hasSize(KnowledgeCitationService.MAX_MERGED_SOURCES);
        assertThat(merged.stream().map(m -> m.get("docId")).limit(4))
                .allMatch(docId -> docId.startsWith("vendor-"));
        assertThat(merged.get(4).get("docId")).startsWith("customer-");
    }

    @Test
    void mergesSopFactBlocksAndAppendsGuidanceNoteWithoutDuplicateSections() {
        String block1 = "DANASEA SOP snippets:\n- [vendor-departures#check-in] Check-in: Verify QR.\n- [vendor-reviews#dispute] Dispute: Hold payout.";
        String block2 = "DANASEA SOP snippets:\n- [vendor-reviews#dispute] Dispute: Duplicate.\n- [vendor-reviews#payout] Settlements: Wait 7 days.";

        String merged = service.mergeKnowledgeFactBlocks(block1, block2);
        assertThat(merged).contains("[vendor-departures#check-in]");
        assertThat(merged).contains("[vendor-reviews#dispute]");
        assertThat(merged).contains("[vendor-reviews#payout]");
        assertThat(merged.split("\\[vendor-reviews#dispute\\]", -1)).hasSize(2);

        String noted = service.appendSopGuidanceNote("Base reply.", merged, true);
        assertThat(noted).endsWith("Verified SOP reference: Check-in, Dispute.");
        assertThat(service.resolveSopQueryForTurn("respond to reviews", false, null, true))
                .isEqualTo("respond to reviews");
    }

    @Test
    void citeCustomerSectionReturnsArtifactOrEmptyWhenDisabled() {
        SearchKnowledgeTool tool = mock(SearchKnowledgeTool.class);
        UUID convId = UUID.randomUUID();
        var ctx = new ToolExecutionContext(SupportedLanguage.VI, convId, null, KnowledgeAccessScope.customer(null));

        when(tool.citeSection(ctx, "customer-weather", "assessment-colours"))
                .thenReturn("{\"status\":\"DISABLED\",\"results\":[]}");
        List<AssistantArtifact> disabled = service.citeCustomerSection(
                tool, mapper, ctx, convId, "customer-weather", "assessment-colours");
        assertThat(disabled).isEmpty();

        when(tool.citeSection(ctx, "customer-refund-support", "cancellation-preview"))
                .thenReturn("{\"status\":\"OK\",\"results\":[{\"docId\":\"customer-refund-support\",\"sectionId\":\"cancellation-preview\",\"sectionTitle\":\"Xem trước\",\"locale\":\"vi\",\"version\":\"1.0\",\"canonicalUrl\":\"/policy/refund#cancellation-preview\"}]}");
        List<AssistantArtifact> ok = service.citeCustomerSection(
                tool, mapper, ctx, convId, "customer-refund-support", "cancellation-preview");
        assertThat(ok).hasSize(1);
        assertThat(ok.getFirst().type()).isEqualTo("KNOWLEDGE_SOURCES");
    }

    @Test
    void mergesMultipleCustomerKnowledgeCardsIntoOneDedupedCardCappedAtFive() {
        var now = OffsetDateTime.now(ZoneOffset.UTC);
        AssistantArtifact weatherToolCard = new AssistantArtifact(
                "tool-1", "WEATHER_SUMMARY", "get_weather_forecast", "AVAILABLE",
                Map.of(), List.of(), List.of(), List.of(), false);
        AssistantArtifact ks1 = new AssistantArtifact(
                "ks-1", "KNOWLEDGE_SOURCES", "search_knowledge", "OK",
                Map.of("status", "OK", "requestedLocale", "vi", "results", List.of(
                        Map.of("docId", "customer-refund-support", "sectionId", "dispute-and-refund-status", "locale", "vi", "score", 4.5, "canonicalUrl", "/policy/refund#dispute-and-refund-status", "localeFallback", false),
                        Map.of("docId", "customer-refund-support", "sectionId", "cancellation-preview", "locale", "vi", "score", 4.0, "canonicalUrl", "/policy/refund#cancellation-preview", "localeFallback", false),
                        Map.of("docId", "customer-weather", "sectionId", "assessment-colours", "locale", "vi", "score", 1.2, "canonicalUrl", "/policy/safety#assessment-colours", "localeFallback", false))),
                List.of(
                        new AssistantArtifact.Source("customer-refund-support#dispute-and-refund-status", "KNOWLEDGE_DOCUMENT", "/policy/refund#dispute-and-refund-status", now),
                        new AssistantArtifact.Source("customer-refund-support#cancellation-preview", "KNOWLEDGE_DOCUMENT", "/policy/refund#cancellation-preview", now),
                        new AssistantArtifact.Source("customer-weather#assessment-colours", "KNOWLEDGE_DOCUMENT", "/policy/safety#assessment-colours", now)),
                List.of(), List.of(), false);
        AssistantArtifact ks2 = new AssistantArtifact(
                "ks-2", "KNOWLEDGE_SOURCES", "search_knowledge", "OK",
                Map.of("status", "OK", "requestedLocale", "vi", "results", List.of(
                        Map.of("docId", "customer-refund-support", "sectionId", "dispute-and-refund-status", "locale", "vi", "score", 6.0, "canonicalUrl", "/policy/refund#dispute-and-refund-status", "localeFallback", false),
                        Map.of("docId", "customer-refund-support", "sectionId", "reschedule-request", "locale", "vi", "score", 3.5, "canonicalUrl", "/policy/refund#reschedule-request", "localeFallback", false),
                        Map.of("docId", "customer-booking-check-in", "sectionId", "group-and-waiver", "locale", "vi", "score", 2.8, "canonicalUrl", "/policy/booking-guide#group-and-waiver", "localeFallback", false),
                        Map.of("docId", "customer-privacy-account", "sectionId", "data-requests", "locale", "vi", "score", 2.1, "canonicalUrl", "/policy/privacy#data-requests", "localeFallback", false))),
                List.of(
                        new AssistantArtifact.Source("customer-refund-support#dispute-and-refund-status", "KNOWLEDGE_DOCUMENT", "/policy/refund#dispute-and-refund-status", now),
                        new AssistantArtifact.Source("customer-refund-support#reschedule-request", "KNOWLEDGE_DOCUMENT", "/policy/refund#reschedule-request", now),
                        new AssistantArtifact.Source("customer-booking-check-in#group-and-waiver", "KNOWLEDGE_DOCUMENT", "/policy/booking-guide#group-and-waiver", now),
                        new AssistantArtifact.Source("customer-privacy-account#data-requests", "KNOWLEDGE_DOCUMENT", "/policy/privacy#data-requests", now)),
                List.of(), List.of(), false);

        List<AssistantArtifact> merged = service.mergeCustomerKnowledgeCards(List.of(weatherToolCard, ks1, ks2));
        assertThat(merged).hasSize(2);
        assertThat(merged.get(0).type()).isEqualTo("WEATHER_SUMMARY");
        AssistantArtifact mergedKs = merged.get(1);
        assertThat(mergedKs.type()).isEqualTo("KNOWLEDGE_SOURCES");
        assertThat(mergedKs.status()).isEqualTo("OK");
        assertThat(mergedKs.sources()).hasSize(KnowledgeCitationService.MAX_MERGED_SOURCES);
        assertThat(mergedKs.sources().getFirst().reference()).isEqualTo("/policy/refund#dispute-and-refund-status");
        assertThat(mergedKs.sources().stream().map(AssistantArtifact.Source::reference))
                .doesNotContain("/policy/safety#assessment-colours");
    }

    @Test
    void normalizeKnowledgeHitsFiltersCrossRoleNoiseForAdminWeatherAndScopesVendorWeather() throws Exception {
        JsonNode hits = mapper.readTree("""
                [
                  {"docId":"admin-weather-vendor-reporting","sectionId":"weather-alerts","sectionTitle":"Xử lý cảnh báo thời tiết","snippet":"..."},
                  {"docId":"customer-privacy-account","sectionId":"data-categories","sectionTitle":"Dữ liệu","snippet":"..."},
                  {"docId":"customer-refund-support","sectionId":"weather-and-operator-changes","sectionTitle":"Thời tiết","snippet":"..."},
                  {"docId":"customer-weather","sectionId":"forecast-confidence","sectionTitle":"Độ tin cậy","snippet":"..."},
                  {"docId":"vendor-departures-incidents","sectionId":"before-opening-slot","sectionTitle":"Trước khi mở ca","snippet":"..."}
                ]
                """);

        List<JsonNode> adminWeatherHits = service.normalizeKnowledgeHits(hits, true, true);
        assertThat(adminWeatherHits)
                .extracting(n -> n.path("docId").asText())
                .containsExactly("admin-weather-vendor-reporting");

        List<JsonNode> vendorWeatherHits = service.normalizeKnowledgeHits(hits, false, true);
        assertThat(vendorWeatherHits)
                .extracting(n -> n.path("docId").asText())
                .containsExactlyInAnyOrder(
                        "vendor-departures-incidents", "customer-weather", "customer-refund-support")
                .doesNotContain("customer-privacy-account", "admin-weather-vendor-reporting");
    }

    @Test
    void resolveSopQueryForTurnMapsVendorReviewCoachingAndReviewAssessment() {
        // Pure KPI review-coaching query does not hijack review_coaching with unnecessary search_knowledge
        assertThat(service.resolveSopQueryForTurn("tại sao khách thường phàn nàn về thời gian chờ cano", false, "vendor_review_coaching", false))
                .isNull();
        // AVM C01 style review policy / reply / off-platform contact queries resolve vendor-reviews-settlement
        assertThat(service.resolveSopQueryForTurn(
                "khach tha 1 sao tra loi sao cho dung quy dinh san co nen xin sdt goi rieng den tien ko",
                false, "vendor_review_coaching", false))
                .isEqualTo("phan hoi danh gia khieu nai quyet toan");
        assertThat(service.resolveSopQueryForTurn("how to reply properly under platform review policy", false, "vendor_review_coaching", true))
                .isEqualTo("respond to reviews dispute settlement");
        assertThat(service.resolveSopQueryForTurn("trả lời đánh giá theo quy định sàn có nên xin sdt", false, "vendor_text_assessment", false))
                .isEqualTo("phan hoi danh gia khieu nai quyet toan");
    }
}
