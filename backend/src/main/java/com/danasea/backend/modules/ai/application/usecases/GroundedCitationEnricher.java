package com.danasea.backend.modules.ai.application.usecases;

import java.math.BigDecimal;
import java.text.NumberFormat;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import com.danasea.backend.modules.ai.domain.models.AssistantArtifact;
import com.danasea.backend.modules.ai.domain.models.LlmResponse;
import com.danasea.backend.modules.ai.domain.services.TravelQueryParser;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;

/**
 * Appends verified citations and safety/budget advisories onto Customer Assistant replies.
 */
final class GroundedCitationEnricher {

    void enrichGroundedCitations(
            LlmResponse response,
            List<AssistantArtifact> cards,
            SupportedLanguage language,
            String userMessage,
            LocalizedMessageService messages
    ) {
        if (response == null || cards == null || cards.isEmpty()) {
            return;
        }
        String content = response.getContent() == null ? "" : response.getContent();
        String normalizedContent = TravelQueryParser.normalize(content);
        StringBuilder additions = new StringBuilder();
        boolean addedNonSwimmer = false;
        boolean addedUsdNote = false;
        boolean addedPromoNote = false;
        BigDecimal usdBudget = userMessage != null ? TravelQueryParser.usdBudgetAmount(userMessage) : null;
        boolean asksPromo = userMessage != null && TravelQueryParser.asksAboutPromotion(userMessage);

        for (AssistantArtifact card : cards) {
            if ("ai_review_summary".equals(card.tool()) && card.facts().get("highlights") instanceof List<?> highlights) {
                List<String> missingLines = new ArrayList<>();
                for (Object hObj : highlights) {
                    if (!(hObj instanceof Map<?, ?> h) || !(h.get("id") instanceof String id) || id.isBlank()) continue;
                    if (content.contains(id)) continue;
                    Object rating = h.get("rating");
                    String comment = h.get("comment") instanceof String c ? c : "";
                    missingLines.add("- [" + id + "] (" + (rating != null ? rating : "?") + "/5): " + comment);
                }
                if (!missingLines.isEmpty()) {
                    additions.append("\n\n").append(messages.get("ai.review.citations_header", language))
                            .append("\n").append(String.join("\n", missingLines));
                }
            }
            if ("ai_recommend_services".equals(card.tool()) && "AVAILABLE".equals(card.status())) {
                if (!normalizedContent.contains("consent") && !normalizedContent.contains("ca nhan hoa")
                        && !normalizedContent.contains("cold-start") && !normalizedContent.contains("personaliz")) {
                    boolean consentUsed = card.facts().get("reasons") instanceof List<?> r
                            && r.stream().anyMatch(x -> "CONSENTED_PREFERENCE_SIGNALS".equals(x));
                    additions.append("\n\n").append(messages.get(
                            consentUsed ? "ai.recommend.consent_used" : "ai.recommend.cold_start", language));
                }
            }
            if ("SERVICE_LIST".equals(card.type()) && !addedNonSwimmer && needsNonSwimmerAdvisory(card, userMessage)
                    && !normalizedContent.contains("ao phao") && !normalizedContent.contains("life jacket")) {
                additions.append("\n\n").append(messages.get("ai.search.non_swimmer_safety", language));
                addedNonSwimmer = true;
            }
            if ("ITINERARY".equals(card.type()) && !"UNAVAILABLE".equals(card.status())) {
                String itineraryNote = groundedItinerarySummary(card, content, normalizedContent, language);
                if (itineraryNote != null) {
                    additions.append("\n\n").append(itineraryNote);
                }
            }
            if (usdBudget != null && !addedUsdNote
                    && ("SERVICE_LIST".equals(card.type()) || "ITINERARY".equals(card.type()))) {
                String usdNote = formatUsdConversionNote(usdBudget, card, userMessage, language, messages);
                if (usdNote != null && !normalizedContent.contains("usd") && !normalizedContent.contains("ty gia")
                        && !normalizedContent.contains("exchange rate")) {
                    additions.append("\n\n").append(usdNote);
                    addedUsdNote = true;
                }
            }
            if (!addedPromoNote
                    && ("SERVICE_LIST".equals(card.type()) || "ITINERARY".equals(card.type()))
                    && (asksPromo || (card.facts().get("limitations") instanceof List<?> lims
                            && lims.stream().anyMatch("PROMO_ELIGIBILITY_AND_EXPIRY_NOT_VERIFIED_IN_SEARCH"::equals)))
                    && !normalizedContent.contains("promo_eligibility")
                    && !normalizedContent.contains("khong xac minh khuyen mai")
                    && !normalizedContent.contains("chua xac minh")
                    && !normalizedContent.contains("not verified in search")) {
                additions.append("\n\n").append(language == SupportedLanguage.EN
                        ? "Promotion & exclusion note: Search results do not verify promotional eligibility, discount codes, or expiry (`PROMO_ELIGIBILITY_AND_EXPIRY_NOT_VERIFIED_IN_SEARCH`); lower-priced promo options may be excluded under active schedule, budget, or inventory filters. Verify eligible promotions directly at checkout."
                        : "Lưu ý khuyến mãi & điều kiện lọc: Kết quả tìm kiếm chưa xác minh điều kiện áp dụng hay hạn dùng khuyến mãi (`PROMO_ELIGIBILITY_AND_EXPIRY_NOT_VERIFIED_IN_SEARCH`); các gói giá thấp có thể đã bị loại do khác bộ lọc ngày/giờ, ngân sách hoặc trạng thái mở bán thực tế. Vui lòng kiểm tra ưu đãi chính thức tại bước thanh toán.");
                addedPromoNote = true;
            }
        }
        if (!additions.isEmpty()) {
            response.setContent(content + additions);
        }
    }

