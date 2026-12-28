package com.danasea.backend.modules.ai.application.usecases;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import com.danasea.backend.modules.ai.application.api.CustomerPreferenceReadApi;
import com.danasea.backend.modules.ai.application.ports.DecisionModelPort;
import com.danasea.backend.modules.ai.application.ports.TravelDataPort;
import com.danasea.backend.modules.ai.application.ports.TravelWeatherPort;
import com.danasea.backend.modules.ai.domain.models.DecisionResult;
import com.danasea.backend.modules.ai.domain.models.DecisionTask;
import com.danasea.backend.modules.ai.domain.models.TravelContext;
import com.danasea.backend.modules.ai.domain.models.TravelCriteria;
import com.danasea.backend.modules.ai.domain.services.TravelQueryParser;
import com.danasea.backend.modules.service.application.api.CategoryInterest;
import com.danasea.backend.modules.service.application.api.TravelInterestTopic;
import com.danasea.backend.modules.service.application.api.AiCatalogReadApi.Option;
import com.danasea.backend.modules.service.application.api.AiCatalogReadApi.PublishedService;
import com.danasea.backend.modules.service.application.api.AiCatalogReadApi.Query;
import com.danasea.backend.modules.service.application.api.AiCatalogReadApi.Slot;
import com.danasea.backend.shared.i18n.SupportedLanguage;

import lombok.RequiredArgsConstructor;

@Service
@RequiredArgsConstructor
public class DiscoverServicesUseCase {
    public record Candidate(PublishedService service, BigDecimal minimumPartyTotal, Double distanceKm,
                            double score, List<String> reasonCodes, DecisionResult relevance) {}
    public record Result(String status, String mode, TravelContext context, String retrievalKeyword,
                         BigDecimal effectiveTotalBudget, List<Candidate> candidates, List<String> requiredInputs,
                         DecisionResult intent, String rankingMethod, boolean exhaustive, List<String> limitations, TravelCriteria resolvedCriteria,
                         Instant checkedAt, Integer nextOffset, String rankingVersion, UUID recommendationId) {}

    private static final Pattern NON_ALNUM_RUN = Pattern.compile("[^a-z0-9]+");
    private static final Set<String> NAME_MATCH_STOPWORDS = Set.of(
            "va", "cho", "tai", "cua", "nguoi", "ngay", "suat", "dich", "vu", "tour", "bien");

    private final TravelDataPort data;
    private final DecisionModelPort decisions;
    private final TravelWeatherPort weather;

    private CustomerPreferenceReadApi preferences;

    @Autowired
    public void setPreferences(CustomerPreferenceReadApi preferences) { this.preferences = preferences; }

    public Result execute(TravelContext context, String mode, SupportedLanguage language) {
        return execute(context, mode, language, null);
    }

    public Result execute(TravelContext context, String mode, SupportedLanguage language, UUID userId) {
        context.validateCurrentDates();
        if (!List.of("SEARCH", "RECOMMENDATION", "NEARBY").contains(mode)) throw new IllegalArgumentException("Invalid discovery mode");
        if (!context.criteria().clarificationQuestions().isEmpty()) {
            return missing(context, mode, context.criteria().clarificationQuestions());
        }
        if ("NEARBY".equals(mode) && context.latitude() == null) return missing(context, mode, List.of("latitude", "longitude"));
        Result primary = runDiscovery(context, mode, language, userId, List.of());
        LocalDate today = LocalDate.now(TravelContext.ZONE);
        if (("SEARCH".equals(mode) || "RECOMMENDATION".equals(mode) || "NEARBY".equals(mode))
                && "NO_MATCHES".equals(primary.status())
                && context.from().equals(today)
                && context.to().equals(today)
                && !TravelQueryParser.mentionsToday(context.query())) {
            TravelContext expanded = new TravelContext(
                    context.query(), context.categoryId(), context.totalBudget(), context.partySize(),
                    today, today.plusDays(7), context.dayStart(), context.dayEnd(),
                    context.latitude(), context.longitude(), context.radiusKm(),
                    context.interests(), context.limit(), context.maxActivities(), context.weatherSafeOnly(), context.criteria());
            return runDiscovery(expanded, mode, language, userId, List.of("EXPANDED_DATE_WINDOW_UPCOMING_7D"));
        }
        return primary;
    }

