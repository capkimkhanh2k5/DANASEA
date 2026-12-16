package com.danasea.backend.modules.weather;

import com.danasea.backend.modules.weather.domain.models.CategorySafetyRule;
import com.danasea.backend.modules.weather.domain.services.WeatherRuleEngine;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

@DisplayName("WeatherRuleEngine Tests")
class WeatherRuleEngineTest {

    private WeatherRuleEngine ruleEngine;

    @BeforeEach
    void setUp() {
        ruleEngine = new WeatherRuleEngine();
    }

    @Test
    @DisplayName("✅ SUP & Kayak: Sóng 0.3m, gió 8 km/h -> GREEN")
    void evaluate_sup_idealConditions_returnsGreen() {
        CategorySafetyRule rule = CategorySafetyRule.getBySlug("cheo-sup-kayak");
        var result = ruleEngine.evaluate(rule, 0.3, 8.0, 10.0, 0.1, 5000.0, 0);

        assertTrue(result.isSafe());
        assertEquals(WeatherRuleEngine.ALERT_GREEN, result.getAlertLevel());
    }

    @Test
    @DisplayName("⚠️ SUP & Kayak: Sóng 0.6m -> YELLOW (Cảnh báo)")
    void evaluate_sup_moderateWave_returnsYellow() {
        CategorySafetyRule rule = CategorySafetyRule.getBySlug("cheo-sup-kayak");
        var result = ruleEngine.evaluate(rule, 0.6, 8.0, 10.0, 0.1, 5000.0, 0);

        assertTrue(result.isSafe());
        assertEquals(WeatherRuleEngine.ALERT_YELLOW, result.getAlertLevel());
        assertTrue(result.getWarningMessage().contains("CAUTION ALERT"));
    }

    @Test
    @DisplayName("❌ SUP & Kayak: Sóng 1.0m (vượt 0.8m) -> RED")
    void evaluate_sup_highWave_returnsRed() {
        CategorySafetyRule rule = CategorySafetyRule.getBySlug("cheo-sup-kayak");
        var result = ruleEngine.evaluate(rule, 1.0, 10.0, 15.0, 0.2, 5000.0, 0);

        assertFalse(result.isSafe());
        assertEquals(WeatherRuleEngine.ALERT_RED, result.getAlertLevel());
        assertTrue(result.getWarningMessage().contains("exceeds the maximum safe threshold"));
    }

    @Test
    @DisplayName("❌ Lặn ngắm san hô: Sóng 1.4m (vượt 1.2m) -> RED")
    void evaluate_diving_highWave_returnsRed() {
        CategorySafetyRule rule = CategorySafetyRule.getBySlug("lan-ngam-san-ho");
        var result = ruleEngine.evaluate(rule, 1.4, 10.0, 15.0, 0.2, 5000.0, 0);

        assertFalse(result.isSafe());
        assertEquals(WeatherRuleEngine.ALERT_RED, result.getAlertLevel());
    }

    @Test
    @DisplayName("❌ Lặn ngắm san hô: Dòng hải lưu mạnh 0.6 m/s (vượt 0.5 m/s) -> RED")
    void evaluate_diving_strongCurrent_returnsRed() {
        CategorySafetyRule rule = CategorySafetyRule.getBySlug("lan-ngam-san-ho");
        var result = ruleEngine.evaluate(rule, 0.5, 10.0, 15.0, 0.6, 5000.0, 0);

        assertFalse(result.isSafe());
        assertEquals(WeatherRuleEngine.ALERT_RED, result.getAlertLevel());
        assertTrue(result.getWarningMessage().contains("Ocean-current speed"));
    }

    @Test
    @DisplayName("✅ Dù bay biển (Parasailing): Sóng 0.5m, gió 18 km/h, giật 22 km/h -> GREEN")
    void evaluate_parasailing_goodConditions_returnsGreen() {
        CategorySafetyRule rule = CategorySafetyRule.getBySlug("cano-du-bay");
        var result = ruleEngine.evaluate(rule, 0.5, 18.0, 22.0, 0.2, 5000.0, 1);

        assertTrue(result.isSafe());
        assertEquals(WeatherRuleEngine.ALERT_GREEN, result.getAlertLevel());
    }

    @Test
    @DisplayName("❌ Dù bay biển (Parasailing): Gió giật 39 km/h (vượt chuẩn ASTM F3099 37 km/h) -> RED")
    void evaluate_parasailing_highGust_returnsRed() {
        CategorySafetyRule rule = CategorySafetyRule.getBySlug("cano-du-bay");
        var result = ruleEngine.evaluate(rule, 0.5, 20.0, 39.0, 0.2, 5000.0, 1);

        assertFalse(result.isSafe());
        assertEquals(WeatherRuleEngine.ALERT_RED, result.getAlertLevel());
        assertTrue(result.getWarningMessage().contains("Peak wind gust"));
    }

    @Test
    @DisplayName("❌ Sấm sét giông bão (WMO Code 95) -> RED tuyệt đối cho mọi trò chơi")
    void evaluate_thunderstorm_alwaysRed() {
        CategorySafetyRule supRule = CategorySafetyRule.getBySlug("cheo-sup-kayak");
        CategorySafetyRule diveRule = CategorySafetyRule.getBySlug("lan-ngam-san-ho");
        CategorySafetyRule yachtRule = CategorySafetyRule.getBySlug("du-thuyen-ngam-hoang-hon");

        // Ngay cả khi sóng biển rất phẳng lặng 0.2m và không có gió
        var res1 = ruleEngine.evaluate(supRule, 0.2, 5.0, 5.0, 0.1, 10000.0, 95);
        var res2 = ruleEngine.evaluate(diveRule, 0.2, 5.0, 5.0, 0.1, 10000.0, 95);
        var res3 = ruleEngine.evaluate(yachtRule, 0.2, 5.0, 5.0, 0.1, 10000.0, 99);

        assertFalse(res1.isSafe());
        assertEquals(WeatherRuleEngine.ALERT_RED, res1.getAlertLevel());

        assertFalse(res2.isSafe());
        assertEquals(WeatherRuleEngine.ALERT_RED, res2.getAlertLevel());

        assertFalse(res3.isSafe());
        assertEquals(WeatherRuleEngine.ALERT_RED, res3.getAlertLevel());
    }

