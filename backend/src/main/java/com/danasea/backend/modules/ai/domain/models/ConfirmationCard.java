package com.danasea.backend.modules.ai.domain.models;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@JsonIgnoreProperties(ignoreUnknown = true)
public class ConfirmationCard {

    public static final Duration PENDING_TTL = Duration.ofMinutes(5);
    public static final String STATUS_PENDING = "PENDING";
    public static final String STATUS_CONFIRMED = "CONFIRMED";
    public static final String STATUS_EXPIRED = "EXPIRED";
    public static final String STATUS_CANCELLED = "CANCELLED";

    private String id;
    private UUID conversationId;
    private UUID serviceId;
    private String serviceName;
    private String primaryImageUrl;
    private BigDecimal averageRating;
    private Integer durationMinutes;
    private UUID slotId;
    private UUID optionId;
    private String optionName;
    private Integer participantsCount;
    private BigDecimal price; // The price when the card was generated (or grand total for multi-item cards)
    private String date; // Booking date/slot
    private Integer quantity;
    private List<Integer> participantsPerPackage;
    private List<Item> items;
    private String status; // PENDING, CONFIRMED, EXPIRED, CANCELLED
    private LocalDateTime createdAt;
    private String reason;
    private String locale;
    private UUID ownerId;
    private UUID confirmedBy;
    private Map<String, Object> confirmationOutcome;

    @Builder.Default
    private int retryCount = 0; // Number of times this card has been re-generated

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class Item {
        private UUID serviceId;
        private String serviceName;
        private String primaryImageUrl;
        private BigDecimal averageRating;
        private Integer durationMinutes;
        private UUID optionId;
        private String optionName;
        private UUID slotId;
        private Integer participantsCount;
        private BigDecimal price; // Unit price when the card was generated
        private BigDecimal partyTotal; // Line total for this item
        private String date;
        private Integer quantity;
        private List<Integer> participantsPerPackage;
    }

    @JsonIgnore
    public boolean isMultiItem() {
        return items != null && items.size() > 1;
    }

    @JsonIgnore
    public List<Item> resolvedItems() {
        if (items != null && !items.isEmpty()) {
            return items;
        }
        int qty = quantity != null ? quantity : 1;
        BigDecimal computedTotal = price != null ? price.multiply(BigDecimal.valueOf(qty)) : null;
        return List.of(Item.builder()
                .serviceId(serviceId)
                .serviceName(serviceName)
                .primaryImageUrl(primaryImageUrl)
                .averageRating(averageRating)
                .durationMinutes(durationMinutes)
                .optionId(optionId)
                .optionName(optionName)
                .slotId(slotId)
                .participantsCount(participantsCount)
                .price(price)
                .partyTotal(computedTotal)
                .date(date)
                .quantity(quantity)
                .participantsPerPackage(participantsPerPackage)
                .build());
    }

    public void markConfirmed() {
        this.status = STATUS_CONFIRMED;
    }

    public void markCancelled() {
        this.status = STATUS_CANCELLED;
    }
}
