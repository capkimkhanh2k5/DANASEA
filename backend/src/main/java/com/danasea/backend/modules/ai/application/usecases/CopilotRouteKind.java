package com.danasea.backend.modules.ai.application.usecases;

/**
 * Explicit routing classification for Role Copilot turns, used by downstream guardrails.
 */
public enum CopilotRouteKind {
    PURE_SOP_LOOKUP,
    CASE_DECISION,
    LIVE_ANALYTICS,
    LLM_TOOL_LOOP
}
