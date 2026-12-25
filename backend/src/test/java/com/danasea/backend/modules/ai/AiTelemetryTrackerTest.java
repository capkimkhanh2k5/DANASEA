package com.danasea.backend.modules.ai;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.StaticListableBeanFactory;

import com.danasea.backend.modules.ai.infrastructure.observability.AiTelemetryTracker;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;

class AiTelemetryTrackerTest {

    @Test
    void boundsRecentEventsToConfiguredMaximumAndAggregatesTokensWithoutPii() {
        var registry = new SimpleMeterRegistry();
        var beans = new StaticListableBeanFactory();
        beans.addBean("meterRegistry", registry);
        var tracker = new AiTelemetryTracker(beans.getBeanProvider(MeterRegistry.class));

        for (int i = 0; i < 250; i++) {
            tracker.record("llm_text", "llm", "gemini-3.5-flash-lite", "SUCCESS", 40L, 10, 5, 15, null);
        }
        tracker.record("risk", "quyet", "chinhnc/Quyet-1.0-Small", "QUYET_BUSY", 62L, 0, 0, 0, "QUYET_BUSY");
        tracker.record("moderation", "moderation", "gemini-3.5-flash-lite", "MODERATION_BLOCKED", 20L, 8, 2, 10, "MALICIOUS");

        var snapshot = tracker.snapshot(250);
        assertThat(snapshot.totalRequests()).isEqualTo(252);
        assertThat(snapshot.totalQuyetBusy()).isEqualTo(1);
        assertThat(snapshot.totalModerationBlocked()).isEqualTo(1);
        assertThat(snapshot.totalPromptTokens()).isEqualTo(250 * 10 + 8);
        assertThat(snapshot.totalCompletionTokens()).isEqualTo(250 * 5 + 2);
        assertThat(snapshot.totalTokens()).isEqualTo(250 * 15 + 10);
        assertThat(snapshot.recentEvents()).hasSize(AiTelemetryTracker.MAX_RECENT_EVENTS);
        assertThat(snapshot.recentEvents().getFirst().route()).isEqualTo("moderation");

        assertThat(registry.get("danasea.ai.llm.tokens").tag("type", "input").counter().count()).isEqualTo(2508.0);
        assertThat(registry.get("danasea.ai.quyet.decisions").tag("task", "risk").tag("status", "QUYET_BUSY").counter().count())
                .isEqualTo(1.0);
    }

    @Test
    void supportsConcurrentRecordingSafely() throws Exception {
        var tracker = new AiTelemetryTracker();
        int threads = 8;
        int perThread = 40;
        var latch = new CountDownLatch(threads);
        try (var pool = Executors.newFixedThreadPool(threads)) {
            for (int t = 0; t < threads; t++) {
                pool.submit(() -> {
                    try {
                        for (int i = 0; i < perThread; i++) {
                            tracker.record("copilot:" + UUID.randomUUID().toString().substring(0, 4),
                                    "llm", "gemini-3.5-flash-lite", "SUCCESS", 12L, 3, 2, 5, null);
                        }
                    } finally {
                        latch.countDown();
                    }
                });
            }
            assertThat(latch.await(10, TimeUnit.SECONDS)).isTrue();
        }
        var snapshot = tracker.snapshot(200);
        assertThat(snapshot.totalRequests()).isEqualTo((long) threads * perThread);
        assertThat(snapshot.recentEvents()).hasSize(AiTelemetryTracker.MAX_RECENT_EVENTS);
    }

