package com.danasea.backend.modules.ai.infrastructure.quyet;

import java.io.IOException;
import java.time.Duration;
import java.util.concurrent.Semaphore;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import com.danasea.backend.modules.ai.application.ports.AiExecutionBudget;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.presentation.ErrorResponse;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

@Component
@Order(Ordered.LOWEST_PRECEDENCE - 100)
public class AiExecutionBudgetFilter extends OncePerRequestFilter {
    private final ObjectProvider<MeterRegistry> metrics;
    private final ObjectProvider<ObjectMapper> mapper;
    private final ObjectProvider<LocalizedMessageService> messages;
    private final AiExecutionBudgetProperties properties;
    private final Semaphore concurrentRequests;

    @Autowired
    public AiExecutionBudgetFilter(
            ObjectProvider<MeterRegistry> metrics,
            ObjectProvider<ObjectMapper> mapper,
            ObjectProvider<LocalizedMessageService> messages,
            ObjectProvider<AiExecutionBudgetProperties> budgetProperties) {
        this(metrics, mapper, messages, budgetProperties != null
                ? budgetProperties.getIfAvailable(AiExecutionBudgetProperties::defaults)
                : AiExecutionBudgetProperties.defaults());
    }

    public AiExecutionBudgetFilter(
            ObjectProvider<MeterRegistry> metrics,
            ObjectProvider<ObjectMapper> mapper,
            ObjectProvider<LocalizedMessageService> messages) {
        this(metrics, mapper, messages, AiExecutionBudgetProperties.defaults());
    }

    public AiExecutionBudgetFilter(
            ObjectProvider<MeterRegistry> metrics,
            ObjectProvider<ObjectMapper> mapper,
            ObjectProvider<LocalizedMessageService> messages,
            AiExecutionBudgetProperties properties) {
        this.metrics = metrics;
        this.mapper = mapper;
        this.messages = messages;
        this.properties = properties != null ? properties : AiExecutionBudgetProperties.defaults();
        this.concurrentRequests = new Semaphore(this.properties.maxConcurrentRequests());
    }

    public int activeConcurrentRequests() {
        return Math.max(0, properties.maxConcurrentRequests() - concurrentRequests.availablePermits());
    }

    public int maxConcurrentRequests() {
        return properties.maxConcurrentRequests();
    }

    @Override protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI();
        boolean aiRoute = path.startsWith("/api/ai/")
                || path.startsWith("/api/assistant/")
                || path.startsWith("/api/vendor/ai/")
                || path.startsWith("/api/admin/ai/");
        if (!aiRoute) {
            return true;
        }
        if (path.startsWith("/api/admin/ai/monitor")) {
            return true;
        }
        if ("GET".equalsIgnoreCase(request.getMethod())) {
            return path.startsWith("/api/assistant/conversations")
                    || path.startsWith("/api/vendor/ai/copilot/conversations")
                    || path.startsWith("/api/admin/ai/copilot/conversations")
                    || path.startsWith("/api/ai/itineraries")
                    || "/api/ai/preferences".equals(path)
                    || "/api/ai/preferences/topics".equals(path)
                    || "/api/admin/ai/assessment-cases".equals(path)
                    || "/api/vendor/ai/review-coaching/history".equals(path)
                    || "/api/vendor/ai/copilot/refunds".equals(path)
                    || (path.startsWith("/api/admin/ai/disputes/") && path.endsWith("/summary"));
        }
        return false;
    }
    @Override protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain) throws ServletException, IOException {
        if (!concurrentRequests.tryAcquire()) {
            response.setStatus(429); response.setHeader("Retry-After", "2"); response.setContentType(MediaType.APPLICATION_JSON_VALUE);
            mapper.getIfAvailable(JsonMapper::new).writeValue(response.getWriter(), new ErrorResponse("AI_RATE_LIMIT_EXCEEDED", messages.getIfAvailable(LocalizedMessageService::standalone).get("error.ai_rate_limit_exceeded")));
            return;
        }
        MeterRegistry registry = metrics.getIfAvailable();
        Timer.Sample timer = registry == null ? null : Timer.start(registry);
        String path = request.getRequestURI();
        String route = resolveRoute(path);
        Duration timeout = resolveTimeout(path);
        try (var budget = AiExecutionBudget.open(timeout, properties.maxModelCalls())) {
            chain.doFilter(request, response);
        } finally {
            concurrentRequests.release();
            if (timer != null) timer.stop(registry.timer("danasea.ai.request.duration", "group", route, "status", Integer.toString(response.getStatus())));
        }
    }

    private String resolveRoute(String path) {
        if ("/api/assistant/chat".equals(path)) {
            return "assistant";
        }
        if (path.startsWith("/api/vendor/ai/") || path.startsWith("/api/admin/ai/")) {
            return "copilot";
        }
        return "customer_features";
    }

    private Duration resolveTimeout(String path) {
        if ("/api/assistant/chat".equals(path) || path.startsWith("/api/ai/review-summaries/")) {
            return properties.assistantTimeout();
        }
        if (path.startsWith("/api/vendor/ai/") || path.startsWith("/api/admin/ai/")) {
            return properties.copilotTimeout();
        }
        return properties.featureTimeout();
    }
}
