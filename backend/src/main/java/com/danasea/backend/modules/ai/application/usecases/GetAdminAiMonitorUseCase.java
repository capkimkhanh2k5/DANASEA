package com.danasea.backend.modules.ai.application.usecases;

import java.net.URI;
import java.net.http.HttpClient;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;

import com.danasea.backend.modules.ai.domain.models.DecisionTask;
import com.danasea.backend.modules.ai.infrastructure.cliproxy.configs.CliProxyProperties;
import com.danasea.backend.modules.ai.infrastructure.knowledge.AiKnowledgeProperties;
import com.danasea.backend.modules.ai.infrastructure.observability.AiTelemetryTracker;
import com.danasea.backend.modules.ai.infrastructure.persistence.entities.AiKnowledgeCorpusSyncJpaEntity;
import com.danasea.backend.modules.ai.infrastructure.persistence.entities.AssistantAuditLogJpaEntity;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiAssessmentCaseRepository;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiKnowledgeCorpusSyncRepository;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiKnowledgeDocumentRepository;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiKnowledgeSectionRepository;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAssistantAuditLogRepository;
import com.danasea.backend.modules.ai.infrastructure.quyet.AiExecutionBudgetFilter;
import com.danasea.backend.modules.ai.infrastructure.quyet.QuyetDecisionAdapter;
import com.danasea.backend.modules.ai.infrastructure.quyet.QuyetProperties;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

/**
 * Aggregates PII-free runtime telemetry, engine health, and active probes for the Admin AI Monitor.
 */
@Service
public class GetAdminAiMonitorUseCase {

    private static final long HEALTH_CACHE_TTL_MS = 10_000L;
    private static final int PROBE_COOLDOWN_SECONDS = 10;
    private static final int MAX_EVENTS_LIMIT = 100;

    public record OverviewResponse(
            String window,
            Instant generatedAt,
            CliProxyHealth cliProxy,
            QuyetHealth quyet,
            RagHealth rag,
            ResourceSnapshot resources,
            KpiSnapshot kpi,
            List<AiTelemetryTracker.TimeBucket> timeseries,
            Map<String, Long> byRoute,
            Map<String, Long> byEngine
    ) {}

    public record CliProxyHealth(
            String status,
            boolean enabled,
            String model,
            String fallbackModel,
            String baseUrlMasked,
            Long latencyMs,
            String detail,
            Instant checkedAt
    ) {}

    public record QuyetHealth(
            String status,
            boolean enabled,
            String model,
            String revision,
            String compressionMode,
            boolean inCooldown,
            int consecutiveFailures,
            Long latencyMs,
            String detail,
            Instant checkedAt
    ) {}

    public record RagHealth(
            String status,
            boolean enabled,
            boolean customerEnabled,
            boolean vendorEnabled,
            boolean adminEnabled,
            long documentCount,
            long sectionCount,
            String corpusVersion,
            OffsetDateTime lastSyncedAt,
            String syncStatus,
            int retrievalTimeoutMs
    ) {}

    public record ResourceSnapshot(
            int activeConcurrentRequests,
            int maxConcurrentRequests,
            long jvmHeapUsedMb,
            long jvmHeapMaxMb,
            double jvmHeapUsagePercent,
            long needsReviewCases,
            long totalAssessmentCases,
            long recentAuditLogs24h
    ) {}

    public record KpiSnapshot(
            long windowRequests,
            long lifetimeRequests,
            double successRate,
            long errorCount,
            long fallbackCount,
            long moderationBlockedCount,
            long quyetBusyCount,
            long p50LatencyMs,
            long p95LatencyMs,
            long avgLatencyMs,
            long promptTokens,
            long completionTokens,
            long totalTokens
    ) {}

    public record MonitorEventDto(
            String id,
            Instant timestamp,
            String source,
            String route,
            String engine,
            String model,
            String status,
            long latencyMs,
            int promptTokens,
            int completionTokens,
            int totalTokens,
            String errorCode,
            String keyMasked
    ) {}

    public record EventsResponse(
            int totalReturned,
            List<MonitorEventDto> events
    ) {}

    public record ProbeItem(
            String status,
            long latencyMs,
            String detail,
            Map<String, Object> metadata
    ) {}

