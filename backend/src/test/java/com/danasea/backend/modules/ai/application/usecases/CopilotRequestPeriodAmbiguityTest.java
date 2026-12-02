package com.danasea.backend.modules.ai.application.usecases;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class CopilotRequestPeriodAmbiguityTest {

    @ParameterizedTest
    @ValueSource(strings = {
            "Doanh thu tháng đó là bao nhiêu?",
            "So sánh doanh thu tháng đó với tháng trước.",
            "So sánh doanh thu tháng trước với tháng đó.",
            "Compare revenue of that month against last month.",
            "Doanh thu tuần đó so với tuần này thế nào?",
            "Doanh thu quý đó so với quý 3 năm 2026 thế nào?",
            "Doanh thu tháng đó và tháng 10.",
            "Doanh thu hôm đó so với hôm qua ra sao?"
    })
    void detectsAmbiguousDemonstrativePeriodEvenWhenPairedWithAnotherPeriod(String prompt) {
        String normalized = CopilotRequest.normalize(prompt);
        assertThat(CopilotRequest.hasAmbiguousPeriodReference(prompt, normalized))
                .as("Prompt should require period clarification: %s", prompt)
                .isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "So sánh doanh thu tháng này với tháng trước.",
            "Tháng 9 và tháng 10, so sánh doanh thu 2 tháng đó.",
            "Tháng 10/2026 bán được bao nhiêu, trong tháng đó có bao nhiêu đơn hủy?",
            "Từ 2026-10-01 đến 2026-10-31 doanh thu thế nào, trong giai đoạn đó có bao nhiêu lượt đặt?"
    })
    void allowsDemonstrativeWhenExplicitAntecedentAlreadyResolvesPeriod(String prompt) {
        String normalized = CopilotRequest.normalize(prompt);
        assertThat(CopilotRequest.hasAmbiguousPeriodReference(prompt, normalized))
                .as("Prompt already resolves period explicitly: %s", prompt)
                .isFalse();
    }

    @Test
    void avoidsDoubleCountingMonthAndYearAsTwoSeparatePeriods() {
        String prompt = "So sánh doanh thu tháng 10 năm 2026 với tháng đó.";
        String normalized = CopilotRequest.normalize(prompt);
        assertThat(CopilotRequest.hasAmbiguousPeriodReference(prompt, normalized)).isTrue();
    }
}
