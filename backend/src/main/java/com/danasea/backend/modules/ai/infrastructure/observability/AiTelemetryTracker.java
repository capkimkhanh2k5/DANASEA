package com.danasea.backend.modules.ai.infrastructure.observability;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedDeque;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.ToIntFunction;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;

/**
 * Lightweight, PII-free in-memory telemetry tracker for AI engines (bounded to 200 recent events).
 */
@Component
public class AiTelemetryTracker {

    public static final int MAX_RECENT_EVENTS = 200;
    public static final int MAX_METRIC_POINTS = 1000;
    private static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    public record AiEvent(
            Instant timestamp,
            String route,
            String engine,
            String model,
            String status,
            long latencyMs,
            int promptTokens,
            int completionTokens,
            int totalTokens,
            String errorCode
    ) {}

    public record TimeBucket(
            Instant bucketStart,
            String label,
            long requests,
            long errors,
            long fallbacks,
            long blockedOrBusy,
            long tokens,
            long avgLatencyMs,
            long p50LatencyMs,
            long p95LatencyMs,
            double successRate
    ) {}

    public record WindowStats(
            long totalRequests,
            long successCount,
            long errorCount,
            long fallbackCount,
            long moderationBlockedCount,
            long quyetBusyCount,
            double successRate,
            long p50LatencyMs,
            long p95LatencyMs,
            long avgLatencyMs,
            long promptTokens,
            long completionTokens,
            long totalTokens,
            Map<String, Long> byRoute,
            Map<String, Long> byEngine,
            List<TimeBucket> timeseries
    ) {}

    private record MetricPoint(
            Instant timestamp,
            String route,
            String engine,
            String status,
            long latencyMs,
            int promptTokens,
            int completionTokens,
            int totalTokens
    ) {}

    public record Snapshot(
            long totalRequests,
            long totalErrors,
            long totalFallbacks,
            long totalModerationBlocked,
            long totalQuyetBusy,
            long totalPromptTokens,
            long totalCompletionTokens,
            long totalTokens,
            Map<String, Long> requestsByRoute,
            Map<String, Long> requestsByEngine,
            List<AiEvent> recentEvents
    ) {}

    private final ObjectProvider<MeterRegistry> meterRegistryProvider;
    private final ConcurrentLinkedDeque<AiEvent> recentEvents = new ConcurrentLinkedDeque<>();
    private final AtomicInteger recentCount = new AtomicInteger();
    private final ConcurrentLinkedDeque<MetricPoint> metricPoints = new ConcurrentLinkedDeque<>();
    private final AtomicInteger metricPointCount = new AtomicInteger();

    private final AtomicLong totalRequests = new AtomicLong();
    private final AtomicLong totalErrors = new AtomicLong();
    private final AtomicLong totalFallbacks = new AtomicLong();
    private final AtomicLong totalModerationBlocked = new AtomicLong();
    private final AtomicLong totalQuyetBusy = new AtomicLong();
    private final AtomicLong totalPromptTokens = new AtomicLong();
    private final AtomicLong totalCompletionTokens = new AtomicLong();
    private final AtomicLong totalTokens = new AtomicLong();

    private final ConcurrentHashMap<String, AtomicLong> routeCounts = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, AtomicLong> engineCounts = new ConcurrentHashMap<>();

    @Autowired
    public AiTelemetryTracker(ObjectProvider<MeterRegistry> meterRegistryProvider) {
        this.meterRegistryProvider = meterRegistryProvider;
    }

    public AiTelemetryTracker() {
        this(null);
    }

