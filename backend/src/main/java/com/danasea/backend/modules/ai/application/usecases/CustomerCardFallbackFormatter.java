package com.danasea.backend.modules.ai.application.usecases;

import java.math.BigDecimal;
import java.text.NumberFormat;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import com.danasea.backend.modules.ai.domain.models.AssistantArtifact;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;

/**
 * Formats deterministic fallback summaries when customer chat turns finalize
 * directly from structured {@link AssistantArtifact} cards rather than LLM prose.
 */
final class CustomerCardFallbackFormatter {

    record FallbackReply(String content, String responseStatus) {}

    FallbackReply resolveFallbackText(
            SupportedLanguage language,
            List<AssistantArtifact> cards,
            LocalizedMessageService messages,
            CustomerResponseGuardrail responseGuardrail,
            CustomerOrderSupportHandler orderSupportHandler
    ) {
        return resolveFallbackText(
                language, cards, messages, responseGuardrail, orderSupportHandler, true);
    }

    FallbackReply resolveFallbackText(
            SupportedLanguage language,
            List<AssistantArtifact> cards,
            LocalizedMessageService messages,
            CustomerResponseGuardrail responseGuardrail,
            CustomerOrderSupportHandler orderSupportHandler,
            boolean timedOut
    ) {
        boolean hasNeedsInput = cards.stream().anyMatch(c -> "NEEDS_INPUT".equals(c.status()) || !c.requiredInputs().isEmpty());
        boolean hasBookingCard = cards.stream().anyMatch(c -> "BOOKING_CONFIRMATION".equals(c.type()) && !"UNAVAILABLE".equals(c.status()));
        boolean hasServiceResults = cards.stream().anyMatch(responseGuardrail::hasServiceResults);
        AssistantArtifact itineraryCard = firstAvailableCard(cards, "ITINERARY");
        AssistantArtifact listCard = firstCard(cards, "ITINERARY_LIST");
        AssistantArtifact historyCard = firstCard(cards, "ITINERARY_HISTORY");
        AssistantArtifact supportCard = firstAvailableCard(cards, "CUSTOMER_SUPPORT");
        AssistantArtifact orderListCard = firstAvailableCard(cards, "ORDER_LIST");
        AssistantArtifact briefingCard = firstAvailableCard(cards, "MARINE_BRIEFING_CARD");
        AssistantArtifact reviewCard = firstAvailableCard(cards, "REVIEW_SUMMARY");
        AssistantArtifact paymentCard = firstAvailableCard(cards, "PAYMENT_PROVIDERS");
        AssistantArtifact comparisonCard = firstAvailableCard(cards, "COMPARISON");
        AssistantArtifact serviceDetailCard = firstAvailableCard(cards, "SERVICE_DETAIL");
        AssistantArtifact knowledgeCard = firstAvailableCard(cards, "KNOWLEDGE_SOURCES");
        if (knowledgeCard == null) {
            knowledgeCard = firstCard(cards, "KNOWLEDGE_SOURCES");
        }
        boolean noMatches = cards.stream().anyMatch(c -> "NO_MATCHES".equals(c.status()));

        if (hasNeedsInput) {
            boolean missingCoords = cards.stream().anyMatch(c -> c.requiredInputs().contains("COORDINATES_REQUIRED"));
            boolean missingBudget = cards.stream().anyMatch(c -> c.requiredInputs().contains("BUDGET_REQUIRED"));
            String key = missingCoords ? "ai.search.needs_input"
                    : (missingBudget ? "ai.search.budget_required" : "ai.search.needs_input");
            return new FallbackReply(messages.get(key, language), "NEEDS_INPUT");
        }
        if (hasBookingCard) {
            return new FallbackReply(messages.get("ai.booking.confirmation_ready", language), "ANSWERED");
        }
        if (supportCard != null) {
            return new FallbackReply(orderSupportHandler.formatCustomerSupportMessage(supportCard, language), "ANSWERED");
        }
        if (orderListCard != null) {
            return new FallbackReply(orderSupportHandler.formatOrderListMessage(orderListCard, language), "ANSWERED");
        }
        if (briefingCard != null) {
            return new FallbackReply(messages.get("ai.weather.briefing", language), "ANSWERED");
        }
        if (itineraryCard != null) {
            String key = "ai_replan_itinerary".equals(itineraryCard.tool())
                    ? "ai.itinerary.proposal_created" : "ai.itinerary.preview_created";
            String status = "NEEDS_REVIEW".equals(itineraryCard.status()) ? "NEEDS_REVIEW" : "ANSWERED";
            return new FallbackReply(messages.get(key, language), status);
        }
        if (listCard != null) {
            return new FallbackReply(messages.get("ai.itinerary.list_available", language), "ANSWERED");
        }
        if (historyCard != null) {
            return new FallbackReply(messages.get("ai.itinerary.history_available", language), "ANSWERED");
        }
        if (paymentCard != null) {
            return new FallbackReply(formatPaymentProvidersMessage(paymentCard, language, messages), "ANSWERED");
        }
        if (comparisonCard != null) {
            String status = "PARTIAL".equals(comparisonCard.status()) ? "PARTIAL" : "ANSWERED";
            return new FallbackReply(formatComparisonFallbackSummary(comparisonCard, language, messages), status);
        }
        if (reviewCard != null) {
            return new FallbackReply(formatReviewFallbackSummary(reviewCard, language), "ANSWERED");
        }
        if (hasServiceResults) {
            return new FallbackReply(messages.get("ai.search.results_available", language), "ANSWERED");
        }
        if (serviceDetailCard != null) {
            String quote = responseGuardrail.serviceQuote(serviceDetailCard, language, messages);
            if (quote != null) {
                return new FallbackReply(quote, "ANSWERED");
            }
            String name = String.valueOf(serviceDetailCard.facts().getOrDefault("name", ""));
            String content = language == SupportedLanguage.EN
                    ? "Here are the verified details for " + name + ". See the service card below."
                    : "Dưới đây là thông tin chi tiết xác thực của dịch vụ " + name + ". Bạn có thể xem đầy đủ trong thẻ bên dưới.";
            return new FallbackReply(content, "ANSWERED");
        }
        if (noMatches) {
            return new FallbackReply(messages.get("ai.search.no_matches", language), "ANSWERED");
        }
        if (knowledgeCard != null && !"UNAVAILABLE".equals(knowledgeCard.status())) {
            return formatKnowledgeFallbackReply(knowledgeCard, language, messages);
        }
        return new FallbackReply(messages.get(timedOut ? "ai.timeout" : "ai.incomplete", language), "PARTIAL");
    }

