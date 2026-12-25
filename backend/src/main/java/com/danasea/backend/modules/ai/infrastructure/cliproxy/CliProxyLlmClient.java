package com.danasea.backend.modules.ai.infrastructure.cliproxy;

import com.danasea.backend.configs.properties.HttpClientProperties;
import com.danasea.backend.modules.ai.application.ports.LlmClientPort;
import com.danasea.backend.modules.ai.application.ports.AiExecutionBudget;
import com.danasea.backend.modules.ai.domain.models.AiMessage;
import com.danasea.backend.modules.ai.domain.models.LlmResponse;
import com.danasea.backend.modules.ai.domain.models.ToolCall;
import com.danasea.backend.modules.ai.domain.services.AIToolRegistry;
import com.danasea.backend.modules.ai.domain.services.SystemPromptBuilder;
import com.danasea.backend.modules.ai.infrastructure.cliproxy.configs.CliProxyProperties;
import com.danasea.backend.modules.ai.infrastructure.observability.AiTelemetryTracker;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import com.danasea.backend.shared.infrastructure.http.HttpRequestDeadline;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

import java.time.Duration;
import java.net.http.HttpClient;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

@Slf4j
@Component
public class CliProxyLlmClient implements LlmClientPort {

    private static final ObjectMapper OBJECT_MAPPER = JsonMapper.builder().build();
    private static final Duration DEFAULT_CONNECT_TIMEOUT = Duration.ofSeconds(5);
    private static final Pattern HARMONY_MARKER = Pattern.compile("<\\|(?:start|channel|constrain|message|call|end)\\|>");
    private static final Pattern HARMONY_TOOL_CALL = Pattern.compile(
            "to=([a-zA-Z0-9_]+)\\s*(?:<\\|constrain\\|>[^<]*)?<\\|message\\|>\\s*(\\{.*?\\})\\s*<\\|call\\|>",
            Pattern.DOTALL);

    private final RestClient restClient;
    private final AIToolRegistry aiToolRegistry;
    private final String apiKey;
    private final String defaultModel;
    private final String fallbackModel;
    private final String reasoningEffort;
    private final String fallbackReasoningEffort;
    private final int maxOutputTokens;
    private final CliProxyContextWindow contextWindow;

    private SystemPromptBuilder systemPromptBuilder = new SystemPromptBuilder();
    private LocalizedMessageService localizedMessages = LocalizedMessageService.standalone();
    private AiTelemetryTracker telemetryTracker;

    @Autowired
    void configureI18n(SystemPromptBuilder systemPromptBuilder, LocalizedMessageService messages) {
        this.systemPromptBuilder = systemPromptBuilder;
        this.localizedMessages = messages;
    }

    @Autowired(required = false)
    public void setTelemetryTracker(AiTelemetryTracker telemetryTracker) {
        this.telemetryTracker = telemetryTracker;
    }

    public CliProxyLlmClient(
            RestClient.Builder restClientBuilder,
            AIToolRegistry aiToolRegistry,
            CliProxyProperties properties
    ) {
        this(restClientBuilder, aiToolRegistry, properties, null);
    }

    @Autowired
    public CliProxyLlmClient(
            RestClient.Builder restClientBuilder,
            AIToolRegistry aiToolRegistry,
            CliProxyProperties properties,
            ObjectProvider<HttpClientProperties> httpPropertiesProvider
    ) {
        HttpClientProperties httpProperties = httpPropertiesProvider != null ? httpPropertiesProvider.getIfAvailable() : null;
        Duration connectTimeout = httpProperties != null ? httpProperties.connectTimeout() : DEFAULT_CONNECT_TIMEOUT;
        var requestFactory = new JdkClientHttpRequestFactory(HttpClient.newBuilder()
                .connectTimeout(connectTimeout).build());
        requestFactory.setReadTimeout(AiExecutionBudget.LLM_REQUEST_TIMEOUT);

        String baseUrl = properties != null ? properties.sanitizedBaseUrl() : "";
        this.restClient = restClientBuilder
                .requestFactory(requestFactory)
                .baseUrl(baseUrl != null ? baseUrl : "")
                .build();
        this.aiToolRegistry = aiToolRegistry;
        this.apiKey = properties != null ? properties.apiKey() : null;
        this.defaultModel = properties != null ? properties.model() : null;
        this.fallbackModel = properties != null ? properties.fallbackModel() : null;
        this.reasoningEffort = properties != null ? properties.effectiveReasoningEffort() : "high";
        this.fallbackReasoningEffort = properties != null ? properties.effectiveFallbackReasoningEffort() : "high";
        this.maxOutputTokens = properties != null ? properties.maxOutputTokens() : 65536;
        var effectiveProperties = properties != null ? properties
                : new CliProxyProperties(true, baseUrl, apiKey, defaultModel, fallbackModel);
        var counter = new CliProxyTokenCounter(restClient, apiKey);
        this.contextWindow = new CliProxyContextWindow(effectiveProperties, counter,
                new CliProxyHistorySummarizer(restClient, apiKey, effectiveProperties, counter));
    }

