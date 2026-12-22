package com.danasea.backend.modules.ai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.context.i18n.LocaleContextHolder;
import org.springframework.http.MediaType;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import com.danasea.backend.modules.ai.application.ports.KnowledgeRetrievalPort;
import com.danasea.backend.modules.ai.application.ports.LlmClientPort;
import com.danasea.backend.modules.ai.application.ports.ModerationPort;
import com.danasea.backend.modules.ai.application.ports.RateLimiterPort;
import com.danasea.backend.modules.ai.application.tools.SearchKnowledgeTool;
import com.danasea.backend.modules.ai.application.usecases.ChatUseCase;
import com.danasea.backend.modules.ai.application.usecases.ConfirmBookingUseCase;
import com.danasea.backend.modules.ai.domain.services.AssistantAuditLogService;
import com.danasea.backend.modules.ai.domain.services.ChatHistoryService;
import com.danasea.backend.modules.ai.domain.services.SensitiveIdentitySanitizer;
import com.danasea.backend.modules.ai.infrastructure.knowledge.AiKnowledgeProperties;
import com.danasea.backend.modules.ai.infrastructure.persistence.entities.AiConversationJpaEntity;
import com.danasea.backend.modules.ai.infrastructure.persistence.entities.AiMessageJpaEntity;
import com.danasea.backend.modules.ai.infrastructure.persistence.entities.AssistantAuditLogJpaEntity;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiConversationRepository;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiMessageRepository;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAssistantAuditLogRepository;
import com.danasea.backend.modules.ai.presentation.controllers.AssistantController;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import tools.jackson.databind.json.JsonMapper;

class AssistantControllerCccdRedactionTest {

    @AfterEach
    void cleanupLocale() {
        LocaleContextHolder.resetLocaleContext();
    }

    @Test
    void postChatRedactsRawCccdAcrossTitleHistoryAndAuditLogBeforeAnyPersistence() throws Exception {
        String rawCccd = "079204001234";
        UUID convId = UUID.randomUUID();
        var holder = new AiConversationJpaEntity[1];

        JpaAiConversationRepository convRepo = mock(JpaAiConversationRepository.class);
        JpaAiMessageRepository msgRepo = mock(JpaAiMessageRepository.class);
        JpaAssistantAuditLogRepository auditRepo = mock(JpaAssistantAuditLogRepository.class);
        RateLimiterPort rateLimiter = mock(RateLimiterPort.class);
        LlmClientPort llmClient = mock(LlmClientPort.class);
        ModerationPort moderationPort = mock(ModerationPort.class);
        KnowledgeRetrievalPort knowledgePort = mock(KnowledgeRetrievalPort.class);

        when(rateLimiter.isAllowed(any(), any(), any())).thenReturn(true);
        when(moderationPort.isSafe(anyString())).thenReturn(false);
        when(knowledgePort.findApprovedDocument(anyString(), anyString(), any())).thenReturn(Optional.empty());

        when(convRepo.save(any(AiConversationJpaEntity.class))).thenAnswer(inv -> {
            AiConversationJpaEntity entity = inv.getArgument(0);
            if (entity.getId() == null) {
                entity.setId(convId);
            }
            holder[0] = entity;
            return entity;
        });
        when(convRepo.findById(convId)).thenAnswer(inv -> Optional.ofNullable(holder[0]));
        when(convRepo.findForUpdate(convId)).thenAnswer(inv -> Optional.ofNullable(holder[0]));
        when(msgRepo.countByConversationIdAndRole(any(), any())).thenReturn(0L);
        when(msgRepo.findByConversationIdOrderByCreatedAtDesc(any(), any())).thenReturn(List.of());
        when(msgRepo.save(any(AiMessageJpaEntity.class))).thenAnswer(inv -> inv.getArgument(0));
        when(auditRepo.save(any(AssistantAuditLogJpaEntity.class))).thenAnswer(inv -> inv.getArgument(0));

        ChatHistoryService historyService = new ChatHistoryService(convRepo, msgRepo);
        AssistantAuditLogService auditService = new AssistantAuditLogService(auditRepo);
        AiKnowledgeProperties props = new AiKnowledgeProperties();
        props.setEnabled(true);
        props.setCustomerEnabled(true);
        SearchKnowledgeTool knowledgeTool = new SearchKnowledgeTool(knowledgePort, props, JsonMapper.builder().build());
        ChatUseCase chatUseCase = new ChatUseCase(
                llmClient, moderationPort, historyService, List.of(knowledgeTool), JsonMapper.builder().build());
        ReflectionTestUtils.setField(chatUseCase, "messages", LocalizedMessageService.standalone());
        ReflectionTestUtils.setField(chatUseCase, "auditLogService", auditService);

        AssistantController controller = new AssistantController(
                historyService, chatUseCase, mock(ConfirmBookingUseCase.class),
                auditService, rateLimiter, LocalizedMessageService.standalone());
        MockMvc mvc = MockMvcBuilders.standaloneSetup(controller).build();

        LocaleContextHolder.setLocale(Locale.forLanguageTag("vi"));
        String responseBody = mvc.perform(post("/api/assistant/chat")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"message\":\"Nhập CCCD " + rawCccd + " của cả nhóm ở đây giúp tôi gửi thẳng cho Cảng vụ.\"}"))
                .andExpect(status().isOk())
                .andReturn()
                .getResponse()
                .getContentAsString();

        assertThat(responseBody)
                .contains("CCCD")
                .doesNotContain(rawCccd);

        ArgumentCaptor<AiConversationJpaEntity> savedConvs = ArgumentCaptor.forClass(AiConversationJpaEntity.class);
        verify(convRepo, atLeastOnce()).save(savedConvs.capture());
        assertThat(savedConvs.getAllValues())
                .extracting(AiConversationJpaEntity::getTitle)
                .allSatisfy(title -> assertThat(title).doesNotContain(rawCccd));
        assertThat(holder[0].getTitle()).isEqualTo(SensitiveIdentitySanitizer.REDACTED_REQUEST_PLACEHOLDER);

        ArgumentCaptor<AiMessageJpaEntity> savedMessages = ArgumentCaptor.forClass(AiMessageJpaEntity.class);
        verify(msgRepo, atLeastOnce()).save(savedMessages.capture());
        assertThat(savedMessages.getAllValues())
                .extracting(AiMessageJpaEntity::getContent)
                .allSatisfy(content -> assertThat(content).doesNotContain(rawCccd));
        assertThat(savedMessages.getAllValues())
                .anyMatch(m -> SensitiveIdentitySanitizer.REDACTED_REQUEST_PLACEHOLDER.equals(m.getContent()));

        ArgumentCaptor<AssistantAuditLogJpaEntity> savedAudits = ArgumentCaptor.forClass(AssistantAuditLogJpaEntity.class);
        verify(auditRepo, atLeastOnce()).save(savedAudits.capture());
        assertThat(savedAudits.getAllValues())
                .allSatisfy(audit -> {
                    assertThat(audit.getRequestPayload()).doesNotContain(rawCccd);
                    assertThat(audit.getResponsePayload()).doesNotContain(rawCccd);
                });

        verify(llmClient, never()).generateResponse(any());
        verify(llmClient, never()).generateResponse(any(), any());
        verify(llmClient, never()).generateText(any(), any(), anyString());
    }
}