    public record ProbeResponse(
            Instant probedAt,
            boolean cached,
            int cooldownSeconds,
            ProbeItem cliProxy,
            ProbeItem quyet,
            ProbeItem rag
    ) {}

    private record CachedHealth(
            Instant checkedAt,
            CliProxyHealth cliProxy,
            QuyetHealth quyet
    ) {}

    private record CachedProbe(
            Instant expiresAt,
            ProbeResponse response
    ) {}

    private final AiTelemetryTracker telemetryTracker;
    private final AiExecutionBudgetFilter budgetFilter;
    private final QuyetDecisionAdapter quyetDecisionAdapter;
    private final CliProxyProperties cliProxyProperties;
    private final QuyetProperties quyetProperties;
    private final AiKnowledgeProperties aiKnowledgeProperties;
    private final JpaAiKnowledgeCorpusSyncRepository corpusSyncRepository;
    private final JpaAiKnowledgeDocumentRepository documentRepository;
    private final JpaAiKnowledgeSectionRepository sectionRepository;
    private final JpaAiAssessmentCaseRepository assessmentCaseRepository;
    private final JpaAssistantAuditLogRepository auditLogRepository;
    private final RestClient httpClient;
    private final ObjectMapper objectMapper;

    private final AtomicReference<CachedHealth> healthCache = new AtomicReference<>();
    private final AtomicReference<CachedProbe> probeCache = new AtomicReference<>();

    @Autowired
    public GetAdminAiMonitorUseCase(
            AiTelemetryTracker telemetryTracker,
            ObjectProvider<AiExecutionBudgetFilter> budgetFilterProvider,
            ObjectProvider<QuyetDecisionAdapter> quyetAdapterProvider,
            ObjectProvider<CliProxyProperties> cliProxyPropertiesProvider,
            ObjectProvider<QuyetProperties> quyetPropertiesProvider,
            ObjectProvider<AiKnowledgeProperties> knowledgePropertiesProvider,
            JpaAiKnowledgeCorpusSyncRepository corpusSyncRepository,
            JpaAiKnowledgeDocumentRepository documentRepository,
            JpaAiKnowledgeSectionRepository sectionRepository,
            JpaAiAssessmentCaseRepository assessmentCaseRepository,
            JpaAssistantAuditLogRepository auditLogRepository,
            ObjectProvider<RestClient.Builder> restClientBuilderProvider,
            ObjectProvider<ObjectMapper> objectMapperProvider
    ) {
        this(
                telemetryTracker,
                budgetFilterProvider != null ? budgetFilterProvider.getIfAvailable() : null,
                quyetAdapterProvider != null ? quyetAdapterProvider.getIfAvailable() : null,
                cliProxyPropertiesProvider != null ? cliProxyPropertiesProvider.getIfAvailable() : null,
                quyetPropertiesProvider != null ? quyetPropertiesProvider.getIfAvailable() : null,
                knowledgePropertiesProvider != null ? knowledgePropertiesProvider.getIfAvailable() : null,
                corpusSyncRepository,
                documentRepository,
                sectionRepository,
                assessmentCaseRepository,
                auditLogRepository,
                buildMonitorRestClient(restClientBuilderProvider != null
                        ? restClientBuilderProvider.getIfAvailable(RestClient::builder)
                        : RestClient.builder()),
                objectMapperProvider != null ? objectMapperProvider.getIfAvailable(JsonMapper::new) : new JsonMapper()
        );
    }