    public CliProxyLlmClient(
            RestClient restClient,
            AIToolRegistry aiToolRegistry,
            String apiKey,
            String defaultModel,
            String fallbackModel
    ) {
        this.restClient = restClient;
        this.aiToolRegistry = aiToolRegistry;
        this.apiKey = apiKey;
        this.defaultModel = defaultModel;
        this.fallbackModel = fallbackModel;
        this.reasoningEffort = "high";
        this.fallbackReasoningEffort = "high";
        this.maxOutputTokens = 65536;
        var properties = new CliProxyProperties(true, "", apiKey, defaultModel, fallbackModel);
        var counter = new CliProxyTokenCounter(restClient, apiKey);
        this.contextWindow = new CliProxyContextWindow(properties, counter,
                new CliProxyHistorySummarizer(restClient, apiKey, properties, counter));
    }

    public String getDefaultModel() {
        return defaultModel;
    }

    public String getFallbackModel() {
        return fallbackModel;
    }

    @Override
    public LlmResponse generateResponse(List<AiMessage> messages) {
        return generateResponse(messages, SupportedLanguage.VI);
    }

    @Override
    public LlmResponse generateResponse(List<AiMessage> messages, SupportedLanguage language) {
        return generate(messages, language, null, null);
    }

    @Override
    public LlmResponse generateText(List<AiMessage> messages, SupportedLanguage language, String systemPrompt) {
        if (systemPrompt == null || systemPrompt.isBlank()) {
            throw new IllegalArgumentException("A system prompt is required for text generation");
        }
        return generate(messages, language, systemPrompt, List.of());
    }

    @Override
    public LlmResponse generateWithTools(
            List<AiMessage> messages,
            SupportedLanguage language,
            String systemPrompt,
            List<Map<String, Object>> toolDefinitions
    ) {
        if (systemPrompt == null || systemPrompt.isBlank()) {
            throw new IllegalArgumentException("A system prompt is required for role-scoped tool generation");
        }
        return generate(messages, language, systemPrompt, toolDefinitions == null ? List.of() : toolDefinitions);
    }

    private LlmResponse generate(
            List<AiMessage> messages,
            SupportedLanguage language,
            String systemPrompt,
            List<Map<String, Object>> explicitTools
    ) {
        SupportedLanguage promptLanguage = language == null ? SupportedLanguage.VI : language;
        try (var budget = AiExecutionBudget.open(AiExecutionBudget.LLM_REQUEST_TIMEOUT, 6)) {
            return generateWithinBudget(messages, promptLanguage, systemPrompt, explicitTools);
        }
    }

    private LlmResponse generateWithinBudget(
            List<AiMessage> messages,
            SupportedLanguage promptLanguage,
            String systemPrompt,
            List<Map<String, Object>> explicitTools
    ) {
        try {
            log.info("Attempting primary CLI Proxy model: {}", defaultModel);
            return callModel(messages, defaultModel, reasoningEffort, promptLanguage, systemPrompt, explicitTools, false);
        } catch (Exception ex) {
            if (ex instanceof CliProxyException cpe && !cpe.isRetryableOnFallback()) {
                throw cpe;
            }
            if (fallbackModel == null || fallbackModel.isBlank() || fallbackModel.equals(defaultModel)) {
                throw ex instanceof CliProxyException cpe ? cpe
                        : new CliProxyException("CLI Proxy primary model failed", ex);
            }
            if (!AiExecutionBudget.hasTimeFor(Duration.ofMillis(10))) return partial(promptLanguage);
            log.warn("CLI Proxy primary model {} failed ({}). Attempting secondary model {}",
                    defaultModel, ex.getClass().getSimpleName(), fallbackModel);
            try {
                return callModel(messages, fallbackModel, fallbackReasoningEffort, promptLanguage, systemPrompt, explicitTools, true);
            } catch (Exception fallbackEx) {
                if (!AiExecutionBudget.hasTimeFor(Duration.ofMillis(10))) return partial(promptLanguage);
                log.error("CLI Proxy secondary model {} also failed: {}", fallbackModel, fallbackEx.getClass().getSimpleName());
                throw new CliProxyException(
                        "Both models on CLI Proxy failed. Primary [" + defaultModel
                                + "], Secondary [" + fallbackModel + "]"
                );
            }
        }
    }

