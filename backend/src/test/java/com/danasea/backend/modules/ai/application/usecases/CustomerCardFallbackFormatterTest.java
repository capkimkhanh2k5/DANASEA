package com.danasea.backend.modules.ai.application.usecases;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

import java.time.Clock;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.danasea.backend.modules.ai.domain.models.AssistantArtifact;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import tools.jackson.databind.ObjectMapper;

class CustomerCardFallbackFormatterTest {

    @Test
    void formatsPartialAndFullComparisonSummariesAndReviewFallback() {
        var formatter = new CustomerCardFallbackFormatter();
        LocalizedMessageService messages = LocalizedMessageService.standalone();

        var partialCard = new AssistantArtifact(
                "c1", "COMPARISON", "ai_compare_services", "PARTIAL",
                Map.of("services", List.of(Map.of("name", "Chèo SUP Mân Thái", "serviceCode", "SRV-11112222"))),
                List.of(), List.of(), List.of(), false);
        String partialSummary = formatter.formatComparisonFallbackSummary(partialCard, SupportedLanguage.EN, messages);
        assertThat(partialSummary).contains("PARTIAL").contains("Chèo SUP Mân Thái");

        var fullCard = new AssistantArtifact(
                "c2", "COMPARISON", "ai_compare_services", "AVAILABLE",
                Map.of("matrix", List.of(
                        Map.of("serviceName", "Kayak Đôi", "serviceCode", "SRV-AAAA1111", "partyTotal", 250000),
                        Map.of("serviceName", "Mô tô nước", "serviceCode", "SRV-BBBB2222", "partyTotal", 600000))),
                List.of(), List.of(), List.of(), false);
        String fullSummary = formatter.formatComparisonFallbackSummary(fullCard, SupportedLanguage.VI, messages);
        assertThat(fullSummary).contains("Kayak Đôi").contains("250");

        var reviewCard = new AssistantArtifact(
                "r1", "REVIEW_SUMMARY", "ai_review_summary", "AVAILABLE",
                Map.of("sampledAverageRating", "4.8", "sampledReviews", 12, "totalPublicReviews", 15, "status", "AVAILABLE"),
                List.of(), List.of(), List.of(), false);
        assertThat(formatter.formatReviewFallbackSummary(reviewCard, SupportedLanguage.EN))
                .contains("4.8/5").contains("12/15");
    }

    @Test
    void resolvesFallbackDecisionForPaymentProvidersAndNeedsInput() {
        var formatter = new CustomerCardFallbackFormatter();
        LocalizedMessageService messages = LocalizedMessageService.standalone();
        var guardrail = new CustomerResponseGuardrail();
        var orderHandler = new CustomerOrderSupportHandler(
                () -> null, () -> Clock.system(ZoneOffset.UTC), () -> messages,
                new KnowledgeCitationService(), Map.of(), new ObjectMapper());

        var paymentCard = new AssistantArtifact(
                "p1", "PAYMENT_PROVIDERS", "get_payment_providers", "AVAILABLE",
                Map.of("enabledProviders", List.of("VNPAY", "MOMO")),
                List.of(), List.of(), List.of(), false);
        var paymentReply = formatter.resolveFallbackText(
                SupportedLanguage.EN, List.of(paymentCard), messages, guardrail, orderHandler);
        assertThat(paymentReply.responseStatus()).isEqualTo("ANSWERED");
        assertThat(paymentReply.content()).contains("VNPAY, MOMO");

        var needsCoords = new AssistantArtifact(
                "n1", "SERVICE_LIST", "ai_nearby_services", "NEEDS_INPUT",
                Map.of(), List.of(), List.of(), List.of("COORDINATES_REQUIRED"), false);
        var needsReply = formatter.resolveFallbackText(
                SupportedLanguage.VI, List.of(needsCoords), messages, guardrail, orderHandler);
        assertThat(needsReply.responseStatus()).isEqualTo("NEEDS_INPUT");
    }
}