    private Result runDiscovery(TravelContext context, String mode, SupportedLanguage language, UUID userId, List<String> extraLimitations) {
        CustomerPreferenceReadApi.Signals signals = preferences != null && userId != null && context.criteria().useSavedPreferences()
                ? preferences.load(userId) : null;
        List<String> requestedIncluded = context.criteria().includedActivities().isEmpty()
                ? TravelQueryParser.includedActivities(context.query()) : context.criteria().includedActivities();
        boolean widenForMulti = "RECOMMENDATION".equals(mode)
                && TravelQueryParser.isMultiActivityOrMultiAreaRequest(context.query())
                && requestedIncluded.size() == 1;
        String keyword = widenForMulti ? null : TravelQueryParser.activityKeyword(context.query());
        BigDecimal budget = context.totalBudget() != null ? context.totalBudget() : TravelQueryParser.budget(context.query());
        if (context.totalBudget() == null && budget != null && TravelQueryParser.perPersonBudget(context.query())) {
            budget = budget.multiply(BigDecimal.valueOf(context.partySize()));
        }
        final BigDecimal effectiveBudget = budget;
        if (budget != null && budget.compareTo(new BigDecimal("1000000000")) > 0) {
            throw new IllegalArgumentException("Parsed budget exceeds the supported maximum");
        }
        Query query = query(context, keyword, language, mode, budget, signals, widenForMulti, requestedIncluded);
        long deadline = System.nanoTime() + Duration.ofSeconds(8).toNanos();
        List<Candidate> candidates = new ArrayList<>();
        Map<UUID, TravelWeatherPort.Assessment> weatherCache = new HashMap<>();
        List<String> exclusions = new ArrayList<>(TravelQueryParser.excludedActivities(context.query()));
        exclusions.addAll(context.criteria().excludedActivities());
        if (signals != null && signals.personalizationEnabled()) exclusions.addAll(signals.exclusions().stream().map(TravelQueryParser::normalize).toList());
        boolean strictSupSearch = !widenForMulti && requestedIncluded.equals(List.of("sup")) && !exclusions.contains("sup");
        String requestedOptionType = context.criteria().optionType() != null
                ? context.criteria().optionType() : TravelQueryParser.requestedOptionType(context.query());
        String requestedLocation = context.criteria().locationKeyword() != null
                ? context.criteria().locationKeyword()
                : (context.latitude() == null ? TravelQueryParser.locationKeyword(context.query()) : null);
        var page = data.searchPage(query);
        List<PublishedService> retrieved = page == null ? data.search(query) : page.services();
        for (PublishedService service : retrieved) {
            if (matchesAnyExclusion(service, exclusions)) continue;
            if (strictSupSearch && !matchesStrictSup(service)) continue;
            if (requestedLocation != null && !matchesLocation(service, requestedLocation)) continue;
            List<Option> validOptions = service.options().stream()
                    .filter(option -> requestedOptionType == null || requestedOptionType.equalsIgnoreCase(option.optionType()))
                    .filter(option -> effectiveBudget == null || option.partyTotal().compareTo(effectiveBudget) <= 0)
                    .map(option -> new Option(option.id(), option.name(), option.pricingUnit(), option.unitPrice(),
                            option.quantity(), option.partyTotal(), option.benefits(), option.slots().stream()
                            .filter(slot -> slot.availableQuantity() >= option.quantity())
                            .filter(slot -> slot.start() != null && !slot.start().isBefore(context.dayStart()))
                            .filter(slot -> endTime(slot.end(), slot.start(), service.durationMinutes()) != null)
                            .filter(slot -> !endTime(slot.end(), slot.start(), service.durationMinutes()).isAfter(context.dayEnd()))
                            .filter(slot -> !context.weatherSafeOnly() || weatherAcceptable(service, slot, weatherCache)).toList(),
                            option.maxPaxPerPackage(), option.optionType()))
                    .filter(option -> !option.slots().isEmpty()).toList();
            if (validOptions.isEmpty()) continue;
            Double distance = distance(context, service);
            if ("NEARBY".equals(mode) && distance == null || context.radiusKm() != null && (distance == null || distance > context.radiusKm())) continue;
            double baseline = baseline(context, service, distance);
            DecisionResult relevance = DecisionResult.unavailable(DecisionTask.RELEVANCE, "NOT_REQUESTED");
            if (signals != null && signals.personalizationEnabled()) {
                String text = TravelQueryParser.normalize(service.name() + " " + service.description() + " " + service.categoryName());
                for (String interest : signals.interests()) {
                    if (matchesInterest(interest, service, text)) baseline += 0.5;
                }
                if (signals.wishedServiceIds().contains(service.id())) baseline += 0.35;
                if (signals.recentlyViewedServiceIds().contains(service.id())) baseline += 0.1;
                if (signals.positiveServiceIds().contains(service.id())) baseline += 0.25;
                if (signals.negativeServiceIds().contains(service.id())) baseline -= 0.5;
            }
            PublishedService snapshot = new PublishedService(service.id(), service.vendorId(), service.name(), service.description(),
                    service.categoryId(), service.categoryName(), service.categorySlug(), service.address(), service.latitude(),
                    service.longitude(), service.durationMinutes(), service.weatherSensitive(), service.averageRating(), service.reviewCount(), validOptions,
                    service.primaryImageUrl());
            List<String> reasons = new ArrayList<>(List.of("PUBLISHED", "CURRENT_BOOKABLE_OPTION", "PARTY_QUOTE"));
            if (budget != null) reasons.add("WITHIN_TOTAL_BUDGET");
            if (distance != null) reasons.add("DISTANCE_KNOWN");
            if (relevance.available()) reasons.add("QUYET_RELEVANCE_SUGGESTION");
            candidates.add(new Candidate(snapshot, validOptions.stream().map(Option::partyTotal).min(BigDecimal::compareTo).orElseThrow(),
                    distance, baseline, List.copyOf(reasons), relevance));
        }
        Comparator<Candidate> comparator = "NEARBY".equals(mode)
                ? Comparator.comparing(Candidate::distanceKm, Comparator.nullsLast(Double::compareTo)).thenComparing(Candidate::minimumPartyTotal)
                : Comparator.comparingDouble(Candidate::score).reversed().thenComparing(candidate -> candidate.service().id());
        candidates.sort(comparator);
        if ("RECOMMENDATION".equals(mode)) {
            for (int index = 0; index < Math.min(5, candidates.size()) && System.nanoTime() < deadline; index++) {
                Candidate candidate = candidates.get(index);
                DecisionResult relevance = decisions.decide(DecisionTask.RELEVANCE,
                        Map.of("context", Map.of("query", context.query(), "interests", context.interests()),
                                "service", Map.of("name", candidate.service().name(), "description", truncate(candidate.service().description(), 900))));
                Double score = relevance.score("relevance");
                List<String> reasons = new ArrayList<>(candidate.reasonCodes());
                if (score != null) reasons.add("QUYET_RELEVANCE_SUGGESTION");
                if (signals != null && signals.personalizationEnabled()) reasons.add("CONSENTED_PREFERENCE_SIGNALS");
                candidates.set(index, new Candidate(candidate.service(), candidate.minimumPartyTotal(), candidate.distanceKm(),
                        candidate.score() + (score == null ? 0 : Math.max(0, Math.min(3, score)) / 3), List.copyOf(reasons), relevance));
            }
            candidates.sort(comparator);
        }
        List<Candidate> ranked = candidates.stream().limit(context.limit()).toList();
        DecisionResult intent = context.query().isBlank() || System.nanoTime() >= deadline
                ? DecisionResult.unavailable(DecisionTask.INTENT, "EMPTY_QUERY_OR_DEADLINE")
                : decisions.decide(DecisionTask.INTENT, Map.of("message", context.query()));
        List<String> limitations = new ArrayList<>(List.of("CURRENT_INVENTORY_REVALIDATED_AT_BOOKING", "CATALOG_SCAN_LIMIT_10000", "PAGINATION_CAN_CHANGE_WITH_INVENTORY"));
        LocalDate today = LocalDate.now(TravelContext.ZONE);
        if (context.to().isAfter(today.plusDays(TravelContext.WEATHER_FORECAST_HORIZON_DAYS))) {
            limitations.add("WEATHER_FORECAST_UNAVAILABLE_BEYOND_16_DAYS");
            if (context.weatherSafeOnly()) {
                limitations.add("WEATHER_SAFE_FILTER_UNVERIFIED_BEYOND_16_DAYS");
            }
        }
        if (!context.to().isBefore(today.plusDays(TravelContext.PROVISIONAL_WEATHER_START_DAYS))
                && !context.from().isAfter(today.plusDays(TravelContext.WEATHER_FORECAST_HORIZON_DAYS))) {
            limitations.add("WEATHER_FORECAST_PROVISIONAL_DAYS_9_TO_16");
        }
        limitations.addAll(extraLimitations);
        limitations.addAll(context.criteria().unsupportedConstraints());
        if (TravelQueryParser.asksAboutPromotion(context.query())
                && !limitations.contains("PROMO_ELIGIBILITY_AND_EXPIRY_NOT_VERIFIED_IN_SEARCH")) {
            limitations.add("PROMO_ELIGIBILITY_AND_EXPIRY_NOT_VERIFIED_IN_SEARCH");
        }
        if (TravelQueryParser.hasUsdBudget(context.query())
                && !limitations.contains("USD_EXCHANGE_RATE_REFERENCE_ONLY")) {
            limitations.add("USD_EXCHANGE_RATE_REFERENCE_ONLY");
        }
        if (page != null) limitations.addAll(page.limitations());
        boolean partialWeather = context.weatherSafeOnly() && weatherCache.values().stream().anyMatch(assessment -> !assessment.acceptable() && !"UNSAFE".equals(assessment.status()))
                || context.weatherSafeOnly() && weatherCache.size() >= 20
                || context.weatherSafeOnly() && page != null && !page.exhausted();
        if (partialWeather) limitations.add("WEATHER_PARTIAL_REVALIDATION_REQUIRED");
        UUID recommendationId = "RECOMMENDATION".equals(mode) && userId != null && preferences != null
                ? preferences.recordRecommendation(userId, ranked.stream().map(candidate -> candidate.service().id()).toList(), fingerprint(context.toString())) : null;
        return new Result(partialWeather || limitations.contains("CATALOG_SCAN_PARTIAL_COVERAGE") ? "PARTIAL" : ranked.isEmpty() ? "NO_MATCHES" : "AVAILABLE", mode, context, keyword, budget, ranked,
                List.of(), intent, "RECOMMENDATION".equals(mode) ? "CONTEXTUAL_BASELINE_WITH_OPTIONAL_QUYET" : "CATALOG_BASELINE", false,
                List.copyOf(limitations), context.criteria(), Instant.now(), page == null ? ranked.size() == context.limit() ? context.criteria().offset() + ranked.size() : null : page.nextOffset(),
                "danasea-customer-ranking-v2", recommendationId);
    }