    @Test
    @DisplayName("❌ Mã thời tiết bổ sung theo danh mục (WMO 82) chặn RED riêng danh mục đó")
    void evaluate_customCategoryFatalCode_blocksMatchingCategoryOnly() {
        CategorySafetyRule defaultDive = CategorySafetyRule.getBySlug("lan-ngam-san-ho");
        var defaultEval = ruleEngine.evaluate(defaultDive, 0.3, 8.0, 12.0, 0.1, 8000.0, 82);
        assertTrue(defaultEval.isSafe());
        assertEquals(WeatherRuleEngine.ALERT_GREEN, defaultEval.getAlertLevel());

        CategorySafetyRule customRule = CategorySafetyRule.builder()
                .categorySlug("cano-du-bay")
                .categoryName("Speedboat and Parasailing")
                .cautionWaveHeightM(0.7)
                .maxWaveHeightM(1.0)
                .cautionWindSpeedKmh(20.0)
                .maxWindSpeedKmh(28.0)
                .maxWindGustKmh(37.0)
                .maxOceanCurrentMs(0.8)
                .minVisibilityM(1800.0)
                .fatalThunderstormCodes("95,96,99,82")
                .build();

        var customEval = ruleEngine.evaluate(customRule, 0.3, 8.0, 12.0, 0.1, 8000.0, 82);
        assertFalse(customEval.isSafe());
        assertEquals(WeatherRuleEngine.ALERT_RED, customEval.getAlertLevel());
        assertTrue(customEval.getWarningMessage().contains("82"));
    }

    @Test
    @DisplayName("🛡️ Mức chặn toàn cục (95, 96, 99) luôn được giữ dù danh mục chỉ khai báo mã bổ sung hoặc thiếu mã gốc")
    void evaluate_globalMinimumFloor_alwaysBlocksCoreThunderstormCodes() {
        CategorySafetyRule partialRule = CategorySafetyRule.builder()
                .categorySlug("cheo-sup-kayak")
                .categoryName("SUP and Kayaking")
                .cautionWaveHeightM(0.5)
                .maxWaveHeightM(0.8)
                .cautionWindSpeedKmh(12.0)
                .maxWindSpeedKmh(20.0)
                .maxWindGustKmh(28.0)
                .maxOceanCurrentMs(0.3)
                .minVisibilityM(2000.0)
                .fatalThunderstormCodes("82")
                .build();

        for (int coreCode : new int[]{95, 96, 99, 82}) {
            var res = ruleEngine.evaluate(partialRule, 0.2, 5.0, 8.0, 0.1, 8000.0, coreCode);
            assertFalse(res.isSafe(), "Code " + coreCode + " must be blocked");
            assertEquals(WeatherRuleEngine.ALERT_RED, res.getAlertLevel());
        }
    }

    @Test
    @DisplayName("🛡️ Dữ liệu cũ sai định dạng không làm vỡ engine và vẫn giữ mức chặn toàn cục + mã hợp lệ")
    void evaluate_malformedLegacyFatalCodes_gracefullyFallsBackAndKeepsGlobalFloor() {
        for (String legacyCsv : new String[]{null, "", "   ", "abc,999,-5,,82"}) {
            CategorySafetyRule legacyRule = CategorySafetyRule.builder()
                    .categorySlug("cheo-sup-kayak")
                    .categoryName("SUP and Kayaking")
                    .cautionWaveHeightM(0.5)
                    .maxWaveHeightM(0.8)
                    .cautionWindSpeedKmh(12.0)
                    .maxWindSpeedKmh(20.0)
                    .maxWindGustKmh(28.0)
                    .maxOceanCurrentMs(0.3)
                    .minVisibilityM(2000.0)
                    .fatalThunderstormCodes(legacyCsv)
                    .build();

            var coreRes = ruleEngine.evaluate(legacyRule, 0.2, 5.0, 8.0, 0.1, 8000.0, 99);
            assertFalse(coreRes.isSafe());
            assertEquals(WeatherRuleEngine.ALERT_RED, coreRes.getAlertLevel());

            var safeRes = ruleEngine.evaluate(legacyRule, 0.2, 5.0, 8.0, 0.1, 8000.0, 1);
            assertTrue(safeRes.isSafe());
            assertEquals(WeatherRuleEngine.ALERT_GREEN, safeRes.getAlertLevel());
        }

        CategorySafetyRule mixedValidLegacy = CategorySafetyRule.builder()
                .categorySlug("cheo-sup-kayak")
                .categoryName("SUP and Kayaking")
                .maxWaveHeightM(0.8)
                .maxWindSpeedKmh(20.0)
                .fatalThunderstormCodes("abc,999,,82")
                .build();
        var validAddedRes = ruleEngine.evaluate(mixedValidLegacy, 0.2, 5.0, 8.0, 0.1, 8000.0, 82);
        assertFalse(validAddedRes.isSafe());
        assertEquals(WeatherRuleEngine.ALERT_RED, validAddedRes.getAlertLevel());
    }
}
