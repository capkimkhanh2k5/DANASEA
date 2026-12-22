package com.danasea.backend.modules.ai.application.usecases;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.danasea.backend.modules.ai.domain.models.AssistantArtifact;
import com.danasea.backend.modules.ai.domain.models.LlmResponse;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;

class GroundedCitationEnricherTest {

    private final GroundedCitationEnricher enricher = new GroundedCitationEnricher();
    private final LocalizedMessageService messages = LocalizedMessageService.standalone();

    @Test
    void appendsMissingReviewCitationsAndNonSwimmerSafetyAndPromoNote() {
        var reviewCard = new AssistantArtifact(
                "c1", "REVIEW_SUMMARY", "ai_review_summary", "AVAILABLE",
                Map.of("highlights", List.of(Map.of("id", "REV-101", "rating", 5, "comment", "An toàn tuyệt đối"))),
                List.of(), List.of(), List.of(), false);
        var serviceCard = new AssistantArtifact(
                "c2", "SERVICE_LIST", "ai_smart_search", "AVAILABLE",
                Map.of(
                        "limitations", List.of("PROMO_ELIGIBILITY_AND_EXPIRY_NOT_VERIFIED_IN_SEARCH"),
                        "effectiveTotalBudget", 1250000),
                List.of(), List.of(), List.of(), false);

        var response = new LlmResponse();
        response.setContent("Dưới đây là đánh giá và dịch vụ phù hợp.");

        enricher.enrichGroundedCitations(
                response,
                List.of(reviewCard, serviceCard),
                SupportedLanguage.VI,
                "Toi khong biet boi va muon tim tour duoi 50 USD co khuyen mai khong?",
                messages);

        assertThat(response.getContent()).contains("REV-101");
        assertThat(response.getContent()).contains("PROMO_ELIGIBILITY_AND_EXPIRY_NOT_VERIFIED_IN_SEARCH");
        assertThat(response.getContent()).contains("50");
    }

    @Test
    void formatsWeatherSummaryLineCleanly() {
        var weatherCard = new AssistantArtifact(
                "w1", "WEATHER", "ai_weather_forecast", "AVAILABLE",
                Map.of(
                        "location", "Bãi biển Mỹ Khê",
                        "date", "2026-12-22",
                        "peakWindSpeed", 14.0,
                        "peakWindGust", 20.5,
                        "peakWaveHeight", 0.6,
                        "totalPrecipitation", 0.0),
                List.of(), List.of(), List.of(), false);

        String summary = enricher.weatherSummaryLine(List.of(weatherCard), SupportedLanguage.EN);
        assertThat(summary).contains("Bãi biển Mỹ Khê", "2026-12-22", "14 km/h", "20.5 km/h", "0.6 m", "0 mm");
    }
}