    private FallbackReply formatKnowledgeFallbackReply(
            AssistantArtifact knowledgeCard,
            SupportedLanguage language,
            LocalizedMessageService messages
    ) {
        if ("NO_MATCH".equals(knowledgeCard.status())) {
            return new FallbackReply(messages.get("ai.knowledge.no_match", language), "ANSWERED");
        }
        Set<String> titles = new LinkedHashSet<>();
        Object rawResults = knowledgeCard.facts() == null ? null : knowledgeCard.facts().get("results");
        if (rawResults instanceof List<?> items) {
            for (Object obj : items) {
                if (!(obj instanceof Map<?, ?> item)) {
                    continue;
                }
                String sectionTitle = stringValue(item.get("sectionTitle"));
                String docTitle = stringValue(item.get("title"));
                String chosen = !sectionTitle.isBlank() ? sectionTitle : docTitle;
                if (!chosen.isBlank()) {
                    titles.add(chosen);
                }
                if (titles.size() >= 3) {
                    break;
                }
            }
        }
        boolean english = language == SupportedLanguage.EN;
        String content;
        if (!titles.isEmpty()) {
            String joined = String.join("; ", titles);
            content = english
                    ? "I found relevant DANASEA guidance (" + joined + "). Check the attached sources below, or share your preferred date, time slot, and guest count if you would like to continue booking."
                    : "Tôi đã tìm thấy hướng dẫn liên quan của DANASEA (" + joined + "). Bạn có thể xem chi tiết ở phần nguồn bên dưới, hoặc cho biết thêm ngày, khung giờ và số khách nếu muốn tiếp tục đặt chỗ.";
        } else {
            content = english
                    ? "I attached the relevant DANASEA guidance sources below. Please share your preferred date, time slot, or order code if you would like me to continue."
                    : "Tôi đã đính kèm các nguồn hướng dẫn liên quan của DANASEA bên dưới. Bạn có thể gửi thêm ngày, khung giờ hoặc mã đơn hàng nếu cần hỗ trợ tiếp.";
        }
        return new FallbackReply(content, "ANSWERED");
    }

    private static String stringValue(Object value) {
        return value == null ? "" : String.valueOf(value).trim();
    }