    public GetAdminAiMonitorUseCase(
            AiTelemetryTracker telemetryTracker,
            AiExecutionBudgetFilter budgetFilter,
            QuyetDecisionAdapter quyetDecisionAdapter,
            CliProxyProperties cliProxyProperties,
            QuyetProperties quyetProperties,
            AiKnowledgeProperties aiKnowledgeProperties,
            JpaAiKnowledgeCorpusSyncRepository corpusSyncRepository,
            JpaAiKnowledgeDocumentRepository documentRepository,
            JpaAiKnowledgeSectionRepository sectionRepository,
            JpaAiAssessmentCaseRepository assessmentCaseRepository,
            JpaAssistantAuditLogRepository auditLogRepository,
            RestClient httpClient,
            ObjectMapper objectMapper
    ) {
        this.telemetryTracker = telemetryTracker;
        this.budgetFilter = budgetFilter;
        this.quyetDecisionAdapter = quyetDecisionAdapter;
        this.cliProxyProperties = cliProxyProperties;
        this.quyetProperties = quyetProperties;
        this.aiKnowledgeProperties = aiKnowledgeProperties;
        this.corpusSyncRepository = corpusSyncRepository;
        this.documentRepository = documentRepository;
        this.sectionRepository = sectionRepository;
        this.assessmentCaseRepository = assessmentCaseRepository;
        this.auditLogRepository = auditLogRepository;
        this.httpClient = httpClient != null ? httpClient : buildMonitorRestClient(RestClient.builder());
        this.objectMapper = objectMapper != null ? objectMapper : new JsonMapper();
    }

    public void clearCaches() {
        healthCache.set(null);
        probeCache.set(null);
    }

    public OverviewResponse getOverview(String rawWindow) {
        String normalizedWindow = normalizeWindow(rawWindow);
        Duration duration = parseWindowDuration(normalizedWindow);

        CachedHealth engines = getOrRefreshPassiveHealth();
        RagHealth rag = inspectRagHealth();
        ResourceSnapshot resources = collectResourceSnapshot();

        AiTelemetryTracker.WindowStats stats = telemetryTracker.computeWindowStats(duration);
        AiTelemetryTracker.Snapshot lifetime = telemetryTracker.snapshot(0);

        KpiSnapshot kpi = new KpiSnapshot(
                stats.totalRequests(),
                lifetime.totalRequests(),
                stats.successRate(),
                stats.errorCount(),
                stats.fallbackCount(),
                stats.moderationBlockedCount(),
                stats.quyetBusyCount(),
                stats.p50LatencyMs(),
                stats.p95LatencyMs(),
                stats.avgLatencyMs(),
                stats.promptTokens(),
                stats.completionTokens(),
                stats.totalTokens()
        );

        return new OverviewResponse(
                normalizedWindow,
                Instant.now(),
                engines.cliProxy(),
                engines.quyet(),
                rag,
                resources,
                kpi,
                stats.timeseries(),
                stats.byRoute(),
                stats.byEngine()
        );
    }

    public EventsResponse getEvents(int requestedLimit, String status, String route) {
        int limit = Math.max(1, Math.min(requestedLimit, MAX_EVENTS_LIMIT));
        String statusFilter = normalizeBlank(status);
        String routeFilter = normalizeBlank(route);

        List<AiTelemetryTracker.AiEvent> telemetryEvents = telemetryTracker.filterRecentEvents(limit, statusFilter, routeFilter);
        List<MonitorEventDto> combined = new ArrayList<>(limit);
        int idx = 0;
        for (AiTelemetryTracker.AiEvent ev : telemetryEvents) {
            combined.add(new MonitorEventDto(
                    "tel-" + ev.timestamp().toEpochMilli() + "-" + (idx++),
                    ev.timestamp(),
                    "TELEMETRY",
                    ev.route(),
                    ev.engine(),
                    ev.model(),
                    ev.status(),
                    ev.latencyMs(),
                    ev.promptTokens(),
                    ev.completionTokens(),
                    ev.totalTokens(),
                    ev.errorCode(),
                    null
            ));
        }

        if (combined.size() < limit && (statusFilter == null || "LOGGED".equalsIgnoreCase(statusFilter))) {
            List<AssistantAuditLogJpaEntity> auditRows = auditLogRepository.findTop50ByOrderByExecutedAtDesc();
            for (AssistantAuditLogJpaEntity row : auditRows) {
                if (combined.size() >= limit) {
                    break;
                }
                String toolName = safeLabel(row.getToolName(), "chat");
                if (routeFilter != null && !toolName.toLowerCase(Locale.ROOT).contains(routeFilter.toLowerCase(Locale.ROOT))) {
                    continue;
                }
                Instant ts = row.getExecutedAt() != null ? row.getExecutedAt().toInstant() : Instant.now();
                // Map strictly technical metadata; NEVER read requestPayload or responsePayload here.
                combined.add(new MonitorEventDto(
                        "audit-" + row.getId(),
                        ts,
                        "AUDIT",
                        toolName,
                        "assistant",
                        null,
                        "LOGGED",
                        0L,
                        0,
                        0,
                        0,
                        null,
                        sanitizeKeyMasked(row.getKeyMasked())
                ));
            }
        }

        combined.sort(Comparator.comparing(MonitorEventDto::timestamp).reversed());
        if (combined.size() > limit) {
            combined = new ArrayList<>(combined.subList(0, limit));
        }
        return new EventsResponse(combined.size(), List.copyOf(combined));
    }

