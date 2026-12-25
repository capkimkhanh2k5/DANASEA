package com.danasea.backend.modules.ai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import com.danasea.backend.modules.ai.application.usecases.GetAdminAiMonitorUseCase;
import com.danasea.backend.modules.ai.infrastructure.observability.AiTelemetryTracker;
import com.danasea.backend.modules.ai.infrastructure.persistence.entities.AssistantAuditLogJpaEntity;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAssistantAuditLogRepository;
import com.danasea.backend.modules.ai.infrastructure.quyet.AiExecutionBudgetFilter;
import com.danasea.backend.modules.ai.infrastructure.quyet.AiExecutionBudgetProperties;
import com.danasea.backend.security.authorization.BaseSecurityIntegrationTest;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.servlet.FilterChain;
import jakarta.servlet.http.HttpServletResponse;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

@AutoConfigureMockMvc
@Transactional
class AdminAiMonitorControllerTest extends BaseSecurityIntegrationTest {

    @Autowired private MockMvc mvc;
    @Autowired private AiTelemetryTracker telemetryTracker;
    @Autowired private JpaAssistantAuditLogRepository auditLogRepository;
    @Autowired private GetAdminAiMonitorUseCase monitorUseCase;
    @Autowired private JdbcTemplate jdbc;

    private UUID adminId;
    private UUID customerId;
    private UUID vendorId;

    @BeforeEach
    void setUp() {
        adminId = account("ADMIN");
        customerId = account("CUSTOMER");
        vendorId = account("VENDOR");
        monitorUseCase.clearCaches();
    }

    private UUID account(String role) {
        UUID id = UUID.randomUUID();
        jdbc.update(
                "insert into users(id,email,role,full_name,is_email_verified,is_locked,created_at,updated_at) values(?,?,?,?,true,false,now(),now())",
                id, id + "@example.test", role, "Monitor test account");
        return id;
    }