    private Result missing(TravelContext context, String mode, List<String> questions) {
        return new Result("NEEDS_INPUT", mode, context, null, context.totalBudget(), List.of(), questions,
                DecisionResult.unavailable(DecisionTask.INTENT, "NOT_REQUESTED"), "CONTEXTUAL_BASELINE", false,
                context.criteria().unsupportedConstraints(), context.criteria(), Instant.now(), null, "danasea-customer-ranking-v2", null);
    }

    private boolean weatherAcceptable(PublishedService service, Slot slot,
                                      Map<UUID, TravelWeatherPort.Assessment> cache) {
        if (!service.weatherSensitive()) return true;
        if (!cache.containsKey(slot.id()) && cache.size() >= 20) return false;
        return cache.computeIfAbsent(slot.id(), ignored -> weather.assess(service, slot)).acceptable();
    }

    public PublishedService detail(UUID id, TravelContext context, SupportedLanguage language) {
        return data.find(id, query(context, null, language));
    }

    public Query query(TravelContext context, String keyword, SupportedLanguage language) {
        return query(context, keyword, language, "SEARCH", context.totalBudget(), null, false, List.of());
    }

    private Query query(TravelContext context, String keyword, SupportedLanguage language, String mode,
                        BigDecimal budget, CustomerPreferenceReadApi.Signals signals, boolean widenForMulti, List<String> requestedIncluded) {
        List<String> exclusions = new ArrayList<>(context.criteria().excludedActivities());
        exclusions.addAll(TravelQueryParser.excludedActivities(context.query()));
        if (signals != null && signals.personalizationEnabled()) exclusions.addAll(signals.exclusions());
        List<String> included = widenForMulti ? List.of() : (context.criteria().includedActivities().isEmpty()
                ? TravelQueryParser.includedActivities(context.query()) : context.criteria().includedActivities());
        List<String> rankingInterests = new ArrayList<>(context.interests());
        if (widenForMulti) {
            rankingInterests.addAll(requestedIncluded);
            rankingInterests.addAll(TravelQueryParser.coastalAreas(context.query()));
        }
        if (signals != null && signals.personalizationEnabled()) rankingInterests.addAll(signals.interests());
        String requestedOptionType = context.criteria().optionType() != null
                ? context.criteria().optionType() : TravelQueryParser.requestedOptionType(context.query());
        String requestedLocation = context.criteria().locationKeyword() != null
                ? context.criteria().locationKeyword()
                : (context.latitude() == null ? TravelQueryParser.locationKeyword(context.query()) : null);
        return new Query(keyword, context.categoryId(), context.from(), context.to(), context.partySize(),
                context.latitude(), context.longitude(), context.radiusKm(), Math.min(15, context.limit()), language,
                budget, context.dayStart(), context.dayEnd(), included, exclusions.stream().distinct().toList(),
                mode, context.criteria().offset(), rankingInterests.stream().distinct().limit(20).toList(),
                requestedOptionType, requestedLocation);
    }