    public ProbeResponse runProbe(boolean includeCompletion) {
        Instant now = Instant.now();
        CachedProbe cached = probeCache.get();
        if (cached != null && now.isBefore(cached.expiresAt())) {
            int remaining = (int) Math.max(1L, Duration.between(now, cached.expiresAt()).getSeconds());
            ProbeResponse prev = cached.response();
            return new ProbeResponse(prev.probedAt(), true, remaining, prev.cliProxy(), prev.quyet(), prev.rag());
        }

        synchronized (this) {
            now = Instant.now();
            cached = probeCache.get();
            if (cached != null && now.isBefore(cached.expiresAt())) {
                int remaining = (int) Math.max(1L, Duration.between(now, cached.expiresAt()).getSeconds());
                ProbeResponse prev = cached.response();
                return new ProbeResponse(prev.probedAt(), true, remaining, prev.cliProxy(), prev.quyet(), prev.rag());
            }

            CliProxyProbeOutcome cliOutcome = executeCliProxyProbe(includeCompletion);
            QuyetProbeOutcome quyetOutcome = executeQuyetProbe();
            RagHealth rag = inspectRagHealth();

            ProbeItem ragProbe = new ProbeItem(
                    rag.status(),
                    0L,
                    buildRagDetail(rag),
                    Map.of(
                            "documentCount", rag.documentCount(),
                            "sectionCount", rag.sectionCount(),
                            "corpusVersion", rag.corpusVersion() == null ? "none" : rag.corpusVersion()
                    )
            );

            ProbeResponse fresh = new ProbeResponse(
                    now,
                    false,
                    PROBE_COOLDOWN_SECONDS,
                    cliOutcome.item(),
                    quyetOutcome.item(),
                    ragProbe
            );

            healthCache.set(new CachedHealth(now, cliOutcome.health(), quyetOutcome.health()));
            probeCache.set(new CachedProbe(now.plusSeconds(PROBE_COOLDOWN_SECONDS), fresh));
            return fresh;
        }
    }

    private CachedHealth getOrRefreshPassiveHealth() {
        Instant now = Instant.now();
        CachedHealth current = healthCache.get();
        if (current != null && Duration.between(current.checkedAt(), now).toMillis() < HEALTH_CACHE_TTL_MS) {
            return current;
        }
        CliProxyHealth cli = checkCliProxyHealthOnly().health();
        QuyetHealth quyet = checkQuyetHealthOnly().health();
        CachedHealth refreshed = new CachedHealth(now, cli, quyet);
        healthCache.set(refreshed);
        return refreshed;
    }

    private record CliProxyProbeOutcome(ProbeItem item, CliProxyHealth health) {}

    private record QuyetProbeOutcome(ProbeItem item, QuyetHealth health) {}

    private CliProxyProbeOutcome checkCliProxyHealthOnly() {
        return executeCliProxyProbe(false);
    }