    public void record(
            String route,
            String engine,
            String model,
            String status,
            long latencyMs,
            Integer promptTokens,
            Integer completionTokens,
            Integer totalTokensCount,
            String errorCode
    ) {
        String safeRoute = safeValue(route, "unknown");
        String safeEngine = safeValue(engine, "unknown");
        String safeModel = safeValue(model, "unknown");
        String safeStatus = safeValue(status, "UNKNOWN");
        String safeError = (errorCode == null || errorCode.isBlank()) ? null : sanitizeCode(errorCode);
        long safeLatency = Math.max(0L, latencyMs);

        int pTokens = promptTokens != null && promptTokens > 0 ? promptTokens : 0;
        int cTokens = completionTokens != null && completionTokens > 0 ? completionTokens : 0;
        int tTokens = totalTokensCount != null && totalTokensCount > 0 ? totalTokensCount : (pTokens + cTokens);

        Instant now = Instant.now();
        AiEvent event = new AiEvent(
                now,
                safeRoute,
                safeEngine,
                safeModel,
                safeStatus,
                safeLatency,
                pTokens,
                cTokens,
                tTokens,
                safeError
        );

        recentEvents.addFirst(event);
        if (recentCount.incrementAndGet() > MAX_RECENT_EVENTS) {
            if (recentEvents.pollLast() != null) {
                recentCount.decrementAndGet();
            } else {
                recentCount.set(recentEvents.size());
            }
        }

        metricPoints.addFirst(new MetricPoint(
                now, safeRoute, safeEngine, safeStatus, safeLatency, pTokens, cTokens, tTokens));
        if (metricPointCount.incrementAndGet() > MAX_METRIC_POINTS) {
            if (metricPoints.pollLast() != null) {
                metricPointCount.decrementAndGet();
            } else {
                metricPointCount.set(metricPoints.size());
            }
        }

        totalRequests.incrementAndGet();
        if ("ERROR".equals(safeStatus)) {
            totalErrors.incrementAndGet();
        } else if ("FALLBACK".equals(safeStatus)) {
            totalFallbacks.incrementAndGet();
        } else if ("MODERATION_BLOCKED".equals(safeStatus)) {
            totalModerationBlocked.incrementAndGet();
        } else if ("QUYET_BUSY".equals(safeStatus) || "QUYET_COOLDOWN".equals(safeStatus)) {
            totalQuyetBusy.incrementAndGet();
        }

        if (pTokens > 0) totalPromptTokens.addAndGet(pTokens);
        if (cTokens > 0) totalCompletionTokens.addAndGet(cTokens);
        if (tTokens > 0) totalTokens.addAndGet(tTokens);

        routeCounts.computeIfAbsent(safeRoute, k -> new AtomicLong()).incrementAndGet();
        engineCounts.computeIfAbsent(safeEngine, k -> new AtomicLong()).incrementAndGet();

        recordMicrometer(safeRoute, safeEngine, safeModel, safeStatus, safeLatency, pTokens, cTokens);
    }

    public Snapshot snapshot(int maxEvents) {
        int limit = Math.max(0, Math.min(maxEvents, MAX_RECENT_EVENTS));
        List<AiEvent> events = new ArrayList<>(limit);
        for (AiEvent event : recentEvents) {
            if (events.size() >= limit) break;
            events.add(event);
        }
        Map<String, Long> routes = new LinkedHashMap<>();
        routeCounts.forEach((k, v) -> routes.put(k, v.get()));
        Map<String, Long> engines = new LinkedHashMap<>();
        engineCounts.forEach((k, v) -> engines.put(k, v.get()));

        return new Snapshot(
                totalRequests.get(),
                totalErrors.get(),
                totalFallbacks.get(),
                totalModerationBlocked.get(),
                totalQuyetBusy.get(),
                totalPromptTokens.get(),
                totalCompletionTokens.get(),
                totalTokens.get(),
                Collections.unmodifiableMap(routes),
                Collections.unmodifiableMap(engines),
                Collections.unmodifiableList(events)
        );
    }

    /**
     * Computes window KPIs, latency percentiles, distributions, and time buckets without exposing PII.
     * Supports preset keys: {@code 7d}, {@code 30d}, {@code 12m}, {@code 1h}, {@code 24h}.
     */
    public WindowStats computeWindowStats(String windowKey) {
        String normalized = windowKey == null ? "7d" : windowKey.trim().toLowerCase(Locale.ROOT);
        Instant now = Instant.now();
        return switch (normalized) {
            case "1h" -> computeWindowStats(Duration.ofHours(1));
            case "24h" -> computeWindowStats(Duration.ofHours(24));
            case "30d" -> computeDailyStats(now, 30);
            case "12m" -> computeMonthlyStats(now, 12);
            default -> computeDailyStats(now, 7);
        };
    }

