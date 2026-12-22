package com.danasea.backend.modules.weather.domain.services;

import com.danasea.backend.modules.weather.domain.models.CategorySafetyRule;
import lombok.Builder;
import lombok.Data;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

@Slf4j
@Service
public class WeatherRuleEngine {

    public static final String ALERT_GREEN = "GREEN";
    public static final String ALERT_YELLOW = "YELLOW";
    public static final String ALERT_RED = "RED";

    @Data
    @Builder
    public static class SafetyEvaluationResult {
        private boolean isSafe;
        private String alertLevel;
        private String warningMessage;
        private List<String> details;
        private List<SafetyFinding> findings;
    }

    public record SafetyFinding(String code, Object[] args) {
        public SafetyFinding {
            args = args == null ? new Object[0] : args.clone();
        }

        @Override
        public Object[] args() {
            return args.clone();
        }
    }

    public SafetyEvaluationResult evaluate(CategorySafetyRule rule,
                                           Double waveHeight,
                                           Double windSpeed,
                                           Double windGust,
                                           Double oceanCurrent,
                                           Double visibility,
                                           Integer weatherCode) {
        return evaluateWindow(rule, waveHeight, windSpeed, windGust, oceanCurrent, visibility,
                weatherCode == null ? Set.of() : Set.of(weatherCode));
    }

    public SafetyEvaluationResult evaluateWindow(CategorySafetyRule rule,
                                                  Double waveHeight,
                                                  Double windSpeed,
                                                  Double windGust,
                                                  Double oceanCurrent,
                                                  Double visibility,
                                                  Set<Integer> weatherCodes) {
        if (rule == null) {
            rule = CategorySafetyRule.getBySlug("default");
        }

        List<String> redViolations = new ArrayList<>();
        List<String> yellowWarnings = new ArrayList<>();
        List<SafetyFinding> redFindings = new ArrayList<>();
        List<SafetyFinding> yellowFindings = new ArrayList<>();

        // 1. Kiểm tra giông bão sấm sét: luôn giữ mức chặn toàn cục tối thiểu và bổ sung mã theo danh mục
        if (!weatherCodes.isEmpty()) {
            Set<Integer> fatalCodes = resolveEffectiveFatalCodes(rule);
            for (int weatherCode : weatherCodes.stream().filter(fatalCodes::contains).sorted().toList()) {
                redViolations.add("Dangerous thunderstorm activity detected (WMO code: " + weatherCode + ")");
                redFindings.add(new SafetyFinding("thunderstorm", new Object[]{weatherCode}));
            }
        }

        // 2. Kiểm tra chiều cao sóng biển (Wave Height)
        if (waveHeight != null) {
            if (rule.getMaxWaveHeightM() != null && waveHeight > rule.getMaxWaveHeightM()) {
                redViolations.add(String.format("Wave height %.1fm exceeds the maximum safe threshold (%.1fm) for %s",
                        waveHeight, rule.getMaxWaveHeightM(), rule.getCategoryName()));
                redFindings.add(new SafetyFinding("wave.red", new Object[]{waveHeight, rule.getMaxWaveHeightM()}));
            } else if (rule.getCautionWaveHeightM() != null && waveHeight > rule.getCautionWaveHeightM()) {
                yellowWarnings.add(String.format("Wave height %.1fm exceeds the caution threshold (%.1fm)",
                        waveHeight, rule.getCautionWaveHeightM()));
                yellowFindings.add(new SafetyFinding("wave.yellow", new Object[]{waveHeight, rule.getCautionWaveHeightM()}));
            }
        }

        // 3. Kiểm tra gió duy trì (Wind Speed)
        if (windSpeed != null) {
            if (rule.getMaxWindSpeedKmh() != null && windSpeed > rule.getMaxWindSpeedKmh()) {
                redViolations.add(String.format("Sustained wind speed %.1f km/h exceeds the safe limit (%.1f km/h)",
                        windSpeed, rule.getMaxWindSpeedKmh()));
                redFindings.add(new SafetyFinding("wind.red", new Object[]{windSpeed, rule.getMaxWindSpeedKmh()}));
            } else if (rule.getCautionWindSpeedKmh() != null && windSpeed > rule.getCautionWindSpeedKmh()) {
                yellowWarnings.add(String.format("Sustained wind speed %.1f km/h exceeds the caution threshold (%.1f km/h)",
                        windSpeed, rule.getCautionWindSpeedKmh()));
                yellowFindings.add(new SafetyFinding("wind.yellow", new Object[]{windSpeed, rule.getCautionWindSpeedKmh()}));
            }
        }

        // 4. Kiểm tra gió giật (Wind Gusts) - Cực kỳ quan trọng cho dù lượn và tàu cano
        if (windGust != null && rule.getMaxWindGustKmh() != null && windGust > rule.getMaxWindGustKmh()) {
            redViolations.add(String.format("Peak wind gust %.1f km/h exceeds the aerodynamic safety limit (%.1f km/h)",
                    windGust, rule.getMaxWindGustKmh()));
            redFindings.add(new SafetyFinding("gust.red", new Object[]{windGust, rule.getMaxWindGustKmh()}));
        }

        // 5. Kiểm tra dòng chảy hải lưu (Ocean Current)
        if (oceanCurrent != null && rule.getMaxOceanCurrentMs() != null && oceanCurrent > rule.getMaxOceanCurrentMs()) {
            redViolations.add(String.format("Ocean-current speed %.2f m/s exceeds the safe threshold (%.2f m/s), creating drift risk",
                    oceanCurrent, rule.getMaxOceanCurrentMs()));
            redFindings.add(new SafetyFinding("current.red", new Object[]{oceanCurrent, rule.getMaxOceanCurrentMs()}));
        }

        // 6. Kiểm tra tầm nhìn (Visibility)
        if (visibility != null && rule.getMinVisibilityM() != null && visibility < rule.getMinVisibilityM()) {
            redViolations.add(String.format("Marine visibility of %.0fm is below the minimum safe threshold (%.0fm)",
                    visibility, rule.getMinVisibilityM()));
            redFindings.add(new SafetyFinding("visibility.red", new Object[]{visibility, rule.getMinVisibilityM()}));
        }

        // Tổng hợp kết luận
        if (!redViolations.isEmpty()) {
            return SafetyEvaluationResult.builder()
                    .isSafe(false)
                    .alertLevel(ALERT_RED)
                    .warningMessage("DANGER ALERT: " + String.join("; ", redViolations))
                    .details(redViolations)
                    .findings(redFindings)
                    .build();
        }

        if (!yellowWarnings.isEmpty()) {
            return SafetyEvaluationResult.builder()
                    .isSafe(true)
                    .alertLevel(ALERT_YELLOW)
                    .warningMessage("CAUTION ALERT: " + String.join("; ", yellowWarnings) + ". Use all required protective equipment.")
                    .details(yellowWarnings)
                    .findings(yellowFindings)
                    .build();
        }

        return SafetyEvaluationResult.builder()
                .isSafe(true)
                .alertLevel(ALERT_GREEN)
                .warningMessage(String.format("Marine and weather conditions are suitable for %s.", rule.getCategoryName()))
                .details(List.of("Conditions are suitable for departure."))
                .findings(List.of(new SafetyFinding("safe", new Object[0])))
                .build();
    }