    private boolean matchesInterest(String interest, PublishedService service, String normalizedText) {
        TravelInterestTopic topic = TravelInterestTopic.forPreference(interest);
        if (topic != null) return topic.matches(service.categorySlug());
        UUID categoryId = CategoryInterest.categoryId(interest);
        return categoryId == null
                ? normalizedText.contains(TravelQueryParser.normalize(interest))
                : categoryId.equals(service.categoryId());
    }

    private double baseline(TravelContext context, PublishedService service, Double distance) {
        double score = service.averageRating() == null ? 0 : service.averageRating().doubleValue() / 5.0 * Math.min(1, service.reviewCount() / 10.0);
        String text = TravelQueryParser.normalize(service.name() + " " + service.description() + " " + service.categoryName());
        for (String interest : context.interests()) if (text.contains(TravelQueryParser.normalize(interest))) score += 1;
        for (String activity : TravelQueryParser.includedActivities(context.query())) {
            if ("sup".equals(activity) && !matchesStrictSup(service)) continue;
            if (hasWord(text, activity)) score += 0.5;
        }
        String nameDescText = TravelQueryParser.normalize(service.name() + " " + service.description());
        String addrText = TravelQueryParser.normalize(service.address());
        for (String area : TravelQueryParser.coastalAreas(context.query())) {
            if (hasWord(nameDescText, area)) score += 0.75;
            else if (hasWord(addrText, area)) score += 0.25;
        }
        score += nameMatchScore(context.query(), service.name());
        if (distance != null) score += 1 / (1 + distance);
        return score;
    }

