package com.danasea.backend.modules.ai.application.usecases;

import com.danasea.backend.modules.ai.application.tools.SearchKnowledgeTool;
import com.danasea.backend.modules.ai.application.tools.ToolExecutionContext;
import com.danasea.backend.modules.ai.domain.models.KnowledgeAccessScope;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class CustomerPolicyFastPathHandlerTest {

    @Test
    void unpinnedRefundProgressReturnsThreeStepGuidanceWithDisputeAndRefundStatusCitation() {
        ObjectMapper mapper = JsonMapper.builder().build();
        SearchKnowledgeTool searchTool = mock(SearchKnowledgeTool.class);
        when(searchTool.citeSection(any(), eq("customer-refund-support"), eq("dispute-and-refund-status")))
                .thenReturn("""
                        {
                          "status": "OK",
                          "results": [
                            {
                              "docId": "customer-refund-support",
                              "sectionId": "dispute-and-refund-status",
                              "sectionTitle": "Tranh chấp & tiến độ hoàn tiền",
                              "locale": "vi",
                              "version": "1.0",
                              "canonicalUrl": "/policy/refund#dispute-and-refund-status"
                            }
                          ]
                        }
                        """);

        KnowledgeCitationService citationService = new KnowledgeCitationService();
        CustomerOrderSupportHandler orderSupportHandler = new CustomerOrderSupportHandler(
                null,
                null,
                LocalizedMessageService::standalone,
                citationService,
                Map.of(SearchKnowledgeTool.NAME, searchTool),
                mapper);
        CustomerPolicyFastPathHandler handler = new CustomerPolicyFastPathHandler(
                mapper,
                citationService,
                orderSupportHandler,
                Map.of(SearchKnowledgeTool.NAME, searchTool),
                LocalizedMessageService::standalone,
                () -> null,
                () -> null,
                (lang, convId, uid) -> new ToolExecutionContext(lang, convId, uid, KnowledgeAccessScope.customer(uid)));

        UUID convId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();
        String queryVi = CopilotRequest.normalize("Tiến độ hoàn tiền gồm những bước nào?");
        var viOutcome = handler.matchPostOrderGuidance(
                "Tiến độ hoàn tiền gồm những bước nào?", queryVi, convId, SupportedLanguage.VI, userId, true);

        assertThat(viOutcome).isNotNull();
        assertThat(viOutcome.response().getContent())
                .contains("1.")
                .contains("2.")
                .contains("3.");
        assertThat(viOutcome.cards())
                .anySatisfy(card -> assertThat(card.facts()).containsEntry("topic", "REFUND_PROGRESS").containsEntry("steps", 3))
                .anySatisfy(card -> assertThat(card.type()).isEqualTo("KNOWLEDGE_SOURCES"));

        String queryEn = CopilotRequest.normalize("How does refund progress work?");
        var enOutcome = handler.matchPostOrderGuidance(
                "How does refund progress work?", queryEn, convId, SupportedLanguage.EN, userId, true);
        assertThat(enOutcome).isNotNull();
        assertThat(enOutcome.response().getContent()).contains("1.").contains("2.").contains("3.");

        // Must NOT intercept when order is pinned (allowUnpinnedGeneralGuidance = false)
        assertThat(handler.matchPostOrderGuidance(
                "Tiến độ hoàn tiền?", queryVi, convId, SupportedLanguage.VI, userId, false)).isNull();
    }
}
