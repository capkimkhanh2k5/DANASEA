package com.danasea.backend.modules.ai;

import com.danasea.backend.modules.ai.application.ports.RateLimiterPort;
import com.danasea.backend.modules.ai.application.usecases.ChatUseCase;
import com.danasea.backend.modules.ai.application.usecases.ConfirmBookingUseCase;
import com.danasea.backend.modules.ai.domain.TrustTier;
import com.danasea.backend.modules.ai.domain.models.LlmResponse;
import com.danasea.backend.modules.ai.domain.services.AssistantAuditLogService;
import com.danasea.backend.modules.ai.domain.services.ChatHistoryService;
import com.danasea.backend.modules.ai.infrastructure.persistence.entities.AiConversationJpaEntity;
import com.danasea.backend.modules.ai.presentation.controllers.AssistantController;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.context.i18n.LocaleContextHolder;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;

import java.util.Locale;
import com.danasea.backend.modules.ai.presentation.dtos.ChatRequest;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class AssistantControllerLocaleTest {

    @Mock private ChatHistoryService chatHistoryService;
    @Mock private ChatUseCase chatUseCase;
    @Mock private ConfirmBookingUseCase confirmBookingUseCase;
    @Mock private AssistantAuditLogService auditLogService;
    @Mock private RateLimiterPort rateLimiter;

    @AfterEach
    void resetLocale() {
        LocaleContextHolder.resetLocaleContext();
    }

    @Test
    void chat_allowsSwitchingLocaleMidConversationAndResolvesTurnLanguageFromMessage() {
        UUID conversationId = UUID.randomUUID();
        AiConversationJpaEntity conversation = new AiConversationJpaEntity();
        conversation.setId(conversationId);
        conversation.setLocale("vi");
        when(rateLimiter.isAllowed(null, "127.0.0.1", TrustTier.UNVERIFIED)).thenReturn(true);
        when(chatHistoryService.getOrCreateConversationWithGuestAuth(eq(conversationId), eq(null), any(), any()))
                .thenReturn(new ChatHistoryService.GuestConversationResult(conversation, null, false));

        LlmResponse enResponse = new LlmResponse();
        enResponse.setContent("Hello! How can I help?");
        when(chatUseCase.processMessage(eq(conversationId), eq("Hello"), eq(SupportedLanguage.EN), any(), any(), any()))
                .thenReturn(enResponse);

        LlmResponse viResponse = new LlmResponse();
        viResponse.setContent("Chính sách hoàn tiền như sau...");
        when(chatUseCase.processMessage(eq(conversationId), eq("Chính sách hoàn tiền thế nào?"),
                eq(SupportedLanguage.VI), any(), any(), any()))
                .thenReturn(viResponse);

        LocaleContextHolder.setLocale(Locale.ENGLISH);

        AssistantController controller = new AssistantController(
                chatHistoryService,
                chatUseCase,
                confirmBookingUseCase,
                auditLogService,
                rateLimiter,
                LocalizedMessageService.standalone());
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRemoteAddr("127.0.0.1");

        var firstReply = controller.chat(new ChatRequest(conversationId, "Hello"), request);
        assertEquals(HttpStatus.OK, firstReply.getStatusCode());
        verify(chatUseCase).processMessage(conversationId, "Hello", SupportedLanguage.EN, null, null, null);

        var secondReply = controller.chat(new ChatRequest(conversationId, "Chính sách hoàn tiền thế nào?"), request);
        assertEquals(HttpStatus.OK, secondReply.getStatusCode());
        verify(chatUseCase).processMessage(
                conversationId, "Chính sách hoàn tiền thế nào?", SupportedLanguage.VI, null, null, null);
    }
}
