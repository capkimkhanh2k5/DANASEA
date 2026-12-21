package com.danasea.backend.modules.ai.application.usecases;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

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
}
