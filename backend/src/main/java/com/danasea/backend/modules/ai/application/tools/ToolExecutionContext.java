package com.danasea.backend.modules.ai.application.tools;

import java.util.UUID;

import com.danasea.backend.modules.ai.domain.models.KnowledgeAccessScope;
import com.danasea.backend.shared.i18n.SupportedLanguage;

public record ToolExecutionContext(
        SupportedLanguage language,
        UUID conversationId,
        UUID userId,
        KnowledgeAccessScope accessScope) {

    public ToolExecutionContext {
        if (accessScope == null) {
            accessScope = userId != null
                    ? KnowledgeAccessScope.customer(userId)
                    : KnowledgeAccessScope.guest();
        }
    }

    public ToolExecutionContext(SupportedLanguage language, UUID conversationId) {
        this(language, conversationId, null, KnowledgeAccessScope.guest());
    }

    public ToolExecutionContext(SupportedLanguage language, UUID conversationId, UUID userId) {
        this(
                language,
                conversationId,
                userId,
                userId != null ? KnowledgeAccessScope.customer(userId) : KnowledgeAccessScope.guest());
    }
}
