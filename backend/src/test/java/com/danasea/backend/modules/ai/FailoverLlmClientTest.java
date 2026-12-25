package com.danasea.backend.modules.ai;

import com.danasea.backend.modules.ai.domain.models.AiMessage;
import com.danasea.backend.modules.ai.domain.models.AiMessageRole;
import com.danasea.backend.modules.ai.domain.models.LlmResponse;
import com.danasea.backend.modules.ai.infrastructure.cliproxy.CliProxyException;
import com.danasea.backend.modules.ai.infrastructure.cliproxy.CliProxyLlmClient;
import com.danasea.backend.modules.ai.infrastructure.cliproxy.configs.CliProxyProperties;
import com.danasea.backend.modules.ai.infrastructure.router.FailoverLlmClient;
import com.danasea.backend.shared.i18n.SupportedLanguage;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@DisplayName("LLM gateway routing tests")
public class FailoverLlmClientTest {

    @Mock
    private CliProxyLlmClient cliProxyLlmClient;

    private CliProxyProperties enabledProperties;
    private CliProxyProperties disabledProperties;

    @BeforeEach
    void setUp() {
        enabledProperties = new CliProxyProperties(
                true,
                "http://localhost:8318/v1",
                "sk-cliproxy-test",
                "gemini-3.5-flash",
                "openai/gpt-oss-120b"
        );
        disabledProperties = new CliProxyProperties(
                false,
                "http://localhost:8318/v1",
                "sk-cliproxy-test",
                "gemini-3.5-flash",
                "openai/gpt-oss-120b"
        );
    }

    @Test
    @DisplayName("Tier 1/2 Success: CLI Proxy succeeds")
    void testCliProxySuccess() {
        FailoverLlmClient client = new FailoverLlmClient(cliProxyLlmClient, enabledProperties);

        LlmResponse cliResponse = new LlmResponse();
        cliResponse.setContent("Phản hồi từ Gemini trên CLI Proxy");
        cliResponse.setKeyMasked("cliproxy");

        when(cliProxyLlmClient.generateResponse(any(), eq(SupportedLanguage.VI))).thenReturn(cliResponse);

        AiMessage msg = new AiMessage();
        msg.setRole(AiMessageRole.USER);
        msg.setContent("Xin chào");

        LlmResponse result = client.generateResponse(List.of(msg), SupportedLanguage.VI);

        assertNotNull(result);
        assertEquals("Phản hồi từ Gemini trên CLI Proxy", result.getContent());
        assertEquals("cliproxy", result.getKeyMasked());
        verify(cliProxyLlmClient, times(1)).generateResponse(any(), eq(SupportedLanguage.VI));
    }

    @Test
    @DisplayName("CLI Proxy failure must not send user data directly to another provider")
    void testCliProxyFails_DoesNotBypassGateway() {
        FailoverLlmClient client = new FailoverLlmClient(cliProxyLlmClient, enabledProperties);

        when(cliProxyLlmClient.generateResponse(any(), eq(SupportedLanguage.VI)))
                .thenThrow(new CliProxyException("Connection refused to CLI Proxy"));

        AiMessage msg = new AiMessage();
        msg.setRole(AiMessageRole.USER);
        msg.setContent("Xin chào");

        assertThrows(CliProxyException.class,
                () -> client.generateResponse(List.of(msg), SupportedLanguage.VI));
        verify(cliProxyLlmClient, times(1)).generateResponse(any(), eq(SupportedLanguage.VI));
    }

    @Test
    void emptyProxyResponseMustNotBypassGateway() {
        FailoverLlmClient client = new FailoverLlmClient(cliProxyLlmClient, enabledProperties);
        when(cliProxyLlmClient.generateResponse(any(), any())).thenReturn(new LlmResponse());
        assertThrows(CliProxyException.class, () -> client.generateResponse(List.of()));
    }

    @Test
    @DisplayName("Disabled gateway rejects requests without another provider")
    void disabledGatewayRejectsRequests() {
        FailoverLlmClient client = new FailoverLlmClient(cliProxyLlmClient, disabledProperties);
        assertThrows(CliProxyException.class, () -> client.generateResponse(List.of()));
        verifyNoInteractions(cliProxyLlmClient);
    }

    @Test
    @DisplayName("generateWithTools forwards tool definitions to CLI Proxy instead of stripping via generateText")
    void generateWithToolsForwardsToolDefinitionsToCliProxy() {
        FailoverLlmClient client = new FailoverLlmClient(cliProxyLlmClient, enabledProperties);
        LlmResponse cliResponse = new LlmResponse();
        cliResponse.setContent("Tool result");
        List<Map<String, Object>> toolDefs = List.of(Map.of("name", "admin_platform_dashboard"));

        when(cliProxyLlmClient.generateWithTools(any(), eq(SupportedLanguage.VI), eq("system-prompt"), eq(toolDefs)))
                .thenReturn(cliResponse);

        AiMessage msg = new AiMessage();
        msg.setRole(AiMessageRole.USER);
        msg.setContent("Tổng quan hệ thống");

        LlmResponse result = client.generateWithTools(List.of(msg), SupportedLanguage.VI, "system-prompt", toolDefs);

        assertNotNull(result);
        assertEquals("Tool result", result.getContent());
        verify(cliProxyLlmClient, times(1))
                .generateWithTools(any(), eq(SupportedLanguage.VI), eq("system-prompt"), eq(toolDefs));
        verify(cliProxyLlmClient, never()).generateText(any(), any(), any());
    }
}