    /**
     * Computes window KPIs, latency percentiles, distributions, and time buckets without exposing PII.
     * {@code successRate} is the non-error percentage over requests in the window (100.0 when empty).
     */
    public WindowStats computeWindowStats(Duration window) {
        Duration effectiveWindow = (window == null || window.isNegative() || window.isZero())
                ? Duration.ofHours(24)
                : window;
        Instant now = Instant.now();
        Instant cutoff = now.minus(effectiveWindow);

        if (effectiveWindow.toHours() > 24) {
            int bucketCount = (int) Math.max(2, Math.min(30, effectiveWindow.toDays()));
            return buildDailyWindowStats(now, cutoff, bucketCount);
        }

        int bucketCount = effectiveWindow.toMinutes() <= 60 ? 12 : 24;
        long bucketSeconds = effectiveWindow.toMinutes() <= 60 ? 300 : 3600;
        DateTimeFormatter labelFormatter = DateTimeFormatter
                .ofPattern(effectiveWindow.toMinutes() <= 60 ? "HH:mm" : "HH:00")
                .withZone(VN_ZONE);
        long alignedEnd = (now.getEpochSecond() / bucketSeconds) * bucketSeconds;
        Instant firstBucketStart = Instant.ofEpochSecond(alignedEnd - (long) (bucketCount - 1) * bucketSeconds);

        Instant[] bucketStarts = new Instant[bucketCount];
        String[] bucketLabels = new String[bucketCount];
        for (int i = 0; i < bucketCount; i++) {
            bucketStarts[i] = firstBucketStart.plusSeconds((long) i * bucketSeconds);
            bucketLabels[i] = labelFormatter.format(bucketStarts[i]);
        }

        return aggregateStats(cutoff, bucketStarts, bucketLabels, ts -> {
            long offset = ts.getEpochSecond() - firstBucketStart.getEpochSecond();
            return (int) Math.max(0, Math.min(bucketCount - 1, Math.floorDiv(offset, bucketSeconds)));
        });
    }

    private WindowStats computeDailyStats(Instant now, int days) {
        Instant firstBucketStart = now.atZone(VN_ZONE).toLocalDate()
                .minusDays(days - 1L)
                .atStartOfDay(VN_ZONE)
                .toInstant();
        return buildDailyWindowStats(now, firstBucketStart, days);
    }

    private WindowStats buildDailyWindowStats(Instant now, Instant cutoff, int bucketCount) {
        DateTimeFormatter labelFormatter = DateTimeFormatter.ofPattern("dd/MM").withZone(VN_ZONE);
        LocalDate firstDate = now.atZone(VN_ZONE).toLocalDate().minusDays(bucketCount - 1L);
        Instant[] bucketStarts = new Instant[bucketCount];
        String[] bucketLabels = new String[bucketCount];
        for (int i = 0; i < bucketCount; i++) {
            bucketStarts[i] = firstDate.plusDays(i).atStartOfDay(VN_ZONE).toInstant();
            bucketLabels[i] = labelFormatter.format(bucketStarts[i]);
        }
        return aggregateStats(cutoff, bucketStarts, bucketLabels, ts -> {
            long daysBetween = ChronoUnit.DAYS.between(firstDate, ts.atZone(VN_ZONE).toLocalDate());
            return (int) Math.max(0, Math.min(bucketCount - 1, daysBetween));
        });
    }

    private WindowStats computeMonthlyStats(Instant now, int months) {
        YearMonth currentMonth = YearMonth.now(VN_ZONE);
        YearMonth firstMonth = currentMonth.minusMonths(months - 1L);
        DateTimeFormatter labelFormatter = DateTimeFormatter.ofPattern("MM/yyyy");
        Instant[] bucketStarts = new Instant[months];
        String[] bucketLabels = new String[months];
        for (int i = 0; i < months; i++) {
            YearMonth ym = firstMonth.plusMonths(i);
            bucketStarts[i] = ym.atDay(1).atStartOfDay(VN_ZONE).toInstant();
            bucketLabels[i] = labelFormatter.format(ym);
        }
        Instant cutoff = bucketStarts[0];
        return aggregateStats(cutoff, bucketStarts, bucketLabels, ts -> {
            long monthsBetween = ChronoUnit.MONTHS.between(firstMonth, YearMonth.from(ts.atZone(VN_ZONE)));
            return (int) Math.max(0, Math.min(months - 1, monthsBetween));
        });
    }

