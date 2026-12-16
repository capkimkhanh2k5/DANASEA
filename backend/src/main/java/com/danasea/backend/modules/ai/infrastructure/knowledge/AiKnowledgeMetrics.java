package com.danasea.backend.modules.ai.infrastructure.knowledge;

import java.util.concurrent.TimeUnit;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;

/**
 * Emits Micrometer counters/timers and PII-free structured retrieval logs.
 */
@Component
public class AiKnowledgeMetrics {

    private static final Logger log = LoggerFactory.getLogger(AiKnowledgeMetrics.class);

    private final ObjectProvider<MeterRegistry> meterRegistryProvider;

    public AiKnowledgeMetrics(ObjectProvider<MeterRegistry> meterRegistryProvider) {
        this.meterRegistryProvider = meterRegistryProvider;
    }

    public void recordRetrieval(
            String role,
            String requestedLocale,
            String resolvedLocale,
            String status,
            int hitCount,
            long latencyMs,
            String corpusVersion) {
        String safeRole = safeTag(role, "GUEST");
        String safeLocale = safeTag(requestedLocale, "vi");
        String safeStatus = safeTag(status, "NO_MATCH");

        MeterRegistry registry = meterRegistryProvider.getIfAvailable();
        if (registry != null) {
            Timer.builder("danasea.ai.knowledge.retrieval.latency")
                    .tag("role", safeRole)
                    .tag("locale", safeLocale)
                    .tag("status", safeStatus)
                    .register(registry)
                    .record(Math.max(0L, latencyMs), TimeUnit.MILLISECONDS);

            Counter.builder("danasea.ai.knowledge.retrieval.requests")
                    .tag("role", safeRole)
                    .tag("locale", safeLocale)
                    .tag("status", safeStatus)
                    .register(registry)
                    .increment();
        }

        log.info(
                "ai_knowledge_retrieval role={} requestedLocale={} resolvedLocale={} status={} hits={} latencyMs={} corpusVersion={}",
                safeRole,
                safeLocale,
                safeTag(resolvedLocale, safeLocale),
                safeStatus,
                hitCount,
                latencyMs,
                safeTag(corpusVersion, "none"));
    }

    public void recordSync(String status) {
        MeterRegistry registry = meterRegistryProvider.getIfAvailable();
        if (registry != null) {
            Counter.builder("danasea.ai.knowledge.sync.total")
                    .tag("status", safeTag(status, "unknown"))
                    .register(registry)
                    .increment();
        }
    }

    private static String safeTag(String value, String fallback) {
        return value == null || value.isBlank() ? fallback : value.trim();
    }
}
