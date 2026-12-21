package com.danasea.backend.modules.ai.application.usecases;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.danasea.backend.modules.ai.domain.models.AssistantArtifact;
import com.danasea.backend.modules.ai.domain.models.LlmResponse;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;

import tools.jackson.databind.ObjectMapper;

class CustomerResponseGuardrailTest {

    private final CustomerResponseGuardrail guardrail = new CustomerResponseGuardrail();
    private final LocalizedMessageService messages = LocalizedMessageService.standalone();
    private final AssistantArtifactMapper artifactMapper = new AssistantArtifactMapper(new ObjectMapper());

    @Test
    void protectsNearbyNoMatchesWithRadiusAndCoordinates() {
        var noMatchCard = new AssistantArtifact(
                "n1", "SERVICE_LIST", "ai_nearby_services", "NO_MATCHES",
                Map.of("context", Map.of("radiusKm", 5.0, "latitude", 16.0544, "longitude", 108.2422)),
                List.of(), List.of(), List.of(), false);

        var response = new LlmResponse();
        response.setContent("Here is a great snorkeling tour at My Khe Beach!");

        guardrail.protectNearbyNoMatches(response, List.of(noMatchCard), SupportedLanguage.EN);
        assertThat(response.getContent()).contains("No currently bookable services were found within 5 km of (16.0544, 108.2422)");
    }

    @Test
    void stripsUnsourcedUnrelatedPolicySentenceAndBlocksUnsourcedPolicyInquiry() {
        var unsourcedResponse = new LlmResponse();
        unsourcedResponse.setContent("Bạn có thể chọn tour buổi sáng. Mọi đơn đều được hoàn 100% không mất phí.");
        guardrail.protectPolicyClaims(
                unsourcedResponse,
                "Gợi ý giúp tôi tour SUP sáng mai",
                SupportedLanguage.VI,
                List.of(),
                artifactMapper,
                messages);
        assertThat(unsourcedResponse.getContent()).isEqualTo("Bạn có thể chọn tour buổi sáng.");

        var blockedInquiry = new LlmResponse();
        blockedInquiry.setContent("Khách luôn được hoàn tiền 100%.");
        guardrail.protectPolicyClaims(
                blockedInquiry,
                "Chính sách hoàn tiền thế nào?",
                SupportedLanguage.VI,
                List.of(),
                artifactMapper,
                messages);
        assertThat(blockedInquiry.getContent()).isEqualTo(messages.get("ai.policy.lookup_required", SupportedLanguage.VI));
    }
}