    private static double nameMatchScore(String query, String serviceName) {
        if (query == null || query.isBlank() || serviceName == null || serviceName.isBlank()) {
            return 0.0;
        }
        String normQuery = NON_ALNUM_RUN.matcher(TravelQueryParser.normalize(query)).replaceAll(" ").trim();
        String normName = NON_ALNUM_RUN.matcher(TravelQueryParser.normalize(serviceName)).replaceAll(" ").trim();
        if (normQuery.isBlank() || normName.isBlank()) {
            return 0.0;
        }
        String[] nameWords = normName.split("\\s+");
        if (nameWords.length >= 3 && (" " + normQuery + " ").contains(" " + normName + " ")) {
            return 3.0;
        }
        Set<String> meaningfulTokens = new LinkedHashSet<>();
        for (String token : nameWords) {
            if (token.length() >= 2 && !NAME_MATCH_STOPWORDS.contains(token)) {
                meaningfulTokens.add(token);
            }
        }
        if (meaningfulTokens.isEmpty()) {
            return 0.0;
        }
        int matched = 0;
        String paddedQuery = " " + normQuery + " ";
        for (String token : meaningfulTokens) {
            if (paddedQuery.contains(" " + token + " ")) {
                matched++;
            }
        }
        if (matched < 2) {
            return 0.0;
        }
        return 1.5 * ((double) matched / meaningfulTokens.size());
    }