    @Test
    void computesWindowStatsBucketsPercentilesAndFiltersRecentEventsWithoutPii() {
        var tracker = new AiTelemetryTracker();
        tracker.record("assistant_chat", "llm", "gemini-3.5-flash-lite", "SUCCESS", 100L, 120, 80, 200, null);
        tracker.record("assistant_chat", "llm", "gemini-4-hydrogen-medium", "FALLBACK", 300L, 100, 60, 160, null);
        tracker.record("vendor_copilot", "llm", "gemini-3.5-flash-lite", "ERROR", 500L, 40, 0, 40, "TIMEOUT");
        tracker.record("intent", "quyet", "chinhnc/Quyet-1.0-Small", "QUYET_BUSY", 50L, 0, 0, 0, "QUYET_BUSY");

        var stats1h = tracker.computeWindowStats(Duration.ofHours(1));
        assertThat(stats1h.totalRequests()).isEqualTo(4L);
        assertThat(stats1h.successCount()).isEqualTo(1L);
        assertThat(stats1h.fallbackCount()).isEqualTo(1L);
        assertThat(stats1h.errorCount()).isEqualTo(1L);
        assertThat(stats1h.quyetBusyCount()).isEqualTo(1L);
        assertThat(stats1h.successRate()).isEqualTo(75.0);
        assertThat(stats1h.p50LatencyMs()).isEqualTo(100L);
        assertThat(stats1h.p95LatencyMs()).isEqualTo(500L);
        assertThat(stats1h.promptTokens()).isEqualTo(260L);
        assertThat(stats1h.completionTokens()).isEqualTo(140L);
        assertThat(stats1h.totalTokens()).isEqualTo(400L);
        assertThat(stats1h.byRoute()).containsEntry("assistant_chat", 2L).containsEntry("vendor_copilot", 1L);
        assertThat(stats1h.timeseries()).hasSize(12);
        assertThat(stats1h.timeseries().stream().mapToLong(AiTelemetryTracker.TimeBucket::requests).sum()).isEqualTo(4L);

        var stats24h = tracker.computeWindowStats(Duration.ofHours(24));
        assertThat(stats24h.timeseries()).hasSize(24);
        assertThat(stats24h.timeseries().stream().mapToLong(AiTelemetryTracker.TimeBucket::requests).sum()).isEqualTo(4L);

        var stats7dDuration = tracker.computeWindowStats(Duration.ofDays(7));
        assertThat(stats7dDuration.timeseries()).hasSize(7);
        assertThat(stats7dDuration.timeseries().stream().mapToLong(AiTelemetryTracker.TimeBucket::requests).sum()).isEqualTo(4L);

        var stats7dKey = tracker.computeWindowStats("7d");
        assertThat(stats7dKey.timeseries()).hasSize(7);
        var todayBucket7d = stats7dKey.timeseries().getLast();
        assertThat(todayBucket7d.requests()).isEqualTo(4L);
        assertThat(todayBucket7d.errors()).isEqualTo(1L);
        assertThat(todayBucket7d.fallbacks()).isEqualTo(1L);
        assertThat(todayBucket7d.blockedOrBusy()).isEqualTo(1L);
        assertThat(todayBucket7d.avgLatencyMs()).isEqualTo(238L);
        assertThat(todayBucket7d.p50LatencyMs()).isEqualTo(100L);
        assertThat(todayBucket7d.p95LatencyMs()).isEqualTo(500L);
        assertThat(todayBucket7d.successRate()).isEqualTo(75.0);
        assertThat(stats7dKey.timeseries().getFirst().successRate()).isEqualTo(100.0);

        var stats30d = tracker.computeWindowStats("30d");
        assertThat(stats30d.timeseries()).hasSize(30);
        assertThat(stats30d.timeseries().getLast().requests()).isEqualTo(4L);
        assertThat(stats30d.timeseries().getLast().p95LatencyMs()).isEqualTo(500L);

        var stats12m = tracker.computeWindowStats("12m");
        assertThat(stats12m.timeseries()).hasSize(12);
        assertThat(stats12m.timeseries().getLast().label()).matches("\\d{2}/\\d{4}");
        assertThat(stats12m.timeseries().getLast().requests()).isEqualTo(4L);
        assertThat(stats12m.timeseries().getLast().successRate()).isEqualTo(75.0);

        var filteredErrors = tracker.filterRecentEvents(10, "ERROR", "copilot");
        assertThat(filteredErrors).hasSize(1);
        assertThat(filteredErrors.getFirst().errorCode()).isEqualTo("TIMEOUT");
    }
}