    private CliProxyProbeOutcome executeCliProxyProbe(boolean includeCompletion) {
        Instant checkedAt = Instant.now();
        String primaryModel = cliProxyProperties != null ? safeLabel(cliProxyProperties.model(), "unknown") : "unknown";
        String fallbackModel = cliProxyProperties != null ? safeLabel(cliProxyProperties.fallbackModel(), "unknown") : "unknown";
        String baseUrlMasked = cliProxyProperties != null ? maskBaseUrl(cliProxyProperties.sanitizedBaseUrl()) : "";

        if (cliProxyProperties == null || !cliProxyProperties.enabled()) {
            CliProxyHealth health = new CliProxyHealth(
                    "DISABLED", false, primaryModel, fallbackModel, baseUrlMasked, null,
                    "CLI Proxy disabled by configuration", checkedAt);
            return new CliProxyProbeOutcome(
                    new ProbeItem("DISABLED", 0L, "CLI Proxy disabled", Map.of()),
                    health
            );
        }
        if (cliProxyProperties.apiKey() == null || cliProxyProperties.apiKey().isBlank()) {
            CliProxyHealth health = new CliProxyHealth(
                    "DEGRADED", true, primaryModel, fallbackModel, baseUrlMasked, null,
                    "CLI Proxy API key is missing", checkedAt);
            return new CliProxyProbeOutcome(
                    new ProbeItem("DEGRADED", 0L, "CLI Proxy API key missing", Map.of()),
                    health
            );
        }

        long startNs = System.nanoTime();
        try {
            String raw = httpClient.get()
                    .uri(cliProxyProperties.sanitizedBaseUrl() + "/models")
                    .headers(h -> h.setBearerAuth(cliProxyProperties.apiKey()))
                    .retrieve()
                    .body(String.class);
            long latencyMs = elapsedMs(startNs);

            JsonNode root = raw != null ? objectMapper.readTree(raw) : null;
            JsonNode data = root != null ? root.path("data") : null;
            int modelsCount = 0;
            boolean primaryFound = false;
            boolean fallbackFound = false;
            if (data != null && data.isArray()) {
                modelsCount = data.size();
                for (JsonNode item : data) {
                    String id = item.path("id").asText("");
                    if (primaryModel.equals(id)) primaryFound = true;
                    if (fallbackModel.equals(id)) fallbackFound = true;
                }
            }

            String status = (modelsCount > 0 && !primaryFound) ? "DEGRADED" : "UP";
            String detail = status.equals("UP")
                    ? String.format("Models available (%d)", modelsCount)
                    : String.format("Configured model %s missing from /models (%d available)", primaryModel, modelsCount);

            Map<String, Object> metadata = new LinkedHashMap<>();
            metadata.put("modelsCount", modelsCount);
            metadata.put("primaryModel", primaryModel);
            metadata.put("primaryModelAvailable", primaryFound);
            metadata.put("fallbackModelAvailable", fallbackFound);

            if (includeCompletion && "UP".equals(status)) {
                long compStartNs = System.nanoTime();
                try {
                    String payload = objectMapper.writeValueAsString(Map.of(
                            "model", primaryModel,
                            "messages", List.of(Map.of("role", "user", "content", "Reply with OK")),
                            "max_tokens", 8,
                            "temperature", 0
                    ));
                    httpClient.post()
                            .uri(cliProxyProperties.sanitizedBaseUrl() + "/chat/completions")
                            .contentType(MediaType.APPLICATION_JSON)
                            .headers(h -> h.setBearerAuth(cliProxyProperties.apiKey()))
                            .body(payload)
                            .retrieve()
                            .body(String.class);
                    long compLatencyMs = elapsedMs(compStartNs);
                    metadata.put("completionTested", true);
                    metadata.put("completionStatus", "UP");
                    metadata.put("completionLatencyMs", compLatencyMs);
                    latencyMs = compLatencyMs;
                } catch (Exception compEx) {
                    status = "DEGRADED";
                    detail = "Models OK, ping completion failed";
                    metadata.put("completionTested", true);
                    metadata.put("completionStatus", "DOWN");
                    metadata.put("completionError", compEx.getClass().getSimpleName());
                }
            }

            CliProxyHealth health = new CliProxyHealth(
                    status, true, primaryModel, fallbackModel, baseUrlMasked, latencyMs, detail, checkedAt);
            return new CliProxyProbeOutcome(new ProbeItem(status, latencyMs, detail, metadata), health);
        } catch (Exception ex) {
            long latencyMs = elapsedMs(startNs);
            String detail = "CLI Proxy unreachable (" + ex.getClass().getSimpleName() + ")";
            CliProxyHealth health = new CliProxyHealth(
                    "DOWN", true, primaryModel, fallbackModel, baseUrlMasked, latencyMs, detail, checkedAt);
            return new CliProxyProbeOutcome(
                    new ProbeItem("DOWN", latencyMs, detail, Map.of("error", ex.getClass().getSimpleName())),
                    health
            );
        }
    }