    private LlmResponse callModel(
            List<AiMessage> messages,
            String model,
            String effort,
            SupportedLanguage language,
            String systemPrompt,
            List<Map<String, Object>> explicitTools,
            boolean fallback
    ) {
        if (!AiExecutionBudget.hasTimeFor(Duration.ofMillis(10))) return partial(language);
        if (model == null || model.isBlank()) {
            throw new CliProxyException("CLI Proxy model is not configured");
        }
        List<CliProxyDto.Message> chatMessages = new ArrayList<>();
        chatMessages.add(new CliProxyDto.Message("system",
                systemPrompt == null ? systemPromptBuilder.buildBasePrompt(language) : systemPrompt));

        if (messages != null) {
            for (AiMessage m : messages) {
                String role = m.getRole() != null ? m.getRole().name().toLowerCase() : "user";
                String content = m.getContent();

                if ("assistant".equals(role) && m.getToolCalls() != null) {
                    try {
                        List<ToolCall> tcs = OBJECT_MAPPER.readValue(m.getToolCalls(), new TypeReference<>() {});
                        List<CliProxyDto.ToolCallDto> dtos = tcs.stream()
                                .map(tc -> new CliProxyDto.ToolCallDto(
                                        tc.getId(),
                                        "function",
                                        new CliProxyDto.FunctionDto(tc.getName(), tc.getArguments())
                                ))
                                .toList();
                        chatMessages.add(new CliProxyDto.Message(role, content, dtos, null));
                    } catch (Exception e) {
                        chatMessages.add(new CliProxyDto.Message(role, content));
                    }
                } else if ("tool".equals(role)) {
                    chatMessages.add(new CliProxyDto.Message(role, content, null, m.getToolCalls()));
                } else {
                    chatMessages.add(new CliProxyDto.Message(role, content));
                }
            }
        }

        List<Map<String, Object>> sourceDefs = explicitTools != null
                ? explicitTools
                : (systemPrompt == null && aiToolRegistry != null && aiToolRegistry.getToolDefinitions() != null
                        ? aiToolRegistry.getToolDefinitions()
                        : List.of());
        List<Map<String, Object>> tools = sourceDefs.stream()
                .map(t -> {
                    Map<String, Object> toolMap = new LinkedHashMap<>();
                    toolMap.put("type", "function");
                    toolMap.put("function", t);
                    return Collections.unmodifiableMap(toolMap);
                })
                .toList();

        CliProxyDto.ChatRequest request = new CliProxyDto.ChatRequest(
                model,
                chatMessages,
                tools.isEmpty() ? null : tools,
                effort, maxOutputTokens
        );

        final CliProxyContextWindow.Prepared prepared;
        try {
            prepared = contextWindow.prepare(request);
        } catch (CliProxyContextWindow.InputLimitException exception) {
            int recoveryOutput = Math.min(8192, Math.max(64, request.max_tokens() / 4));
            if (!model.toLowerCase(Locale.ROOT).startsWith("gemini-") && recoveryOutput < request.max_tokens()) {
                var recovery = new CliProxyDto.ChatRequest(model, request.messages(), request.tools(), effort, recoveryOutput);
                return callPreparedModel(contextWindow.prepare(recovery), model, language, fallback);
            }
            throw exception;
        }
        return callPreparedModel(prepared, model, language, fallback);
    }