    private boolean needsNonSwimmerAdvisory(AssistantArtifact card, String userMessage) {
        String normUser = TravelQueryParser.normalize(userMessage);
        if (normUser.matches(".*(khong biet boi|khong boi|non[- ]?swimmer).*")) {
            return true;
        }
        boolean excludedDiving = false;
        boolean hasParticipationLimit = card.facts().get("limitations") instanceof List<?> limits
                && limits.stream().anyMatch("PARTICIPATION_REQUIREMENTS_NEED_VENDOR_VERIFICATION"::equals);
        if (card.facts().get("context") instanceof Map<?, ?> ctx
                && ctx.get("criteria") instanceof Map<?, ?> crit) {
            if (crit.get("excludedActivities") instanceof List<?> ex) {
                excludedDiving = ex.stream().anyMatch("lan"::equals);
            }
            if (!hasParticipationLimit && crit.get("unsupportedConstraints") instanceof List<?> uc) {
                hasParticipationLimit = uc.stream().anyMatch("PARTICIPATION_REQUIREMENTS_NEED_VENDOR_VERIFICATION"::equals);
            }
        }
        return hasParticipationLimit && excludedDiving;
    }

    private String groundedItinerarySummary(
            AssistantArtifact card,
            String content,
            String normalizedContent,
            SupportedLanguage language
    ) {
        if (!(card.facts().get("alternatives") instanceof List<?> alts) || alts.isEmpty()) return null;
        if (!(alts.getFirst() instanceof Map<?, ?> alt) || !(alt.get("plan") instanceof Map<?, ?> plan)) return null;
        if (!(plan.get("items") instanceof List<?> items) || items.isEmpty()) return null;

        boolean missingItemOrTransit = items.size() >= 2
                && !normalizedContent.contains("phut") && !normalizedContent.contains("minute")
                && !normalizedContent.contains("di chuyen") && !normalizedContent.contains("transfer");
        List<String> lines = new ArrayList<>();
        NumberFormat fmt = NumberFormat.getNumberInstance(language.locale());
        for (Object itemObj : items) {
            if (!(itemObj instanceof Map<?, ?> item)) continue;
            String name = item.get("serviceName") instanceof String n ? n : "";
            if (!name.isBlank() && !content.contains(name)) {
                missingItemOrTransit = true;
            }
            String start = formatTimePart(item.get("start"));
            String end = formatTimePart(item.get("end"));
            String price = item.get("partyTotal") instanceof Number p ? fmt.format(p) + (language == SupportedLanguage.EN ? " VND" : " ₫") : "";
            int travel = item.get("estimatedTravelMinutes") instanceof Number m ? m.intValue() : 0;
            String travelNote = travel > 0
                    ? (language == SupportedLanguage.EN ? ", ~" + travel + " min transfer" : ", di chuyển ~" + travel + " phút")
                    : "";
            lines.add("- " + start + "–" + end + " | " + name + " (" + price + travelNote + ")");
        }
        if (!missingItemOrTransit || lines.isEmpty()) return null;
        String totalStr = plan.get("totalPrice") instanceof Number tot ? fmt.format(tot) : "?";
        String header = language == SupportedLanguage.EN
                ? "Verified itinerary schedule (estimated total: " + totalStr + " VND):"
                : "Lịch trình xác thực từ hệ thống (tổng ước tính: " + totalStr + " ₫):";
        return header + "\n" + String.join("\n", lines);
    }