    private QuyetProbeOutcome checkQuyetHealthOnly() {
        Instant checkedAt = Instant.now();
        String expectedRevision = quyetProperties != null ? safeLabel(quyetProperties.revision(), "unknown") : "unknown";
        boolean inCooldown = quyetDecisionAdapter != null && quyetDecisionAdapter.isInCooldown();
        int failures = quyetDecisionAdapter != null ? quyetDecisionAdapter.getConsecutiveFailures() : 0;

        if (quyetProperties == null || !quyetProperties.enabled()) {
            QuyetHealth health = new QuyetHealth(
                    "DISABLED", false, "chinhnc/Quyet-1.0-Small", expectedRevision,
                    "unknown", inCooldown, failures, null, "Quyet disabled by configuration", checkedAt);
            return new QuyetProbeOutcome(
                    new ProbeItem("DISABLED", 0L, "Quyet disabled", Map.of()),
                    health
            );
        }

        long startNs = System.nanoTime();
        try {
            String raw = httpClient.get()
                    .uri(trimTrailingSlash(quyetProperties.baseUrl()) + "/health")
                    .retrieve()
                    .body(String.class);
            long latencyMs = elapsedMs(startNs);
            JsonNode root = raw != null ? objectMapper.readTree(raw) : null;
            String remoteStatus = root != null ? root.path("status").asText("UP") : "UP";
            String model = root != null ? safeLabel(root.path("model").asText("chinhnc/Quyet-1.0-Small"), "chinhnc/Quyet-1.0-Small")
                    : "chinhnc/Quyet-1.0-Small";
            String revision = root != null ? safeLabel(root.path("revision").asText(expectedRevision), expectedRevision) : expectedRevision;
            String compressionMode = root != null ? safeLabel(root.path("compressionMode").asText("unknown"), "unknown") : "unknown";

            String status = (!"UP".equalsIgnoreCase(remoteStatus) || inCooldown) ? "DEGRADED" : "UP";
            String detail = inCooldown
                    ? "Quyet worker healthy, adapter cooldown active"
                    : ("UP".equals(status) ? "Quyet worker ready (" + compressionMode + ")" : "Quyet health status: " + remoteStatus);

            Map<String, Object> metadata = new LinkedHashMap<>();
            metadata.put("revision", revision);
            metadata.put("compressionMode", compressionMode);
            metadata.put("inCooldown", inCooldown);
            metadata.put("consecutiveFailures", failures);

            QuyetHealth health = new QuyetHealth(
                    status, true, model, revision, compressionMode, inCooldown, failures, latencyMs, detail, checkedAt);
            return new QuyetProbeOutcome(new ProbeItem(status, latencyMs, detail, metadata), health);
        } catch (Exception ex) {
            long latencyMs = elapsedMs(startNs);
            String detail = "Quyet unreachable (" + ex.getClass().getSimpleName() + ")";
            QuyetHealth health = new QuyetHealth(
                    "DOWN", true, "chinhnc/Quyet-1.0-Small", expectedRevision,
                    "unknown", inCooldown, failures, latencyMs, detail, checkedAt);
            return new QuyetProbeOutcome(
                    new ProbeItem("DOWN", latencyMs, detail, Map.of("error", ex.getClass().getSimpleName())),
                    health
            );
        }
    }