    String formatComparisonFallbackSummary(
            AssistantArtifact card,
            SupportedLanguage language,
            LocalizedMessageService messages
    ) {
        boolean isEn = language == SupportedLanguage.EN;
        boolean partial = "PARTIAL".equals(card.status());
        Map<String, Object> facts = card.facts();
        NumberFormat fmt = NumberFormat.getNumberInstance(language.locale());
        List<String> lines = new ArrayList<>();
        String cheapestName = null;
        BigDecimal cheapestPrice = null;

        if (facts.get("matrix") instanceof List<?> matrix) {
            for (Object rowObj : matrix) {
                if (!(rowObj instanceof Map<?, ?> row)) continue;
                String name = row.get("serviceName") instanceof String s ? s
                        : (row.get("name") instanceof String s2 ? s2 : null);
                if (name == null || name.isBlank()) continue;
                String code = row.get("serviceCode") instanceof String c && !c.isBlank() ? " (#" + c + ")" : "";
                BigDecimal total = extractNumber(row.get("partyTotal"));
                if (total == null) total = extractNumber(row.get("lowestPartyTotal"));
                if (total == null) total = extractNumber(row.get("minPrice"));
                if (total != null && (cheapestPrice == null || total.compareTo(cheapestPrice) < 0)) {
                    cheapestPrice = total;
                    cheapestName = name + code;
                }
                String pricePart = total != null ? fmt.format(total) + (isEn ? " VND" : " ₫")
                        : (isEn ? "price unavailable" : "chưa có giá khả dụng");
                lines.add("- **" + name + "**" + code + ": " + pricePart);
            }
        }
        if (lines.isEmpty() && facts.get("services") instanceof List<?> services) {
            for (Object svcObj : services) {
                if (!(svcObj instanceof Map<?, ?> svc)) continue;
                String name = svc.get("name") instanceof String s ? s : null;
                if (name == null || name.isBlank()) continue;
                String code = svc.get("serviceCode") instanceof String c && !c.isBlank() ? " (#" + c + ")" : "";
                lines.add("- **" + name + "**" + code);
            }
        }

        StringBuilder sb = new StringBuilder();
        if (partial) {
            sb.append(isEn
                    ? "Comparison data is currently partial because one or more source services could not be fully retrieved (status: PARTIAL). Below is the verified portion currently available:"
                    : "Kết quả so sánh hiện chỉ đầy đủ một phần do thiếu dữ liệu nguồn từ một hoặc nhiều dịch vụ (trạng thái: PARTIAL), nên chưa thể so sánh trọn vẹn cả hai lựa chọn. Phần thông tin đã xác thực:");
        } else {
            sb.append(messages.get("ai.search.comparison_available", language));
        }
        if (!lines.isEmpty()) {
            sb.append("\n").append(String.join("\n", lines));
        }
        if (!partial && cheapestName != null && cheapestPrice != null) {
            sb.append("\n").append(isEn
                    ? "Lower-priced option from current verified quotes: **" + cheapestName + "** (" + fmt.format(cheapestPrice) + " VND)."
                    : "Lựa chọn có chi phí thấp hơn theo báo giá xác thực hiện tại: **" + cheapestName + "** (" + fmt.format(cheapestPrice) + " ₫).");
        }
        return sb.toString();
    }

    String formatReviewFallbackSummary(AssistantArtifact card, SupportedLanguage language) {
        Map<String, Object> f = card.facts();
        Object avg = f.get("sampledAverageRating");
        Object sampled = f.get("sampledReviews");
        Object total = f.get("totalPublicReviews");
        Object status = f.get("status");
        return language == SupportedLanguage.EN
                ? String.format("Review summary: average %s/5 from %s/%s public reviews (status: %s).", avg, sampled, total, status)
                : String.format("Tổng hợp đánh giá: điểm trung bình %s/5 trên %s/%s đánh giá công khai (trạng thái: %s).", avg, sampled, total, status);
    }

    String formatPaymentProvidersMessage(
            AssistantArtifact card,
            SupportedLanguage language,
            LocalizedMessageService messages
    ) {
        List<String> enabled = stringList(card.facts().get("enabledProviders"));
        String enabledText = enabled.isEmpty() ? (language == SupportedLanguage.EN ? "none" : "chưa có") : String.join(", ", enabled);
        return messages.get("ai.payment.providers_available", language) + " " + enabledText + ".";
    }

    private BigDecimal extractNumber(Object value) {
        if (value instanceof BigDecimal bd) return bd;
        if (value instanceof Number n) return new BigDecimal(n.toString());
        return null;
    }

    private List<String> stringList(Object value) {
        if (!(value instanceof List<?> items)) return List.of();
        return items.stream().filter(String.class::isInstance).map(String.class::cast).toList();
    }

    private AssistantArtifact firstCard(List<AssistantArtifact> cards, String type) {
        return cards.stream().filter(c -> type.equals(c.type())).findFirst().orElse(null);
    }

    private AssistantArtifact firstAvailableCard(List<AssistantArtifact> cards, String type) {
        return cards.stream().filter(c -> type.equals(c.type()) && !"UNAVAILABLE".equals(c.status())).findFirst().orElse(null);
    }
}