    /**
     * Formats effective fatal WMO codes (mandatory global floor + category supplemental codes)
     * as a canonical sorted comma-separated string for evaluation audit tracing.
     */
    public String formatEffectiveFatalCodes(CategorySafetyRule rule) {
        return resolveEffectiveFatalCodes(rule).stream()
                .sorted()
                .map(String::valueOf)
                .collect(Collectors.joining(","));
    }

    /**
     * Resolves effective fatal WMO codes by combining the mandatory global minimum floor
     * ({@link CategorySafetyRule#FATAL_THUNDERSTORM_CODES}) with valid supplemental codes (0..99)
     * configured on the category rule. Malformed legacy entries are logged and ignored safely.
     */
    Set<Integer> resolveEffectiveFatalCodes(CategorySafetyRule rule) {
        Set<Integer> effective = new LinkedHashSet<>(CategorySafetyRule.FATAL_THUNDERSTORM_CODES);
        String configured = rule != null ? rule.getFatalThunderstormCodes() : null;
        if (configured == null || configured.isBlank()) {
            return effective;
        }
        String categorySlug = rule.getCategorySlug() != null ? rule.getCategorySlug() : "unknown";
        for (String rawToken : configured.split(",", -1)) {
            String token = rawToken.trim();
            if (token.isEmpty()) {
                log.warn("Blank WMO code token in category rule '{}'; ignoring and preserving global floor", categorySlug);
                continue;
            }
            if (!token.matches("\\d+")) {
                log.warn("Malformed WMO code token '{}' in category rule '{}'; ignoring and preserving global floor", token, categorySlug);
                continue;
            }
            try {
                int code = Integer.parseInt(token);
                if (code < 0 || code > 99) {
                    log.warn("Out-of-range WMO code '{}' in category rule '{}'; ignoring and preserving global floor", token, categorySlug);
                    continue;
                }
                effective.add(code);
            } catch (NumberFormatException ex) {
                log.warn("Malformed WMO code token '{}' in category rule '{}'; ignoring and preserving global floor", token, categorySlug);
            }
        }
        return effective;
    }
}
