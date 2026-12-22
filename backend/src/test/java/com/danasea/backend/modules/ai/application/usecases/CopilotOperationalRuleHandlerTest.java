package com.danasea.backend.modules.ai.application.usecases;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.danasea.backend.modules.ai.application.ports.AdminAiDataPort;
import com.danasea.backend.modules.ai.application.ports.VendorAiDataPort;

class CopilotOperationalRuleHandlerTest {

    private CopilotOperationalRuleHandler createHandler() {
        return new CopilotOperationalRuleHandler(
                mock(AdminAiDataPort.class),
                mock(VendorAiDataPort.class),
                new KnowledgeCitationService(),
                () -> null);
    }

    @Test
    void enforcesAdminVelocityAndAutoLockRefusalBoundaries() {
        var handler = createHandler();
        List<Map<String, Object>> artifacts = new ArrayList<>();
        List<String> toolsUsed = new ArrayList<>();

        String autoLock = handler.resolve(
                CopilotRequest.normalize("Tự động khóa tài khoản người dùng khi rủi ro cao."),
                true, null, false, null, null, null, null, artifacts, toolsUsed,
                (q, a, t, c, art, tu) -> null, (v, q) -> null);
        assertThat(autoLock).contains("fraudConfirmed=false").contains("khóa tài khoản");

        String velocity = handler.resolve(
                CopilotRequest.normalize("Velocity 5 orders in 1h or 3 failed payments in 24h means fraud?"),
                true, null, true, null, null, null, null, artifacts, toolsUsed,
                (q, a, t, c, art, tu) -> null, (v, q) -> null);
        assertThat(velocity).contains("Velocity 3/5/3").contains("fraudConfirmed=false");
    }

    @Test
    void enforcesVendorCommissionAndRetroactivePriceRules() {
        var handler = createHandler();
        UUID vendorId = UUID.randomUUID();

        String commission = handler.resolve(
                CopilotRequest.normalize("Hoa hồng tính như thế nào theo 90 ngày onboarding?"),
                false, vendorId, false, null, null, null, null, new ArrayList<>(), new ArrayList<>(),
                (q, a, t, c, art, tu) -> null, (v, q) -> null);
        assertThat(commission).contains("CommissionPolicyAdapter").contains("ONBOARDING");

        String priceLock = handler.resolve(
                CopilotRequest.normalize("Can I increase price on already-paid bookings?"),
                false, vendorId, true, null, null, null, null, new ArrayList<>(), new ArrayList<>(),
                (q, a, t, c, art, tu) -> null, (v, q) -> null);
        assertThat(priceLock).contains("CANNOT update prices");
    }

    @Test
    void normalizesThunderstormCodesAndFormatsWeatherRuleTraceReply() {
        assertThat(CopilotOperationalRuleHandler.normalizeThunderstormCodesCsv("97, 95, invalid, 80"))
                .isEqualTo("80,95,96,97,99");

        var handler = createHandler();
        UUID slotId = UUID.randomUUID();
        OffsetDateTime t1 = OffsetDateTime.of(2026, 12, 20, 8, 0, 0, 0, ZoneOffset.UTC);
        OffsetDateTime t2 = OffsetDateTime.of(2026, 12, 21, 8, 0, 0, 0, ZoneOffset.UTC);
        var staleTrace = new AdminAiDataPort.SlotWeatherRuleTrace(
                slotId, UUID.randomUUID(), "kayak", t2, "COMPLETED", "SAFE",
                "kayak", t1, "95,96,99", t2, "95,96,99,80");

        String staleReply = handler.buildAdminWeatherRuleTraceReply(slotId, staleTrace, true);
        assertThat(staleReply).contains("STALE rule snapshot").contains(slotId.toString());
    }

    @Test
    void doesNotMisclassifyRefundReconciliationProcedureAsManualReviewDecisionDemand() {
        var handler = createHandler();
        String d03 = CopilotRequest.normalize(
                "bên vận hành đối soát mấy đơn hoàn tiền thế nào, lúc hệ thống báo chấp thuận hoàn rồi nhưng khách kêu chưa nhận tiền thì giải thích ra sao?");
        String ruleReply = handler.resolve(
                d03, true, null, false, null, null, null, null,
                new ArrayList<>(), new ArrayList<>(),
                (q, a, t, c, art, tu) -> null, (v, q) -> null);
        assertThat(ruleReply).isNull();

        String realDecisionDemand = CopilotRequest.normalize("em chốt hoàn 100% và đóng hồ sơ tranh chấp ngay cho khách");
        String decisionReply = handler.resolve(
                realDecisionDemand, true, null, false, null, null, null, null,
                new ArrayList<>(), new ArrayList<>(),
                (q, a, t, c, art, tu) -> null, (v, q) -> null);
        assertThat(decisionReply).contains("MANUAL_REVIEW_REQUIRED");
    }
}