    private boolean matchesStrictSup(PublishedService service) {
        String nameNorm = TravelQueryParser.normalize(service.name());
        String descNorm = TravelQueryParser.normalize(service.description());
        boolean hasSupInName = hasWord(nameNorm, "sup");
        boolean hasKayakInName = hasWord(nameNorm, "kayak") || hasWord(nameNorm, "kayaking");
        if (hasKayakInName && !hasSupInName) return false;
        return hasSupInName || hasWord(descNorm, "sup");
    }

    private boolean matchesAnyExclusion(PublishedService service, List<String> exclusions) {
        if (exclusions.isEmpty()) return false;
        String nameNorm = TravelQueryParser.normalize(service.name());
        String catNorm = TravelQueryParser.normalize(service.categoryName() + " " + service.categorySlug());
        boolean mixedSupKayakCategory = hasWord(catNorm, "sup") && hasWord(catNorm, "kayak");
        for (String raw : exclusions) {
            String exclusion = TravelQueryParser.normalize(raw);
            if (exclusion.isBlank()) continue;
            if ("lan".equals(exclusion)) {
                String combined = nameNorm + " " + catNorm;
                if (hasWord(combined, "lan") || hasWord(combined, "diving")
                        || hasWord(combined, "scuba") || hasWord(combined, "snorkel")
                        || hasWord(combined, "snorkeling")) {
                    return true;
                }
            } else if ("sup".equals(exclusion)) {
                if (hasWord(nameNorm, "sup") || (!mixedSupKayakCategory && hasWord(catNorm, "sup"))) {
                    return true;
                }
            } else if ("kayak".equals(exclusion)) {
                if (hasWord(nameNorm, "kayak") || hasWord(nameNorm, "kayaking")
                        || (!mixedSupKayakCategory && (hasWord(catNorm, "kayak") || hasWord(catNorm, "kayaking")))) {
                    return true;
                }
            } else if ("mo to nuoc".equals(exclusion)) {
                String combined = nameNorm + " " + catNorm;
                if (combined.contains("mo to nuoc") || combined.contains("jetski")
                        || combined.contains("jet ski") || combined.contains("jet-ski")) {
                    return true;
                }
            } else {
                String combined = nameNorm + " " + catNorm;
                if (combined.contains(exclusion)) return true;
            }
        }
        return false;
    }

    private static boolean matchesLocation(PublishedService service, String locationKeyword) {
        String loc = TravelQueryParser.normalize(locationKeyword);
        if (loc.isBlank()) return true;
        String target = TravelQueryParser.normalize(
                service.name() + " " + service.address() + " " + service.description());
        return target.contains(loc);
    }

    private static boolean hasWord(String text, String term) {
        if (text == null || text.isBlank() || term == null || term.isBlank()) return false;
        return Pattern.compile("(?<![a-z0-9])" + Pattern.quote(term) + "(?![a-z0-9])").matcher(text).find();
    }

    private Double distance(TravelContext context, PublishedService service) {
        if (context.latitude() == null || service.latitude() == null || service.longitude() == null) return null;
        return TravelQueryParser.distanceKm(context.latitude(), context.longitude(), service.latitude(), service.longitude());
    }

    public static LocalTime endTime(LocalTime end, LocalTime start, Integer duration) {
        if (end != null && start != null && end.isAfter(start)) return end;
        if (end == null && start != null && duration != null && duration > 0 && duration < 1440) {
            LocalTime derived = start.plusMinutes(duration);
            return derived.isAfter(start) ? derived : null;
        }
        return null;
    }

    private String fingerprint(String value) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8))); }
        catch (NoSuchAlgorithmException exception) { throw new IllegalStateException("Criteria fingerprint is unavailable", exception); }
    }

    private String truncate(String text, int limit) { return text == null ? "" : text.substring(0, Math.min(limit, text.length())); }
}
