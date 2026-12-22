package com.danasea.backend.modules.ai.infrastructure.quyet;

import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

import com.danasea.backend.modules.ai.application.ports.AiExecutionBudget;

/**
 * Environment-configurable execution timeouts and concurrency limits for AI HTTP routes.
 */
@ConfigurationProperties(prefix = "ai.budget")
public record AiExecutionBudgetProperties(
        @DefaultValue("120s") Duration assistantTimeout,
        @DefaultValue("30s") Duration copilotTimeout,
        @DefaultValue("12s") Duration featureTimeout,
        @DefaultValue("16") int maxConcurrentRequests,
        @DefaultValue("6") int maxModelCalls
) {
    public static final Duration DEFAULT_ASSISTANT_TIMEOUT = AiExecutionBudget.LLM_REQUEST_TIMEOUT;
    public static final Duration DEFAULT_COPILOT_TIMEOUT = Duration.ofSeconds(30);
    public static final Duration DEFAULT_FEATURE_TIMEOUT = Duration.ofSeconds(12);
    public static final int DEFAULT_MAX_CONCURRENT_REQUESTS = 16;
    public static final int DEFAULT_MAX_MODEL_CALLS = 6;

    public AiExecutionBudgetProperties {
        assistantTimeout = validDuration(assistantTimeout, DEFAULT_ASSISTANT_TIMEOUT);
        copilotTimeout = validDuration(copilotTimeout, DEFAULT_COPILOT_TIMEOUT);
        featureTimeout = validDuration(featureTimeout, DEFAULT_FEATURE_TIMEOUT);
        maxConcurrentRequests = maxConcurrentRequests > 0 ? maxConcurrentRequests : DEFAULT_MAX_CONCURRENT_REQUESTS;
        maxModelCalls = maxModelCalls > 0 ? maxModelCalls : DEFAULT_MAX_MODEL_CALLS;
    }

    public static AiExecutionBudgetProperties defaults() {
        return new AiExecutionBudgetProperties(
                DEFAULT_ASSISTANT_TIMEOUT,
                DEFAULT_COPILOT_TIMEOUT,
                DEFAULT_FEATURE_TIMEOUT,
                DEFAULT_MAX_CONCURRENT_REQUESTS,
                DEFAULT_MAX_MODEL_CALLS);
    }

    private static Duration validDuration(Duration candidate, Duration fallback) {
        return candidate == null || candidate.isZero() || candidate.isNegative() ? fallback : candidate;
    }
}
