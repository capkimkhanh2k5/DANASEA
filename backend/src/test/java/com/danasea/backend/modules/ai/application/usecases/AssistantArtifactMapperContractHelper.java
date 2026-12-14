package com.danasea.backend.modules.ai.application.usecases;

import java.util.UUID;

import com.danasea.backend.modules.ai.domain.models.AssistantArtifact;
import com.danasea.backend.modules.ai.domain.models.ToolCall;
import tools.jackson.databind.ObjectMapper;

public final class AssistantArtifactMapperContractHelper {

    private AssistantArtifactMapperContractHelper() {
    }

    public static AssistantArtifact map(ObjectMapper mapper, ToolCall call, String result, UUID conversationId) {
        return new AssistantArtifactMapper(mapper).map(call, result, conversationId);
    }

    public static boolean hasPolicyEvidence(ObjectMapper mapper, AssistantArtifact artifact) {
        return new AssistantArtifactMapper(mapper).hasPolicyEvidence(artifact);
    }
}
