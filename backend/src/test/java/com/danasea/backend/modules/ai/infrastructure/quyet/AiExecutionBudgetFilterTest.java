package com.danasea.backend.modules.ai.infrastructure.quyet;

import com.danasea.backend.shared.i18n.LocalizedMessageService;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import tools.jackson.databind.ObjectMapper;

import java.time.Duration;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

class AiExecutionBudgetFilterTest {

    @SuppressWarnings("unchecked")
    private AiExecutionBudgetFilter createFilter(int maxConcurrent) {
        AiExecutionBudgetProperties props = new AiExecutionBudgetProperties(
                Duration.ofSeconds(10), Duration.ofSeconds(20), Duration.ofSeconds(30), maxConcurrent, 6);
        return new AiExecutionBudgetFilter(
                (ObjectProvider<MeterRegistry>) mock(ObjectProvider.class),
                (ObjectProvider<ObjectMapper>) mock(ObjectProvider.class),
                (ObjectProvider<LocalizedMessageService>) mock(ObjectProvider.class),
                props);
    }

    @Test
    void exemptsLightweightGetsAndMonitorEndpointsWhileGuardingComputeEndpoints() throws Exception {
        AiExecutionBudgetFilter filter = createFilter(4);
        assertThat(filter.maxConcurrentRequests()).isEqualTo(4);
        assertThat(filter.activeConcurrentRequests()).isZero();

        String[] exempted = {
                "GET|/api/assistant/conversations",
                "GET|/api/assistant/conversations/123/history",
                "GET|/api/vendor/ai/copilot/conversations",
                "GET|/api/vendor/ai/copilot/conversations/123/history",
                "GET|/api/admin/ai/copilot/conversations",
                "GET|/api/admin/ai/monitor",
                "GET|/api/admin/ai/monitor/events",
                "GET|/api/ai/itineraries",
                "GET|/api/ai/preferences",
                "GET|/api/ai/preferences/topics",
                "GET|/api/admin/ai/assessment-cases",
                "GET|/api/vendor/ai/review-coaching/history",
                "GET|/api/vendor/ai/copilot/refunds",
                "GET|/api/admin/ai/disputes/123/summary",
                "GET|/api/orders"
        };
        for (String entry : exempted) {
            String[] parts = entry.split("\\|");
            MockHttpServletRequest req = new MockHttpServletRequest(parts[0], parts[1]);
            assertThat(filter.shouldNotFilter(req)).as(entry).isTrue();
        }

        String[] guarded = {
                "POST|/api/assistant/chat",
                "POST|/api/vendor/ai/copilot/chat",
                "POST|/api/admin/ai/copilot/chat",
                "POST|/api/ai/search",
                "GET|/api/ai/review-summaries/123",
                "GET|/api/ai/orders/123/marine-briefing",
                "GET|/api/admin/ai/executive-digest"
        };
        for (String entry : guarded) {
            String[] parts = entry.split("\\|");
            MockHttpServletRequest req = new MockHttpServletRequest(parts[0], parts[1]);
            assertThat(filter.shouldNotFilter(req)).as(entry).isFalse();
        }

        AtomicInteger observedActive = new AtomicInteger(-1);
        FilterChain chain = (req, res) -> observedActive.set(filter.activeConcurrentRequests());
        filter.doFilter(new MockHttpServletRequest("POST", "/api/ai/search"), new MockHttpServletResponse(), chain);

        assertThat(observedActive.get()).isEqualTo(1);
        assertThat(filter.activeConcurrentRequests()).isZero();
    }
}
