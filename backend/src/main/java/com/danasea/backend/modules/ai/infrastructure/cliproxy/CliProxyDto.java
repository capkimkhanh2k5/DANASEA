package com.danasea.backend.modules.ai.infrastructure.cliproxy;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonInclude.Include;

import java.util.List;
import java.util.Map;

public final class CliProxyDto {

    private CliProxyDto() {
    }

    @JsonInclude(Include.NON_NULL)
    public record Message(
            String role,
            String content,
            List<ToolCallDto> tool_calls,
            String tool_call_id
    ) {
        public Message(String role, String content) {
            this(role, content, null, null);
        }
    }

    public record ToolCallDto(String id, String type, FunctionDto function) {
    }

    public record FunctionDto(String name, String arguments) {
    }

    @JsonInclude(Include.NON_NULL)
    public record ChatRequest(
            String model,
            List<Message> messages,
            List<Map<String, Object>> tools,
            String reasoning_effort,
            Integer max_tokens
    ) {
        public ChatRequest(String model, List<Message> messages, List<Map<String, Object>> tools) {
            this(model, messages, tools, "high", 65536);
        }
    }

    public record Usage(Integer prompt_tokens, Integer completion_tokens, Integer total_tokens) {
    }

    public record ChatResponse(List<Choice> choices, Usage usage) {
        public ChatResponse(List<Choice> choices) {
            this(choices, null);
        }

        public record Choice(Message message, String finish_reason) {
            public Choice(Message message) { this(message, null); }
        }
    }
}
