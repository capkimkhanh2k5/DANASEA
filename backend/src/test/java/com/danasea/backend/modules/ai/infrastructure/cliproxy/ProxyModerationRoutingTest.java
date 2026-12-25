package com.danasea.backend.modules.ai.infrastructure.cliproxy;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.web.client.RestClient;

import com.danasea.backend.configs.properties.HttpClientProperties;
import com.danasea.backend.modules.ai.domain.exceptions.AiModerationUnavailableException;
import com.danasea.backend.modules.ai.infrastructure.cliproxy.configs.CliProxyProperties;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;

class ProxyModerationRoutingTest {
    @ParameterizedTest
    @ValueSource(ints = {429, 503})
    void unavailablePrimaryUsesFallbackWithoutSkippingModeration(int primaryStatus) throws Exception {
        ObjectMapper mapper = JsonMapper.builder().build();
        List<JsonNode> requests = new ArrayList<>();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v1/chat/completions", exchange -> {
            requests.add(mapper.readTree(exchange.getRequestBody()));
            boolean primary = requests.size() == 1;
            byte[] response = (primary ? "{}" : "{\"choices\":[{\"message\":{\"content\":\"BENIGN\"}}]}")
                    .getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(primary ? primaryStatus : 200, response.length);
            exchange.getResponseBody().write(response); exchange.close();
        });
        server.start();
        try {
            var client = new CliProxyModerationClient(RestClient.builder(), new CliProxyProperties(true,
                    "http://127.0.0.1:" + server.getAddress().getPort(), "gateway-key", "primary", "fallback"),
                    new HttpClientProperties(Duration.ofSeconds(2), Duration.ofSeconds(2)), mapper);
            assertThat(client.isSafe("Tôi muốn tìm tour kayak")).isTrue();
            assertThat(requests).hasSize(2);
            assertThat(requests.get(0).path("model").asText()).isEqualTo("primary");
            assertThat(requests.get(0).path("reasoning_effort").asText()).isEqualTo("low");
            assertThat(requests.get(1).path("model").asText()).isEqualTo("fallback");
            assertThat(requests.get(1).path("reasoning_effort").asText()).isEqualTo("high");
            assertThat(requests.get(1).path("messages")).isEqualTo(requests.get(0).path("messages"));
        } finally {
            server.stop(0);
        }
    }

    @Test
    void fallbackModerationUsesConfiguredFallbackReasoningEffort() throws Exception {
        ObjectMapper mapper = JsonMapper.builder().build();
        List<JsonNode> requests = new ArrayList<>();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v1/chat/completions", exchange -> {
            requests.add(mapper.readTree(exchange.getRequestBody()));
            boolean primary = requests.size() == 1;
            byte[] response = (primary ? "{}" : "{\"choices\":[{\"message\":{\"content\":\"BENIGN\"}}]}")
                    .getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(primary ? 503 : 200, response.length);
            exchange.getResponseBody().write(response);
            exchange.close();
        });
        server.start();
        try {
            var props = new CliProxyProperties(
                    true, "http://127.0.0.1:" + server.getAddress().getPort(), "gateway-key",
                    "primary", "fallback", 65536, 1048576, 131072, 8192, "high", "");
            var client = new CliProxyModerationClient(
                    RestClient.builder(),
                    props,
                    new HttpClientProperties(Duration.ofSeconds(2), Duration.ofSeconds(2)),
                    mapper);
            assertThat(client.isSafe("Tôi muốn tìm tour kayak")).isTrue();
            assertThat(requests).hasSize(2);
            assertThat(requests.get(0).path("reasoning_effort").asText()).isEqualTo("low");
            assertThat(requests.get(1).has("reasoning_effort")).isFalse();
        } finally {
            server.stop(0);
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"BENIGN", "MALICIOUS", "BENIGN with extra text", "SAFE", "benign", "0.05", "UNSAFE", ""})
    void moderationUsesOnlyGatewayAndRequiresExactClassification(String output) throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        AtomicReference<String> path = new AtomicReference<>();
        AtomicReference<String> authorization = new AtomicReference<>();
        AtomicReference<String> body = new AtomicReference<>();
        AtomicInteger requestCount = new AtomicInteger();
        ObjectMapper mapper = JsonMapper.builder().build();
        server.createContext("/", exchange -> {
            requestCount.incrementAndGet();
            path.set(exchange.getRequestURI().getPath());
            authorization.set(exchange.getRequestHeaders().getFirst("Authorization"));
            body.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            byte[] response = mapper.writeValueAsBytes(Map.of("choices", List.of(
                    Map.of("message", Map.of("content", output)))));
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, response.length);
            exchange.getResponseBody().write(response);
            exchange.close();
        });
        server.start();
        String base = "http://127.0.0.1:" + server.getAddress().getPort();
        try {
            new ApplicationContextRunner()
                    .withBean(RestClient.Builder.class, RestClient::builder)
                    .withBean(CliProxyProperties.class, () -> new CliProxyProperties(true, base + "/v1", "gateway-key", "gateway-model", "fallback"))
                    .withBean(HttpClientProperties.class, () -> new HttpClientProperties(Duration.ofSeconds(2), Duration.ofSeconds(2)))
                    .withBean(ObjectMapper.class, () -> mapper)
                    .withBean(CliProxyModerationClient.class)
                    .run(context -> {
                        assertThat(context).hasNotFailed();
                        var client = context.getBean(CliProxyModerationClient.class);
                        String prompt = "Xin chào" + "a".repeat(2400);
                        if ("BENIGN".equals(output) || "MALICIOUS".equals(output)) {
                            assertThat(client.isSafe(prompt)).isEqualTo("BENIGN".equals(output));
                        } else {
                            assertThatThrownBy(() -> client.isSafe(prompt)).isInstanceOf(AiModerationUnavailableException.class);
                        }
                        assertThat(path.get()).isEqualTo("/v1/chat/completions");
                        assertThat(authorization.get()).isEqualTo("Bearer gateway-key");
                        assertThat(requestCount.get()).isEqualTo(1);
                        assertThat(body.get()).contains("gateway-model", "system", "BENIGN", "Xin chào",
                                "#ORD-", "#SUB-", "36-character UUIDs");
                        assertThat(mapper.readTree(body.get()).path("reasoning_effort").asText()).isEqualTo("low");
                        assertThat(mapper.readTree(body.get()).path("messages").path(1).path("content").asText()).hasSize(2000);
                    });
        } finally {
            server.stop(0);
        }
    }

    @ParameterizedTest
    @CsvSource({"401,denied", "429,limited", "503,unavailable", "200,not-json", "200,{}"})
    void transportOrMalformedResponseFailsClosed(int status, String payload) throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            exchange.getRequestBody().readAllBytes();
            byte[] response = payload.getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(status, response.length);
            exchange.getResponseBody().write(response);
            exchange.close();
        });
        server.start();
        try {
            var client = new CliProxyModerationClient(RestClient.builder(), new CliProxyProperties(true,
                    "http://127.0.0.1:" + server.getAddress().getPort(), "gateway-key", "model", "fallback"),
                    new HttpClientProperties(Duration.ofSeconds(2), Duration.ofSeconds(2)), JsonMapper.builder().build());
            assertThatThrownBy(() -> client.isSafe("ordinary input")).isInstanceOf(AiModerationUnavailableException.class);
        } finally {
            server.stop(0);
        }
    }

    @Test
    void disabledGatewayRejectsInputWithoutCallingTransport() {
        var client = new CliProxyModerationClient(RestClient.builder(), new CliProxyProperties(false,
                "http://127.0.0.1:1", "gateway-key", "model", "fallback"),
                new HttpClientProperties(Duration.ofMillis(50), Duration.ofMillis(50)), JsonMapper.builder().build());
        assertThatThrownBy(() -> client.isSafe("input")).isInstanceOf(AiModerationUnavailableException.class);
        assertThat(client.isSafe(null)).isTrue();
        assertThat(client.isSafe(" ")).isTrue();
    }
}