    private LlmResponse callPreparedModel(
            CliProxyContextWindow.Prepared prepared,
            String model,
            SupportedLanguage language,
            boolean fallback
    ) {
        if (!AiExecutionBudget.hasTimeFor(Duration.ofMillis(10))) return partial(language);
        long startedNs = System.nanoTime();
        String telemetryRoute = prepared.request().tools() != null && !prepared.request().tools().isEmpty()
                ? "llm_tools" : "llm_text";

        try {
            CliProxyDto.ChatResponse response = HttpRequestDeadline.execute(AiExecutionBudget.LLM_REQUEST_TIMEOUT, () -> restClient.post()
                    .uri("/chat/completions")
                    .header("Authorization", "Bearer " + apiKey)
                    .body(prepared.request())
                    .retrieve()
                    .body(CliProxyDto.ChatResponse.class));
            long latencyMs = Math.max(0L, TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startedNs));

            if (response == null || response.choices() == null || response.choices().isEmpty()) {
                recordUsageAndTelemetry(telemetryRoute, model, fallback, "ERROR", latencyMs, null, "EMPTY_CHOICES");
                throw new CliProxyException("CLI Proxy returned empty choices for model " + model);
            }

            CliProxyDto.Usage usage = response.usage();
            var choice = response.choices().get(0);
            if ("length".equals(choice.finish_reason())) {
                recordUsageAndTelemetry(telemetryRoute, model, fallback, "PARTIAL", latencyMs, usage, "LENGTH");
                return partial(language);
            }
            recordUsageAndTelemetry(telemetryRoute, model, fallback, fallback ? "FALLBACK" : "SUCCESS", latencyMs, usage, null);
            CliProxyDto.Message msg = choice.message();
            LlmResponse llmResponse = new LlmResponse();
            llmResponse.setContent(msg.content());
            if (apiKey != null && apiKey.length() >= 4) {
                llmResponse.setKeyMasked("..." + apiKey.substring(apiKey.length() - 4));
            } else {
                llmResponse.setKeyMasked("cliproxy");
            }

            if (msg.tool_calls() != null && !msg.tool_calls().isEmpty()) {
                List<ToolCall> toolCalls = msg.tool_calls().stream()
                        .map(tc -> new ToolCall(tc.id(), tc.function().name(), tc.function().arguments()))
                        .toList();
                llmResponse.setToolCalls(toolCalls);
            } else if (msg.content() != null && HARMONY_MARKER.matcher(msg.content()).find()) {
                Set<String> allowedTools = extractAllowedToolNames(prepared.request().tools());
                List<ToolCall> recovered = parseHarmonyToolCalls(msg.content(), allowedTools);
                if (!recovered.isEmpty()) {
                    log.info("Recovered {} Harmony-formatted tool call(s) from model {}", recovered.size(), model);
                    llmResponse.setToolCalls(recovered);
                    llmResponse.setContent(null);
                } else {
                    log.warn("Stripped leaked Harmony markup from model {} response", model);
                    String clean = stripHarmonyMarkup(msg.content());
                    llmResponse.setContent(clean.isBlank() ? null : clean);
                }
            }

            return llmResponse;
        } catch (ResourceAccessException ex) {
            long latencyMs = Math.max(0L, TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startedNs));
            recordUsageAndTelemetry(telemetryRoute, model, fallback, "ERROR", latencyMs, null, "TIMEOUT");
            log.warn("CLI Proxy request timed out within shared request budget for model {}", model);
            throw new CliProxyException("CLI Proxy timeout for model " + model);
        } catch (RestClientResponseException ex) {
            long latencyMs = Math.max(0L, TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startedNs));
            int code = ex.getStatusCode().value();
            boolean retryable = !(code == 400 || code == 401 || code == 403 || code == 422);
            recordUsageAndTelemetry(telemetryRoute, model, fallback, "ERROR", latencyMs, null, "HTTP_" + code);
            log.warn("CLI Proxy API returned HTTP {} for model {}", code, model);
            throw new CliProxyException("CLI Proxy HTTP " + code + " for model " + model, retryable);
        }
    }

    private void recordUsageAndTelemetry(
            String route,
            String model,
            boolean fallback,
            String status,
            long latencyMs,
            CliProxyDto.Usage usage,
            String errorCode
    ) {
        int promptTokens = usage != null && usage.prompt_tokens() != null ? usage.prompt_tokens() : 0;
        int completionTokens = usage != null && usage.completion_tokens() != null ? usage.completion_tokens() : 0;
        int totalTokens = usage != null && usage.total_tokens() != null
                ? usage.total_tokens() : (promptTokens + completionTokens);
        log.info("AI_LLM_USAGE model={} fallback={} status={} promptTokens={} completionTokens={} totalTokens={} latencyMs={}",
                model, fallback, status, promptTokens, completionTokens, totalTokens, latencyMs);
        if (telemetryTracker != null) {
            telemetryTracker.record(route, "llm", model, status, latencyMs,
                    promptTokens, completionTokens, totalTokens, errorCode);
        }
    }

    private static Set<String> extractAllowedToolNames(List<Map<String, Object>> tools) {
        if (tools == null || tools.isEmpty()) return Set.of();
        return tools.stream()
                .map(t -> t.get("function"))
                .filter(Map.class::isInstance)
                .map(fn -> ((Map<?, ?>) fn).get("name"))
                .filter(String.class::isInstance)
                .map(String.class::cast)
                .collect(Collectors.toSet());
    }

    private static List<ToolCall> parseHarmonyToolCalls(String content, Set<String> allowedTools) {
        if (content == null || allowedTools.isEmpty()) return List.of();
        List<ToolCall> calls = new ArrayList<>();
        Matcher matcher = HARMONY_TOOL_CALL.matcher(content);
        while (matcher.find()) {
            String name = matcher.group(1);
            String args = matcher.group(2);
            if (allowedTools.contains(name)) {
                calls.add(new ToolCall("harmony-" + UUID.randomUUID().toString().substring(0, 8), name, args));
            }
        }
        return calls;
    }

    private static String stripHarmonyMarkup(String content) {
        if (content == null) return "";
        int idx = content.indexOf("<|");
        return idx >= 0 ? content.substring(0, idx).trim() : content.trim();
    }

    private LlmResponse partial(SupportedLanguage language) {
        LlmResponse response = new LlmResponse();
        response.setContent(localizedMessages.get("ai.timeout", language));
        response.setResponseStatus("PARTIAL");
        return response;
    }
}
