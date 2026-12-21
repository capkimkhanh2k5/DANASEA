package com.danasea.backend.modules.ai.application.usecases;

import java.math.BigDecimal;
import java.text.NumberFormat;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import com.danasea.backend.modules.ai.domain.models.AssistantArtifact;
import com.danasea.backend.modules.ai.domain.models.LlmResponse;
import com.danasea.backend.modules.ai.domain.services.TravelQueryParser;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;

/**
 * Guards Customer Assistant responses against unverified policy or nearby-match claims.
 */
final class CustomerResponseGuardrail {

    static final Pattern POLICY_CLAIM = CopilotRequest.words(
            "hoan tien|hoan huy|hoan phi|hoan lai|boi hoan|huy mien phi|huy khong mat phi|"
                    + "chinh sach huy|chinh sach hoan|chinh sach hoan lich|quy dinh huy|quy dinh hoan|"
                    + "hoan \\d+(?:[.,]\\d+)?(?=%)|doi lich mien phi|mien phi doi lich|"
                    + "refunds?|refundable|cancellation policy|free cancellation|cancel for free|free reschedul(?:e|ing)");

    boolean containsPolicyKeywords(String content) {
        return POLICY_CLAIM.matcher(TravelQueryParser.normalize(content)).find();
    }

    void protectNearbyNoMatches(LlmResponse response, List<AssistantArtifact> cards, SupportedLanguage language) {
        AssistantArtifact noMatchNearby = cards.stream()
                .filter(c -> "ai_nearby_services".equals(c.tool()) && "NO_MATCHES".equals(c.status()))
                .reduce((first, second) -> second)
                .orElse(null);
        if (noMatchNearby == null || cards.stream().anyMatch(this::hasServiceResults)) return;
        String normalized = CopilotRequest.normalize(response.getContent());
        boolean acknowledgesNoMatch = normalized.contains("khong tim thay")
                || normalized.contains("khong co dich vu")
                || normalized.contains("khong co ket qua")
                || normalized.contains("chua tim thay")
                || normalized.contains("chua co dich vu")
                || normalized.contains("no matching")
                || normalized.contains("no services found")
                || normalized.contains("no bookable services")
                || normalized.contains("did not find any")
                || normalized.contains("couldn't find any")
                || normalized.contains("no results");
        if (acknowledgesNoMatch) return;
        Object ctxObj = noMatchNearby.facts().get("context");
        String radius = null;
        String coords = null;
        if (ctxObj instanceof Map<?, ?> ctx) {
            if (ctx.get("radiusKm") != null) radius = fmtMetric(ctx.get("radiusKm"));
            if (ctx.get("latitude") != null && ctx.get("longitude") != null) {
                coords = ctx.get("latitude") + ", " + ctx.get("longitude");
            }
        }
        if (language == SupportedLanguage.EN) {
            String scope = radius != null && coords != null
                    ? "within " + radius + " km of (" + coords + ")"
                    : "within the requested radius";
            response.setContent("No currently bookable services were found " + scope
                    + ". You can expand the search radius or try another area or date in Da Nang.");
        } else {
            String scope = radius != null && coords != null
                    ? "trong bán kính " + radius + " km quanh tọa độ (" + coords + ")"
                    : "trong bán kính bạn yêu cầu";
            response.setContent("Không tìm thấy dịch vụ nào còn chỗ " + scope
                    + ". Bạn có thể mở rộng bán kính tìm kiếm hoặc chọn khu vực, ngày khác tại Đà Nẵng để thử lại.");
        }
    }

    void protectPolicyClaims(
            LlmResponse response,
            String message,
            SupportedLanguage language,
            List<AssistantArtifact> cards,
            AssistantArtifactMapper artifactMapper,
            LocalizedMessageService messages
    ) {
        var replyLanguage = language == null ? SupportedLanguage.EN : language;
        boolean requestedPolicy = containsPolicyKeywords(message);
        if (!requestedPolicy) {
            if (cards.stream().anyMatch(this::hasServiceResults)) {
                response.setContent(messages.get("ai.search.results_available", replyLanguage));
                return;
            }
            boolean foundComparison = cards.stream().anyMatch(card ->
                    "COMPARISON".equals(card.type()) && !card.sources().isEmpty() && hasResults(card.facts().get("matrix")));
            if (foundComparison) {
                response.setContent(messages.get("ai.search.comparison_available", replyLanguage));
                return;
            }
            var quote = cards.stream().filter(card -> "SERVICE_DETAIL".equals(card.type()) && !card.sources().isEmpty())
                    .map(card -> serviceQuote(card, replyLanguage, messages)).filter(Objects::nonNull).findFirst();
            if (quote.isPresent()) {
                response.setContent(quote.get());
                return;
            }
            if (language != null) {
                String remaining = Arrays.stream(response.getContent().split("(?<=[.!?。])\\s+|\\R+"))
                        .filter(part -> !containsPolicyKeywords(part))
                        .filter(part -> part.codePoints().anyMatch(Character::isLetter))
                        .collect(Collectors.joining("\n"));
                // Keep the useful portion of a response when the model adds an unrelated policy claim.
                if (!remaining.isBlank()) {
                    response.setContent(remaining);
                    return;
                }
            }
        }
        boolean sourcedPolicy = cards.stream().anyMatch(artifactMapper::hasPolicyEvidence);
        if (!sourcedPolicy) {
            response.setContent(messages.get("ai.policy.lookup_required", replyLanguage));
        } else if (language != null) {
            response.setContent(messages.get("ai.policy.verified_facts", language));
        }
    }

    String serviceQuote(AssistantArtifact card, SupportedLanguage language, LocalizedMessageService messages) {
        var facts = card.facts();
        if (!"ACTIVE_OPTION_PARTY_TOTAL".equals(facts.get("priceBasis"))
                || !(facts.get("partySize") instanceof Number party)
                || !(facts.get("name") instanceof String name)
                || !(facts.get("options") instanceof List<?> options)) return null;
        var price = options.stream().filter(Map.class::isInstance).map(Map.class::cast)
                .filter(option -> hasResults(option.get("slots")) && option.get("partyTotal") instanceof Number)
                .map(option -> new BigDecimal(option.get("partyTotal").toString())).min(BigDecimal::compareTo);
        return price.map(amount -> messages.get("ai.search.service_quote", language, name, party.intValue(),
                NumberFormat.getNumberInstance(language.locale()).format(amount))).orElse(null);
    }

    boolean hasServiceResults(AssistantArtifact card) {
        return "SERVICE_LIST".equals(card.type()) && !card.sources().isEmpty()
                && (hasResults(card.facts().get("candidates")) || hasResults(card.facts().get("results")));
    }

    boolean hasResults(Object value) {
        return value instanceof List<?> results && !results.isEmpty();
    }

    static String fmtMetric(Object value) {
        if (value instanceof Number number) {
            double d = number.doubleValue();
            if (Double.isFinite(d)) {
                return Math.abs(d - Math.rint(d)) < 1e-6 ? Long.toString(Math.round(d))
                        : String.format(Locale.US, "%.1f", d);
            }
        }
        return String.valueOf(value);
    }
}
