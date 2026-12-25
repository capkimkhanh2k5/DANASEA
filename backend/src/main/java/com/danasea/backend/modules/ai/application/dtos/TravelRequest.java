package com.danasea.backend.modules.ai.application.dtos;

import java.math.BigDecimal;
import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.regex.Pattern;

import com.danasea.backend.modules.ai.domain.models.TravelContext;
import com.danasea.backend.modules.ai.domain.models.TravelCriteria;
import com.danasea.backend.modules.ai.domain.services.TravelQueryParser;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;

public record TravelRequest(@Size(max = 1000) String query, UUID categoryId, BigDecimal totalBudget,
                            @Min(1) @Max(100) Integer partySize,
                            LocalDate from, LocalDate to, LocalTime dayStart, LocalTime dayEnd,
                            Double latitude, Double longitude, Double radiusKm,
                            @Size(max = 20) List<@Size(max = 100) String> interests,
                            @Min(1) @Max(50) Integer limit, @Min(1) @Max(10) Integer maxActivities,
                            Boolean weatherSafeOnly, @Size(max = 32) String budgetBasis,
                            @Size(max = 10) List<@Size(max = 100) String> excludedInterests,
                            Boolean useSavedPreferences, @Min(0) @Max(500) Integer offset,
                            @Size(max = 64) String optionType, Boolean promoInquiry, Boolean usdBudget) {
    private static final Pattern PARTICIPATION_REQUIREMENTS_CUE = Pattern.compile(
            "tre em|tre nho|em be|con nho|\\d{1,2}\\s*(?:be|tuoi)\\b|children|child|kids?|"
                    + "biet boi|khong boi|boi loi|non-swimmer|non swimmer|swim|thiet bi|equipment|wheelchair");
    private static final Pattern NEAR_ME_CUE = Pattern.compile("gan toi|near me|my location");
    private static final Pattern HOI_AN_CUE = Pattern.compile("\\bhoi an\\b");
    private static final Pattern EXPLICIT_GROUP_BUDGET_CUE = Pattern.compile(
            "ca nhom|ca hai|tong|total|\\bboth\\b|group budget|gia dinh|family");
    public TravelRequest(String query, UUID categoryId, BigDecimal totalBudget, Integer partySize,
                         LocalDate from, LocalDate to, LocalTime dayStart, LocalTime dayEnd,
                         Double latitude, Double longitude, Double radiusKm, List<String> interests,
                         Integer limit, Integer maxActivities, Boolean weatherSafeOnly) {
        this(query, categoryId, totalBudget, partySize, from, to, dayStart, dayEnd, latitude, longitude,
                radiusKm, interests, limit, maxActivities, weatherSafeOnly, null, null, null, null, null, null, null);
    }

    public TravelRequest(String query, UUID categoryId, BigDecimal totalBudget, Integer partySize,
                         LocalDate from, LocalDate to, LocalTime dayStart, LocalTime dayEnd,
                         Double latitude, Double longitude, Double radiusKm, List<String> interests,
                         Integer limit, Integer maxActivities, Boolean weatherSafeOnly, String budgetBasis,
                         List<String> excludedInterests, Boolean useSavedPreferences, Integer offset) {
        this(query, categoryId, totalBudget, partySize, from, to, dayStart, dayEnd, latitude, longitude,
                radiusKm, interests, limit, maxActivities, weatherSafeOnly, budgetBasis,
                excludedInterests, useSavedPreferences, offset, null, null, null);
    }

    public TravelContext context() {
        Integer parsedParty = TravelQueryParser.partySize(query);
        LocalDate[] dates;
        LocalTime[] times;
        try { dates = TravelQueryParser.dates(query); times = TravelQueryParser.times(query); }
        catch (DateTimeException exception) { throw new IllegalArgumentException("Invalid date or time in travel criteria", exception); }
        List<String> defaults = new ArrayList<>();
        List<String> unsupported = new ArrayList<>();
        List<String> questions = new ArrayList<>();
        String normalized = TravelQueryParser.normalize(query);
        if (partySize == null && parsedParty == null) {
            defaults.add("partySize");
            if (TravelQueryParser.mentionsCollectiveGroup(query)) questions.add("PARTY_SIZE_REQUIRED");
        }
        if (from == null && dates[0] == null) defaults.add("dateRange");
        if (dayStart == null && times[0] == null) defaults.add("dayStart");
        if (dayEnd == null && times[1] == null) defaults.add("dayEnd");
        if (PARTICIPATION_REQUIREMENTS_CUE.matcher(normalized).find()) {
            unsupported.add("PARTICIPATION_REQUIREMENTS_NEED_VENDOR_VERIFICATION");
        }
        if (Boolean.TRUE.equals(promoInquiry)) {
            unsupported.add("PROMO_ELIGIBILITY_AND_EXPIRY_NOT_VERIFIED_IN_SEARCH");
        }
        if (Boolean.TRUE.equals(usdBudget)) {
            unsupported.add("USD_EXCHANGE_RATE_REFERENCE_ONLY");
        }
        if (latitude == null && NEAR_ME_CUE.matcher(normalized).find()) questions.add("COORDINATES_REQUIRED");
        if (latitude == null && HOI_AN_CUE.matcher(normalized).find()) unsupported.add("PLACE_NAME_REQUIRES_COORDINATES");
        BigDecimal parsedBudget = TravelQueryParser.budget(query);
        if (totalBudget == null && parsedBudget == null && TravelQueryParser.requestsBudget(query)) {
            questions.add("BUDGET_REQUIRED");
        }
        String basis = budgetBasis == null ? TravelQueryParser.perPersonBudget(query) ? "PER_PERSON" : "TOTAL" : budgetBasis;
        if (totalBudget == null && parsedBudget != null && !TravelQueryParser.perPersonBudget(query)
                && !EXPLICIT_GROUP_BUDGET_CUE.matcher(normalized).find()) {
            defaults.add("budgetBasis=TOTAL");
        }
        List<String> exclusions = new ArrayList<>(TravelQueryParser.excludedActivities(query));
        if (excludedInterests != null && (excludedInterests.size() > 10 || excludedInterests.stream().anyMatch(value -> value == null || value.length() > 100))) throw new IllegalArgumentException("Invalid excluded interests");
        if (excludedInterests != null) exclusions.addAll(excludedInterests.stream().map(TravelQueryParser::normalize).toList());
        int party = partySize != null ? partySize : parsedParty == null ? 1 : parsedParty;
        // Explicit totalBudget always denotes the party total, preserving the existing API contract.
        BigDecimal budget = totalBudget != null ? totalBudget : parsedBudget;
        if (totalBudget == null && budget != null && "PER_PERSON".equals(basis)) budget = budget.multiply(BigDecimal.valueOf(party));
        Integer parsedMaxActivities = TravelQueryParser.maxActivities(query);
        int resolvedMaxActivities = maxActivities != null ? maxActivities : parsedMaxActivities != null ? parsedMaxActivities : 3;
        String resolvedOptionType = (optionType != null && !optionType.isBlank())
                ? optionType.trim().toUpperCase(Locale.ROOT)
                : TravelQueryParser.requestedOptionType(query);
        TravelContext context = new TravelContext(query, categoryId, budget, party,
                from != null ? from : dates[0], to != null ? to : from != null ? from : dates[1],
                dayStart != null ? dayStart : times[0], dayEnd != null ? dayEnd : times[1], latitude, longitude, radiusKm,
                interests, limit == null ? 15 : limit, resolvedMaxActivities,
                Boolean.TRUE.equals(weatherSafeOnly), new TravelCriteria(basis, TravelQueryParser.includedActivities(query),
                exclusions.stream().distinct().toList(), defaults, unsupported, questions, offset == null ? 0 : offset,
                Boolean.TRUE.equals(useSavedPreferences),
                resolvedOptionType,
                latitude == null ? TravelQueryParser.locationKeyword(query) : null));
        context.validateCurrentDates();
        return context;
    }
}