    private WindowStats aggregateStats(
            Instant cutoff,
            Instant[] bucketStarts,
            String[] bucketLabels,
            ToIntFunction<Instant> bucketLocator
    ) {
        int bucketCount = bucketStarts.length;
        long[] bucketRequests = new long[bucketCount];
        long[] bucketErrors = new long[bucketCount];
        long[] bucketFallbacks = new long[bucketCount];
        long[] bucketBlockedOrBusy = new long[bucketCount];
        long[] bucketTokens = new long[bucketCount];
        long[] bucketLatencySums = new long[bucketCount];
        List<List<Long>> bucketLatencies = new ArrayList<>(bucketCount);
        for (int i = 0; i < bucketCount; i++) {
            bucketLatencies.add(new ArrayList<>());
        }

        long windowRequests = 0;
        long successCount = 0;
        long errorCount = 0;
        long fallbackCount = 0;
        long moderationBlockedCount = 0;
        long quyetBusyCount = 0;
        long latencySum = 0;
        long promptTokenSum = 0;
        long completionTokenSum = 0;
        long totalTokenSum = 0;
        List<Long> latencies = new ArrayList<>();
        Map<String, Long> byRoute = new LinkedHashMap<>();
        Map<String, Long> byEngine = new LinkedHashMap<>();

        for (MetricPoint point : metricPoints) {
            if (point.timestamp().isBefore(cutoff)) {
                break;
            }
            windowRequests++;
            switch (point.status()) {
                case "SUCCESS" -> successCount++;
                case "ERROR" -> errorCount++;
                case "FALLBACK" -> fallbackCount++;
                case "MODERATION_BLOCKED" -> moderationBlockedCount++;
                case "QUYET_BUSY", "QUYET_COOLDOWN" -> quyetBusyCount++;
                default -> { }
            }
            latencies.add(point.latencyMs());
            latencySum += point.latencyMs();
            promptTokenSum += point.promptTokens();
            completionTokenSum += point.completionTokens();
            totalTokenSum += point.totalTokens();
            byRoute.merge(point.route(), 1L, Long::sum);
            byEngine.merge(point.engine(), 1L, Long::sum);

            int idx = bucketLocator.applyAsInt(point.timestamp());
            bucketRequests[idx]++;
            if ("ERROR".equals(point.status())) {
                bucketErrors[idx]++;
            } else if ("FALLBACK".equals(point.status())) {
                bucketFallbacks[idx]++;
            } else if ("MODERATION_BLOCKED".equals(point.status())
                    || "QUYET_BUSY".equals(point.status())
                    || "QUYET_COOLDOWN".equals(point.status())) {
                bucketBlockedOrBusy[idx]++;
            }
            bucketTokens[idx] += point.totalTokens();
            bucketLatencySums[idx] += point.latencyMs();
            bucketLatencies.get(idx).add(point.latencyMs());
        }

        Collections.sort(latencies);
        long p50 = percentile(latencies, 50);
        long p95 = percentile(latencies, 95);
        long avgLatency = windowRequests == 0 ? 0L : Math.round((double) latencySum / windowRequests);
        double successRate = computeSuccessRate(windowRequests, errorCount);

        List<TimeBucket> series = new ArrayList<>(bucketCount);
        for (int i = 0; i < bucketCount; i++) {
            long bReq = bucketRequests[i];
            long bErr = bucketErrors[i];
            List<Long> bLat = bucketLatencies.get(i);
            Collections.sort(bLat);
            long bAvg = bReq == 0 ? 0L : Math.round((double) bucketLatencySums[i] / bReq);
            series.add(new TimeBucket(
                    bucketStarts[i],
                    bucketLabels[i],
                    bReq,
                    bErr,
                    bucketFallbacks[i],
                    bucketBlockedOrBusy[i],
                    bucketTokens[i],
                    bAvg,
                    percentile(bLat, 50),
                    percentile(bLat, 95),
                    computeSuccessRate(bReq, bErr)
            ));
        }

        return new WindowStats(
                windowRequests,
                successCount,
                errorCount,
                fallbackCount,
                moderationBlockedCount,
                quyetBusyCount,
                successRate,
                p50,
                p95,
                avgLatency,
                promptTokenSum,
                completionTokenSum,
                totalTokenSum,
                Collections.unmodifiableMap(byRoute),
                Collections.unmodifiableMap(byEngine),
                Collections.unmodifiableList(series)
        );
    }