    private String formatTimePart(Object dateTimeVal) {
        if (dateTimeVal instanceof List<?> parts && parts.size() >= 5) {
            return String.format("%02d:%02d", ((Number) parts.get(3)).intValue(), ((Number) parts.get(4)).intValue());
        }
        String text = String.valueOf(dateTimeVal);
        int t = text.indexOf('T');
        return t >= 0 && text.length() >= t + 6 ? text.substring(t + 1, t + 6) : text;
    }

    private String formatUsdConversionNote(
            BigDecimal usdBudget,
            AssistantArtifact card,
            String userMessage,
            SupportedLanguage language,
            LocalizedMessageService messages
    ) {
        BigDecimal vndBudget = card.facts().get("effectiveTotalBudget") instanceof Number n
                ? new BigDecimal(n.toString())
                : TravelQueryParser.budget(userMessage);
        if (vndBudget == null) return null;
        NumberFormat fmt = NumberFormat.getNumberInstance(language.locale());
        String usdDisplay = usdBudget.stripTrailingZeros().toPlainString();
        String vndDisplay = fmt.format(vndBudget);
        String rateDisplay = fmt.format(TravelQueryParser.usdToVndRate());
        return messages.get("ai.search.usd_converted", language, usdDisplay, vndDisplay, rateDisplay);
    }

    String weatherSummaryLine(List<AssistantArtifact> cards, SupportedLanguage language) {
        for (AssistantArtifact card : cards) {
            if (!"WEATHER".equals(card.type()) || !"AVAILABLE".equals(card.status())) continue;
            Map<String, Object> f = card.facts();
            Object loc = f.get("location"), date = f.get("date");
            Object wind = f.get("peakWindSpeed"), gust = f.get("peakWindGust");
            Object wave = f.get("peakWaveHeight"), rain = f.get("totalPrecipitation");
            if (wind == null && wave == null) continue;
            return language == SupportedLanguage.EN
                    ? String.format(Locale.US, "Area forecast (%s, %s): wind %s km/h, gusts %s km/h, waves %s m, rain %s mm.",
                            loc, date, CustomerResponseGuardrail.fmtMetric(wind), CustomerResponseGuardrail.fmtMetric(gust),
                            CustomerResponseGuardrail.fmtMetric(wave), CustomerResponseGuardrail.fmtMetric(rain))
                    : String.format(Locale.US, "Dự báo khu vực (%s, %s): gió %s km/h, gió giật %s km/h, sóng %s m, mưa %s mm.",
                            loc, date, CustomerResponseGuardrail.fmtMetric(wind), CustomerResponseGuardrail.fmtMetric(gust),
                            CustomerResponseGuardrail.fmtMetric(wave), CustomerResponseGuardrail.fmtMetric(rain));
        }
        return null;
    }
}
