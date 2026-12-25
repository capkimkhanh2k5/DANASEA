package com.danasea.backend.modules.ai.infrastructure.persistence;

import com.danasea.backend.modules.ai.application.ports.AiExtendedInsightStorePort.CopilotMessage;
import com.danasea.backend.modules.ai.infrastructure.persistence.entities.AiCopilotMessageJpaEntity;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiCopilotConversationRepository;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiCopilotMessageRepository;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiDisputeSummaryRepository;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiMarineBriefingRepository;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiVendorInsightRepository;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.data.domain.PageRequest;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class PostgresAiExtendedInsightStoreAdapterTest {

    @Test
    void listRecentCopilotMessagesQueriesDescPageAndReversesToChronologicalOrder() {
        var convRepo = mock(JpaAiCopilotConversationRepository.class);
        var msgRepo = mock(JpaAiCopilotMessageRepository.class);
        var adapter = new PostgresAiExtendedInsightStoreAdapter(
                convRepo,
                msgRepo,
                mock(JpaAiVendorInsightRepository.class),
                mock(JpaAiDisputeSummaryRepository.class),
                mock(JpaAiMarineBriefingRepository.class));

        UUID convId = UUID.randomUUID();
        AiCopilotMessageJpaEntity older = message(convId, "USER", "older question", OffsetDateTime.now().minusMinutes(2));
        AiCopilotMessageJpaEntity newer = message(convId, "ASSISTANT", "newer reply", OffsetDateTime.now().minusMinutes(1));
        when(msgRepo.findByConversationIdOrderByCreatedAtDesc(eq(convId), any(PageRequest.class)))
                .thenReturn(List.of(newer, older));

        List<CopilotMessage> recent = adapter.listRecentCopilotMessages(convId, 20);

        ArgumentCaptor<PageRequest> pageCaptor = ArgumentCaptor.forClass(PageRequest.class);
        verify(msgRepo).findByConversationIdOrderByCreatedAtDesc(eq(convId), pageCaptor.capture());
        assertThat(pageCaptor.getValue().getPageNumber()).isZero();
        assertThat(pageCaptor.getValue().getPageSize()).isEqualTo(20);
        assertThat(recent).extracting(CopilotMessage::content)
                .containsExactly("older question", "newer reply");

        adapter.listRecentCopilotMessages(convId, 500);
        verify(msgRepo).findByConversationIdOrderByCreatedAtDesc(convId, PageRequest.of(0, 50));
    }

    private static AiCopilotMessageJpaEntity message(UUID convId, String role, String content, OffsetDateTime createdAt) {
        AiCopilotMessageJpaEntity entity = new AiCopilotMessageJpaEntity();
        entity.setId(UUID.randomUUID());
        entity.setConversationId(convId);
        entity.setRole(role);
        entity.setContent(content);
        entity.setCreatedAt(createdAt);
        return entity;
    }
}