    private QuyetProbeOutcome executeQuyetProbe() {
        QuyetProbeOutcome base = checkQuyetHealthOnly();
        if (!"UP".equals(base.health().status()) || quyetDecisionAdapter == null) {
            return base;
        }
        long startNs = System.nanoTime();
        try {
            var decision = quyetDecisionAdapter.decide(DecisionTask.INTENT, Map.of("query", "tour bien da nang"));
            long latencyMs = elapsedMs(startNs);
            Map<String, Object> metadata = new LinkedHashMap<>(base.item().metadata());
            metadata.put("decisionAvailable", decision.available());
            metadata.put("decisionLatencyMs", latencyMs);
            if (!decision.available()) {
                String unavailableReason = safeLabel(decision.unavailableReason(), "QUYET_UNAVAILABLE");
                metadata.put("decisionReason", unavailableReason);
                QuyetHealth degradedHealth = new QuyetHealth(
                        "DEGRADED",
                        base.health().enabled(),
                        base.health().model(),
                        base.health().revision(),
                        base.health().compressionMode(),
                        quyetDecisionAdapter.isInCooldown(),
                        quyetDecisionAdapter.getConsecutiveFailures(),
                        latencyMs,
                        "Health UP but decision failed (" + unavailableReason + ")",
                        base.health().checkedAt()
                );
                return new QuyetProbeOutcome(
                        new ProbeItem("DEGRADED", latencyMs, degradedHealth.detail(), metadata),
                        degradedHealth
                );
            }
            QuyetHealth healthy = new QuyetHealth(
                    "UP",
                    base.health().enabled(),
                    base.health().model(),
                    base.health().revision(),
                    base.health().compressionMode(),
                    quyetDecisionAdapter.isInCooldown(),
                    quyetDecisionAdapter.getConsecutiveFailures(),
                    latencyMs,
                    "Health & decision probe passed (" + base.health().compressionMode() + ")",
                    base.health().checkedAt()
            );
            return new QuyetProbeOutcome(new ProbeItem("UP", latencyMs, healthy.detail(), metadata), healthy);
        } catch (Exception ex) {
            long latencyMs = elapsedMs(startNs);
            QuyetHealth degraded = new QuyetHealth(
                    "DEGRADED",
                    base.health().enabled(),
                    base.health().model(),
                    base.health().revision(),
                    base.health().compressionMode(),
                    quyetDecisionAdapter.isInCooldown(),
                    quyetDecisionAdapter.getConsecutiveFailures(),
                    latencyMs,
                    "Decision probe exception (" + ex.getClass().getSimpleName() + ")",
                    base.health().checkedAt()
            );
            return new QuyetProbeOutcome(
                    new ProbeItem("DEGRADED", latencyMs, degraded.detail(), Map.of("error", ex.getClass().getSimpleName())),
                    degraded
            );
        }
    }

    private RagHealth inspectRagHealth() {
        boolean enabled = aiKnowledgeProperties != null && aiKnowledgeProperties.isEnabled();
        boolean customerEnabled = aiKnowledgeProperties != null && aiKnowledgeProperties.isCustomerEnabled();
        boolean vendorEnabled = aiKnowledgeProperties != null && aiKnowledgeProperties.isVendorEnabled();
        boolean adminEnabled = aiKnowledgeProperties != null && aiKnowledgeProperties.isAdminEnabled();
        int retrievalTimeoutMs = aiKnowledgeProperties != null ? aiKnowledgeProperties.getRetrievalTimeoutMs() : 250;

        long docCount = documentRepository.count();
        long sectionCount = sectionRepository.count();
        AiKnowledgeCorpusSyncJpaEntity latestSync = corpusSyncRepository.findTopByOrderBySyncedAtDesc().orElse(null);

        String corpusVersion = latestSync != null ? latestSync.getCorpusVersion() : null;
        OffsetDateTime lastSyncedAt = latestSync != null ? latestSync.getSyncedAt() : null;
        String syncStatus = latestSync != null ? latestSync.getStatus() : "NONE";

        String status;
        if (!enabled) {
            status = "DISABLED";
        } else if (docCount == 0 || sectionCount == 0) {
            status = "DEGRADED";
        } else if (latestSync != null
                && !"SUCCESS".equalsIgnoreCase(syncStatus)
                && !"SYNCED".equalsIgnoreCase(syncStatus)
                && !"UP_TO_DATE".equalsIgnoreCase(syncStatus)) {
            status = "DEGRADED";
        } else {
            status = "UP";
        }

        return new RagHealth(
                status,
                enabled,
                customerEnabled,
                vendorEnabled,
                adminEnabled,
                docCount,
                sectionCount,
                corpusVersion,
                lastSyncedAt,
                syncStatus,
                retrievalTimeoutMs
        );
    }

