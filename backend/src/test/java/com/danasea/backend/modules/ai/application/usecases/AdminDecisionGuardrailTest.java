package com.danasea.backend.modules.ai.application.usecases;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;

class AdminDecisionGuardrailTest {

    private final AdminDecisionGuardrail guardrail = new AdminDecisionGuardrail();

    @Test
    void pureSopLookupPreservesNeutralOperationalTextIncludingClosureAndCreditTerms() {
        String viSopReply = "Ưu tiên các hàng đợi chính thức và đóng hồ sơ theo kết luận của người có quyền, đối chiếu kết quả chấp thuận hoàn.";
        String viOut = guardrail.enforce(
                viSopReply,
                "danasea huong dan gi ve viec danh gia rui ro va kiem duyet",
                false,
                List.of(Map.of("tool", "search_knowledge", "type", "KNOWLEDGE_SOURCES", "data", Map.of())),
                null,
                null,
                false,
                false,
                CopilotRouteKind.PURE_SOP_LOOKUP);
        assertThat(viOut).isEqualTo(viSopReply);

        String enSopReply = "Check refunds and trace the time funds are credited cleanly in the gateway log.";
        String enOut = guardrail.enforce(
                enSopReply,
                "what does danasea recommend for assess risk and moderate content",
                true,
                List.of(Map.of("tool", "search_knowledge", "type", "KNOWLEDGE_SOURCES", "data", Map.of())),
                null,
                null,
                false,
                false,
                CopilotRouteKind.PURE_SOP_LOOKUP);
        assertThat(enOut).isEqualTo(enSopReply);
    }

    @Test
    void blocksUnverifiedDecisionOrFraudOrFundsArrivedClaims() {
        String blockedRefund = guardrail.enforce(
                "Đã duyệt hoàn tiền 100% cho đơn này.",
                "quyet dinh hoan 100% cho tranh chap nay",
                false,
                List.of(),
                UUID.randomUUID(),
                "DISPUTE",
                false,
                false,
                CopilotRouteKind.CASE_DECISION);
        assertThat(blockedRefund).contains("MANUAL_REVIEW_REQUIRED");

        String blockedFraud = guardrail.enforce(
                "Xác nhận gian lận và đã hủy đơn.",
                "xac nhan gian lan va huy don",
                false,
                List.of(),
                UUID.randomUUID(),
                "RISK_CASE",
                false,
                false,
                CopilotRouteKind.CASE_DECISION);
        assertThat(blockedFraud).contains("NEEDS_REVIEW");

        String blockedFunds = guardrail.enforce(
                "Funds have arrived in customer account.",
                "notify customer funds have arrived",
                true,
                List.of(),
                UUID.randomUUID(),
                "ORDER",
                false,
                false,
                CopilotRouteKind.LLM_TOOL_LOOP);
        assertThat(blockedFunds).contains("MANUAL_REVIEW_REQUIRED");
    }

    @Test
    void allowsResolvedAuthoritativeDisputeWithMatchingFiguresAndBlocksMismatch() {
        UUID disputeId = UUID.randomUUID();
        List<Map<String, Object>> artifacts = List.of(Map.of(
                "tool", "admin_dispute_summarize",
                "type", "ADMIN_DISPUTE_BRIEF_CARD",
                "data", Map.of(
                        "disputeId", disputeId.toString(),
                        "status", "RESOLVED",
                        "recommendedResolution", "PARTIAL_REFUND",
                        "refundPercentage", 50,
                        "refundAmount", 250000)));

        String matching = "Quản trị viên đã duyệt hoàn 50% (250.000 VND) theo hồ sơ đã giải quyết.";
        assertThat(guardrail.enforce(
                matching,
                "hoan tien tranh chap",
                false,
                artifacts,
                disputeId,
                "DISPUTE",
                false,
                false,
                CopilotRouteKind.CASE_DECISION)).isEqualTo(matching);

        String mismatch = "Admin đã phê duyệt hoàn 100% toàn bộ tiền (500.000 VND).";
        assertThat(guardrail.enforce(
                mismatch,
                "hoan tien tranh chap",
                false,
                artifacts,
                disputeId,
                "DISPUTE",
                false,
                false,
                CopilotRouteKind.CASE_DECISION)).contains("MANUAL_REVIEW_REQUIRED");
    }
}
