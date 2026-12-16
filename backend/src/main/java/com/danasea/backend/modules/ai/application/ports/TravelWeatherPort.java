package com.danasea.backend.modules.ai.application.ports;

import java.time.Instant;
import java.util.Locale;
import java.util.Map;

import com.danasea.backend.modules.service.application.api.AiCatalogReadApi.PublishedService;
import com.danasea.backend.modules.service.application.api.AiCatalogReadApi.Slot;

public interface TravelWeatherPort {
    record Assessment(String status, boolean acceptable, boolean provisional, String alertLevel,
                      String message, String dataCoverage, String provider, Instant forecastAt, Instant checkedAt,
                      Instant validUntil, String timezone, Map<String, Double> metrics, Map<String, Double> thresholds,
                      boolean requiresRevalidation) {
        public Assessment(String status, boolean acceptable, boolean provisional, String alertLevel,
                          String message, String dataCoverage) {
            this(status, acceptable, provisional, alertLevel, message, dataCoverage, null, null, Instant.now(),
                    null, "Asia/Ho_Chi_Minh", Map.of(), Map.of(), !acceptable || provisional);
        }

        public String forecastConfidence() {
            if ("NOT_REQUIRED".equals(status)) return "NOT_REQUIRED";
            if ("UNKNOWN".equals(status) || "STALE".equals(status) || "WAITING_FOR_FORECAST".equals(status)) {
                return "UNVERIFIED";
            }
            return (provisional || "PROVISIONAL".equals(status)) ? "PROVISIONAL" : "VERIFIED";
        }

        public String assessmentColour() {
            if (alertLevel != null && !alertLevel.isBlank()) {
                return alertLevel.trim().toUpperCase(Locale.ROOT);
            }
            if ("UNSAFE".equals(status)) return "RED";
            if ("CAUTION".equals(status)) return "YELLOW";
            return null;
        }

        public String operationalDecision() {
            return switch (status == null ? "UNKNOWN" : status) {
                case "UNSAFE" -> "HOLD_UNSAFE";
                case "CAUTION" -> "CAUTION_WATCH";
                case "ACCEPTABLE" -> "BOOKABLE_VERIFY_ONSITE";
                case "NOT_REQUIRED" -> "NOT_REQUIRED";
                default -> "UNVERIFIED_RECHECK";
            };
        }
    }
    Assessment assess(PublishedService service, Slot slot);
}