    private ResourceSnapshot collectResourceSnapshot() {
        int active = budgetFilter != null ? budgetFilter.activeConcurrentRequests() : 0;
        int maxConcurrent = budgetFilter != null ? budgetFilter.maxConcurrentRequests() : 0;

        Runtime runtime = Runtime.getRuntime();
        long bytesPerMb = 1024L * 1024L;
        long usedMb = Math.max(0L, (runtime.totalMemory() - runtime.freeMemory()) / bytesPerMb);
        long rawMax = runtime.maxMemory();
        long maxMb = (rawMax == Long.MAX_VALUE || rawMax <= 0L)
                ? Math.max(1L, runtime.totalMemory() / bytesPerMb)
                : Math.max(1L, rawMax / bytesPerMb);
        double pct = Math.round((usedMb * 1000.0) / maxMb) / 10.0;

        long needsReview = assessmentCaseRepository.countByStatus("NEEDS_REVIEW");
        long totalCases = assessmentCaseRepository.count();
        long recentAudit24h = auditLogRepository.countByExecutedAtAfter(OffsetDateTime.now().minusHours(24));

        return new ResourceSnapshot(active, maxConcurrent, usedMb, maxMb, pct, needsReview, totalCases, recentAudit24h);
    }

    private static RestClient buildMonitorRestClient(RestClient.Builder builder) {
        var factory = new JdkClientHttpRequestFactory(HttpClient.newBuilder()
                .connectTimeout(Duration.ofMillis(1500))
                .build());
        factory.setReadTimeout(Duration.ofMillis(2500));
        return builder.requestFactory(factory).build();
    }

    private static String normalizeWindow(String raw) {
        if (raw == null || raw.isBlank()) {
            return "24h";
        }
        return switch (raw.trim().toLowerCase(Locale.ROOT)) {
            case "1h" -> "1h";
            case "7d" -> "7d";
            default -> "24h";
        };
    }

    private static Duration parseWindowDuration(String normalized) {
        return switch (normalized) {
            case "1h" -> Duration.ofHours(1);
            case "7d" -> Duration.ofDays(7);
            default -> Duration.ofHours(24);
        };
    }

    private static String normalizeBlank(String val) {
        return val == null || val.isBlank() ? null : val.trim();
    }

    private static String buildRagDetail(RagHealth rag) {
        if ("DISABLED".equals(rag.status())) {
            return "Knowledge base disabled";
        }
        return String.format("%d documents, %d sections (sync: %s)",
                rag.documentCount(), rag.sectionCount(), rag.syncStatus());
    }

    private static String trimTrailingSlash(String url) {
        if (url == null) return "";
        String trimmed = url.trim();
        while (trimmed.endsWith("/")) {
            trimmed = trimmed.substring(0, trimmed.length() - 1);
        }
        return trimmed;
    }

    private static String maskBaseUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.isBlank()) {
            return "";
        }
        try {
            URI uri = URI.create(rawUrl.trim());
            if (uri.getScheme() != null && uri.getHost() != null) {
                StringBuilder sb = new StringBuilder();
                sb.append(uri.getScheme()).append("://").append(uri.getHost());
                if (uri.getPort() > 0) {
                    sb.append(":").append(uri.getPort());
                }
                if (uri.getPath() != null && !uri.getPath().isBlank()) {
                    sb.append(uri.getPath());
                }
                return sb.toString();
            }
        } catch (IllegalArgumentException ignored) {
        }
        int q = rawUrl.indexOf('?');
        String clean = q >= 0 ? rawUrl.substring(0, q) : rawUrl;
        int at = clean.indexOf('@');
        if (at >= 0) {
            int schemeEnd = clean.indexOf("://");
            if (schemeEnd >= 0 && schemeEnd + 3 <= at) {
                return clean.substring(0, schemeEnd + 3) + clean.substring(at + 1);
            }
        }
        return clean;
    }

    private static String safeLabel(String value, String fallback) {
        if (value == null || value.isBlank()) {
            return fallback;
        }
        String trimmed = value.trim();
        return trimmed.length() > 80 ? trimmed.substring(0, 80) : trimmed;
    }

    private static String sanitizeKeyMasked(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        String clean = value.trim().replaceAll("[^A-Za-z0-9_.*-]", "");
        return clean.length() > 24 ? clean.substring(0, 24) : clean;
    }

    private static long elapsedMs(long startedNs) {
        return Math.max(0L, TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startedNs));
    }
}
