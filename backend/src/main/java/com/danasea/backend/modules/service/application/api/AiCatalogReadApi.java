package com.danasea.backend.modules.service.application.api;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.UUID;

import com.danasea.backend.shared.i18n.SupportedLanguage;

public interface AiCatalogReadApi {
    record Query(String keyword, UUID categoryId, LocalDate from, LocalDate to, int partySize,
                 Double latitude, Double longitude, Double radiusKm, int limit, SupportedLanguage language,
                 BigDecimal totalBudget, LocalTime dayStart, LocalTime dayEnd, List<String> includedActivities,
                 List<String> excludedActivities, String mode, int offset, List<String> rankingInterests,
                 String optionType, String locationKeyword) {
        public Query(String keyword, UUID categoryId, LocalDate from, LocalDate to, int partySize,
                     Double latitude, Double longitude, Double radiusKm, int limit, SupportedLanguage language,
                     BigDecimal totalBudget, LocalTime dayStart, LocalTime dayEnd, List<String> includedActivities,
                     List<String> excludedActivities, String mode, int offset, List<String> rankingInterests) {
            this(keyword, categoryId, from, to, partySize, latitude, longitude, radiusKm, limit, language,
                    totalBudget, dayStart, dayEnd, includedActivities, excludedActivities, mode, offset, rankingInterests,
                    null, null);
        }

        public Query(String keyword, UUID categoryId, LocalDate from, LocalDate to, int partySize,
                     Double latitude, Double longitude, Double radiusKm, int limit, SupportedLanguage language) {
            this(keyword, categoryId, from, to, partySize, latitude, longitude, radiusKm, limit, language,
                    null, null, null, List.of(), List.of(), "SEARCH", 0, List.of(), null, null);
        }
    }
    record Option(UUID id, String name, String pricingUnit, BigDecimal unitPrice, int quantity,
                  BigDecimal partyTotal, String benefits, List<Slot> slots, Integer maxPaxPerPackage,
                  String optionType) {
        public Option(UUID id, String name, String pricingUnit, BigDecimal unitPrice, int quantity,
                      BigDecimal partyTotal, String benefits, List<Slot> slots, Integer maxPaxPerPackage) {
            this(id, name, pricingUnit, unitPrice, quantity, partyTotal, benefits, slots, maxPaxPerPackage, null);
        }

        public Option(UUID id, String name, String pricingUnit, BigDecimal unitPrice, int quantity,
                      BigDecimal partyTotal, String benefits, List<Slot> slots) {
            this(id, name, pricingUnit, unitPrice, quantity, partyTotal, benefits, slots, null, null);
        }
    }
    record Slot(UUID id, LocalDate date, LocalTime start, LocalTime end, int availableQuantity) {}
    record PublishedService(UUID id, UUID vendorId, String name, String description, UUID categoryId,
                            String categoryName, String categorySlug, String address, Double latitude,
                            Double longitude, Integer durationMinutes, boolean weatherSensitive,
                            BigDecimal averageRating, int reviewCount, List<Option> options,
                            String primaryImageUrl) {
        public PublishedService(UUID id, UUID vendorId, String name, String description, UUID categoryId,
                                String categoryName, String categorySlug, String address, Double latitude,
                                Double longitude, Integer durationMinutes, boolean weatherSensitive,
                                BigDecimal averageRating, int reviewCount, List<Option> options) {
            this(id, vendorId, name, description, categoryId, categoryName, categorySlug, address, latitude,
                    longitude, durationMinutes, weatherSensitive, averageRating, reviewCount, options, null);
        }
    }

    record SearchPage(List<PublishedService> services, Integer nextOffset, boolean exhausted,
                      int inspectedCandidates, List<String> limitations) {}
    List<PublishedService> search(Query query);
    default SearchPage searchPage(Query query) {
        List<PublishedService> items = search(query);
        return new SearchPage(items, items.size() >= query.limit() ? query.offset() + items.size() : null,
                false, items.size(), List.of("LEGACY_RETRIEVAL_COVERAGE_UNKNOWN"));
    }
    PublishedService find(UUID id, Query query);
    PublishedService metadata(UUID id, SupportedLanguage language);
}