    @Test
    void enforcesAdminAuthorizationAcrossOverviewEventsAndProbe() throws Exception {
        mvc.perform(get("/api/admin/ai/monitor/overview"))
                .andExpect(status().isUnauthorized());
        mvc.perform(get("/api/admin/ai/monitor/overview").with(user(customerId.toString()).roles("CUSTOMER")))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/admin/ai/monitor/events").with(user(vendorId.toString()).roles("VENDOR")))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/admin/ai/monitor/probe").with(user(customerId.toString()).roles("CUSTOMER")))
                .andExpect(status().isForbidden());

        mvc.perform(get("/api/admin/ai/monitor/overview").with(user(adminId.toString()).roles("ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.window").value("7d"))
                .andExpect(jsonPath("$.cliProxy").exists())
                .andExpect(jsonPath("$.quyet").exists())
                .andExpect(jsonPath("$.rag").exists())
                .andExpect(jsonPath("$.resources").exists())
                .andExpect(jsonPath("$.kpi").exists())
                .andExpect(jsonPath("$.timeseries.length()").value(7))
                .andExpect(jsonPath("$.timeseries[0].blockedOrBusy").isNumber())
                .andExpect(jsonPath("$.timeseries[0].avgLatencyMs").isNumber())
                .andExpect(jsonPath("$.timeseries[0].p50LatencyMs").isNumber())
                .andExpect(jsonPath("$.timeseries[0].p95LatencyMs").isNumber())
                .andExpect(jsonPath("$.timeseries[0].successRate").isNumber());

        mvc.perform(get("/api/admin/ai/monitor/overview?window=30d").with(user(adminId.toString()).roles("ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.window").value("30d"))
                .andExpect(jsonPath("$.timeseries.length()").value(30));

        mvc.perform(get("/api/admin/ai/monitor/overview?window=12m").with(user(adminId.toString()).roles("ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.window").value("12m"))
                .andExpect(jsonPath("$.timeseries.length()").value(12));
    }

    @Test
    void exposesTechnicalTelemetryWithoutPiiOrRawAuditPayloadsAndCachesProbeCooldown() throws Exception {
        telemetryTracker.record("assistant_chat", "llm", "gemini-3.5-flash-lite", "SUCCESS", 85L, 50, 25, 75, null);

        UUID convId = UUID.randomUUID();
        jdbc.update("insert into ai_conversations(id,locale,started_at,created_at,updated_at) values (?,'vi',now(),now(),now())",
                convId);
        auditLogRepository.save(AssistantAuditLogJpaEntity.builder()
                .conversationId(convId)
                .userId(customerId)
                .toolName("chat")
                .keyMasked("key-***1")
                .requestPayload("CCCD 048095012345 SĐT 0905123456 email khachhang.secret@gmail.com")
                .responsePayload("Noi dung nhay cam khachhang.secret@gmail.com")
                .executedAt(OffsetDateTime.now())
                .build());

        var overviewRes = mvc.perform(get("/api/admin/ai/monitor/overview?window=24h")
                        .with(user(adminId.toString()).roles("ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.kpi.windowRequests").isNumber())
                .andReturn();
        String overviewBody = overviewRes.getResponse().getContentAsString();
        assertThat(overviewBody).doesNotContain("sk-cliproxy");
        assertThat(overviewBody).doesNotContain("048095012345");
        assertThat(overviewBody).doesNotContain("khachhang.secret@gmail.com");

        var eventsRes = mvc.perform(get("/api/admin/ai/monitor/events?limit=50")
                        .with(user(adminId.toString()).roles("ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.events").isArray())
                .andReturn();
        String eventsBody = eventsRes.getResponse().getContentAsString();
        assertThat(eventsBody).contains("assistant_chat");
        assertThat(eventsBody).contains("LOGGED");
        assertThat(eventsBody).doesNotContain("048095012345");
        assertThat(eventsBody).doesNotContain("0905123456");
        assertThat(eventsBody).doesNotContain("khachhang.secret@gmail.com");
        assertThat(eventsBody).doesNotContain("requestPayload");
        assertThat(eventsBody).doesNotContain("responsePayload");

        mvc.perform(post("/api/admin/ai/monitor/probe").with(user(adminId.toString()).roles("ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.cached").value(false))
                .andExpect(jsonPath("$.cliProxy").exists())
                .andExpect(jsonPath("$.quyet").exists())
                .andExpect(jsonPath("$.rag").exists());

        mvc.perform(post("/api/admin/ai/monitor/probe").with(user(adminId.toString()).roles("ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.cached").value(true));
    }

    @Test
    void monitorEndpointsRemainAccessibleWhenInferenceSemaphoreIsExhausted() throws Exception {
        AiExecutionBudgetProperties props = new AiExecutionBudgetProperties(
                Duration.ofSeconds(10), Duration.ofSeconds(20), Duration.ofSeconds(30), 1, 6);
        var beans = new StaticListableBeanFactory();
        beans.addBean("mapper", new JsonMapper());
        beans.addBean("messages", LocalizedMessageService.standalone());
        AiExecutionBudgetFilter filter = new AiExecutionBudgetFilter(
                beans.getBeanProvider(MeterRegistry.class),
                beans.getBeanProvider(ObjectMapper.class),
                beans.getBeanProvider(LocalizedMessageService.class),
                props);

        // Hold the only semaphore permit from a busy inference turn and confirm /monitor still passes while /chat gets 429
        FilterChain saturatedChain = (req, res) -> {
            MockHttpServletResponse monitorRes = new MockHttpServletResponse();
            filter.doFilter(new MockHttpServletRequest("GET", "/api/admin/ai/monitor/overview"), monitorRes,
                    (r, s) -> ((HttpServletResponse) s).setStatus(200));
            assertThat(monitorRes.getStatus()).isEqualTo(200);

            MockHttpServletResponse chatRes = new MockHttpServletResponse();
            filter.doFilter(new MockHttpServletRequest("POST", "/api/assistant/chat"), chatRes, (r, s) -> {});
            assertThat(chatRes.getStatus()).isEqualTo(429);
        };
        filter.doFilter(new MockHttpServletRequest("POST", "/api/assistant/chat"), new MockHttpServletResponse(), saturatedChain);
    }
}