    private static double computeSuccessRate(long requests, long errors) {
        return requests == 0
                ? 100.0
                : Math.round(((requests - errors) * 1000.0) / requests) / 10.0;
    }

    public List<AiEvent> filterRecentEvents(int limit, String status, String route) {
        int boundedLimit = Math.max(1, Math.min(limit, MAX_RECENT_EVENTS));
        String statusFilter = status == null || status.isBlank() ? null : status.trim().toUpperCase(Locale.ROOT);
        String routeFilter = route == null || route.isBlank() ? null : route.trim().toLowerCase(Locale.ROOT);

        List<AiEvent> filtered = new ArrayList<>(boundedLimit);
        for (AiEvent event : recentEvents) {
            if (statusFilter != null && !statusFilter.equalsIgnoreCase(event.status())) {
                continue;
            }
            if (routeFilter != null && !event.route().toLowerCase(Locale.ROOT).contains(routeFilter)) {
                continue;
            }
            filtered.add(event);
            if (filtered.size() >= boundedLimit) {
                break;
            }
        }
        return Collections.unmodifiableList(filtered);
    }

    private static long percentile(List<Long> sortedValues, double pct) {
        int size = sortedValues.size();
        if (size == 0) {
            return 0L;
        }
        int index = (int) Math.ceil((pct / 100.0) * size) - 1;
        return sortedValues.get(Math.max(0, Math.min(size - 1, index)));
    }

    private void recordMicrometer(
            String route, String engine, String model, String status,
            long latencyMs, int promptTokens, int completionTokens
    ) {
        MeterRegistry registry = meterRegistryProvider != null ? meterRegistryProvider.getIfAvailable() : null;
        if (registry == null) return;

        if ("quyet".equals(engine)) {
            Counter.builder("danasea.ai.quyet.decisions")
                    .tag("task", route)
                    .tag("status", status)
                    .register(registry)
                    .increment();
            Timer.builder("danasea.ai.quyet.latency")
                    .tag("task", route)
                    .tag("status", status)
                    .register(registry)
                    .record(latencyMs, TimeUnit.MILLISECONDS);
            return;
        }

        if ("llm".equals(engine) || "moderation".equals(engine)) {
            Counter.builder("danasea.ai.llm.requests")
                    .tag("engine", engine)
                    .tag("model", model)
                    .tag("status", status)
                    .register(registry)
                    .increment();
            if (promptTokens > 0) {
                Counter.builder("danasea.ai.llm.tokens")
                        .tag("type", "input")
                        .tag("model", model)
                        .register(registry)
                        .increment(promptTokens);
            }
            if (completionTokens > 0) {
                Counter.builder("danasea.ai.llm.tokens")
                        .tag("type", "output")
                        .tag("model", model)
                        .register(registry)
                        .increment(completionTokens);
            }
        }
    }

    private static String safeValue(String value, String fallback) {
        if (value == null || value.isBlank()) return fallback;
        String trimmed = value.trim();
        return trimmed.length() > 64 ? trimmed.substring(0, 64) : trimmed;
    }

    private static String sanitizeCode(String value) {
        String clean = value.replaceAll("[^A-Za-z0-9_.:-]", "_");
        return clean.length() > 48 ? clean.substring(0, 48) : clean;
    }
}
