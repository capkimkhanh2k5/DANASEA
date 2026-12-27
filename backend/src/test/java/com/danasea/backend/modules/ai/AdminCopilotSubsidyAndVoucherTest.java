package com.danasea.backend.modules.ai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import com.danasea.backend.modules.account.infrastructure.persistence.repositories.JpaUserRepository;
import com.danasea.backend.modules.ai.application.ports.AdminAiDataPort;
import com.danasea.backend.modules.ai.application.ports.AdminAiDataPort.PlatformDashboardMetrics;
import com.danasea.backend.modules.ai.application.ports.AdminAiDataPort.RevenueTimeSeriesItem;
import com.danasea.backend.modules.ai.application.ports.AdminAiDataPort.VoucherBudgetItem;
import com.danasea.backend.modules.ai.application.ports.AdminAiDataPort.VoucherBudgetSummary;
import com.danasea.backend.modules.ai.application.ports.AiExtendedInsightStorePort;
import com.danasea.backend.modules.ai.application.ports.AiExtendedInsightStorePort.CopilotConversation;
import com.danasea.backend.modules.ai.application.ports.LlmClientPort;
import com.danasea.backend.modules.ai.application.ports.ModerationPort;
import com.danasea.backend.modules.ai.application.ports.VendorAiDataPort;
import com.danasea.backend.modules.ai.application.usecases.AdminDisputeSummaryUseCase;
import com.danasea.backend.modules.ai.application.usecases.PolicyChatAnswer;
import com.danasea.backend.modules.ai.application.usecases.RoleCopilotUseCase;
import com.danasea.backend.modules.ai.application.usecases.VendorListingOptimizerUseCase;
import com.danasea.backend.modules.ai.application.usecases.VendorReviewCoachingUseCase;
import com.danasea.backend.modules.ai.application.usecases.VendorSlotAdvisorUseCase;
import com.danasea.backend.modules.ai.infrastructure.adapters.JpaAdminAiDataAdapter;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiAssessmentCaseRepository;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiCustomerSupportRequestRepository;
import com.danasea.backend.modules.checkin.infrastructure.persistence.repositories.JpaCheckinTokenRepository;
import com.danasea.backend.modules.dispute.infrastructure.persistence.repositories.JpaDisputeRepository;
import com.danasea.backend.modules.order.domain.models.DiscountScope;
import com.danasea.backend.modules.order.domain.models.DiscountSponsorType;
import com.danasea.backend.modules.order.domain.models.DiscountType;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.DiscountCodeJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaDiscountCodeRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaSubOrderRepository;
import com.danasea.backend.modules.report.application.usecases.GetAdminDashboardUseCase;
import com.danasea.backend.modules.report.application.usecases.GetBookingReportUseCase;
import com.danasea.backend.modules.report.application.usecases.GetRevenueReportUseCase;
import com.danasea.backend.modules.report.application.usecases.GetVendorPerformanceReportUseCase;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceSlotRepository;
import com.danasea.backend.modules.vendor.application.api.VendorInternalApi;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

class AdminCopilotSubsidyAndVoucherTest {

    private final AdminAiDataPort adminAiData = mock(AdminAiDataPort.class);
    private final AiExtendedInsightStorePort insightStore = mock(AiExtendedInsightStorePort.class);
    private final ModerationPort moderationPort = mock(ModerationPort.class);
    private final ObjectMapper mapper = JsonMapper.builder().build();

    private RoleCopilotUseCase roleCopilotUseCase;
    private UUID adminUserId;
    private UUID convId;

    @BeforeEach
    void setUp() {
        adminUserId = UUID.randomUUID();
        convId = UUID.randomUUID();
        when(moderationPort.isSafe(any())).thenReturn(true);
        when(insightStore.createCopilotConversation(any(), any(), any(), any(), any(), any(), any()))
                .thenReturn(new CopilotConversation(convId, adminUserId, "ADMIN", null, "vi", "Admin Copilot",
                        false, false, null, null, 0L, OffsetDateTime.now(), OffsetDateTime.now()));
        when(insightStore.getCopilotConversation(convId))
                .thenReturn(java.util.Optional.of(new CopilotConversation(convId, adminUserId, "ADMIN", null, "vi",
                        "Admin Copilot", false, false, null, null, 0L, OffsetDateTime.now(), OffsetDateTime.now())));
        when(insightStore.listRecentCopilotMessages(any(), any(Integer.class))).thenReturn(List.of());
        when(insightStore.appendCopilotMessage(any(), any(), any(), any(), any(), any(Boolean.class)))
                .thenReturn(null);

        roleCopilotUseCase = new RoleCopilotUseCase(
                mock(VendorAiDataPort.class),
                mock(VendorReviewCoachingUseCase.class),
                mock(VendorSlotAdvisorUseCase.class),
                mock(VendorListingOptimizerUseCase.class),
                adminAiData,
                mock(AdminDisputeSummaryUseCase.class),
                insightStore,
                mock(LlmClientPort.class),
                moderationPort,
                mapper,
                mock(PolicyChatAnswer.class)
        );
    }

    @Test
    void adminRevenueAndDashboardRepliesIncludeSubsidyBreakdownAndNetRevenue() {
        when(adminAiData.getRevenueTimeSeries(any(), any(), any())).thenReturn(List.of(
                new RevenueTimeSeriesItem(
                        "2026-12-20",
                        new BigDecimal("10000000"),
                        new BigDecimal("9200000"),
                        BigDecimal.ZERO,
                        new BigDecimal("1000000"),
                        new BigDecimal("8500000"),
                        new BigDecimal("800000"),
                        new BigDecimal("200000"),
                        new BigDecimal("500000"),
                        new BigDecimal("300000"),
                        BigDecimal.ZERO
                )
        ));
        when(adminAiData.getPlatformDashboardMetrics()).thenReturn(
                new PlatformDashboardMetrics(
                        new BigDecimal("50000000"),
                        new BigDecimal("43000000"),
                        new BigDecimal("5000000"),
                        40L,
                        24L,
                        16L,
                        1L,
                        List.of(),
                        new BigDecimal("1200000"),
                        new BigDecimal("3800000"),
                        new BigDecimal("700000"),
                        new BigDecimal("500000"),
                        BigDecimal.ZERO
                )
        );

        var revRes = roleCopilotUseCase.processMessage(
                adminUserId, "ADMIN", null, convId,
                "Doanh thu, trợ giá sàn và doanh thu ròng từ 2026-12-01 đến 2026-12-27?",
                null, null, SupportedLanguage.VI);
        assertThat(revRes.toolsUsed()).containsExactly("admin_revenue_timeseries");
        assertThat(revRes.message())
                .contains("Trợ giá sàn: 800.000 ₫")
                .contains("Flash Sale: 500.000 ₫")
                .contains("Voucher sàn: 300.000 ₫")
                .contains("doanh thu ròng sàn: 200.000 ₫");

        var dashRes = roleCopilotUseCase.processMessage(
                adminUserId, "ADMIN", null, convId,
                "Tổng hợp hoạt động toàn nền tảng",
                null, null, SupportedLanguage.VI);
        assertThat(dashRes.toolsUsed()).containsExactly("admin_platform_dashboard");
        assertThat(dashRes.message())
                .contains("Tổng quan vận hành toàn nền tảng")
                .contains("trợ giá sàn 1.200.000 ₫")
                .contains("Flash Sale: 700.000 ₫")
                .contains("Voucher sàn: 500.000 ₫")
                .contains("doanh thu ròng sàn 3.800.000 ₫");
    }

    @Test
    void adminVoucherBudgetQueryRoutesToBudgetSummaryAndBuildsCard() {
        when(adminAiData.getVoucherBudgetSummary()).thenReturn(new VoucherBudgetSummary(
                4,
                2,
                2,
                1,
                new BigDecimal("1500000"),
                new BigDecimal("2000000"),
                new BigDecimal("1300000"),
                new BigDecimal("700000"),
                List.of(
                        new VoucherBudgetItem(
                                UUID.randomUUID(), "TET2027", "PLATFORM", "PLATFORM", "FIXED",
                                new BigDecimal("100000"), 50, 10,
                                new BigDecimal("1000000"), new BigDecimal("1000000"), BigDecimal.ZERO,
                                false, true, null, null),
                        new VoucherBudgetItem(
                                UUID.randomUUID(), "BIENXANH50", "PLATFORM", "PLATFORM", "FIXED",
                                new BigDecimal("50000"), 100, 6,
                                new BigDecimal("1000000"), new BigDecimal("300000"), new BigDecimal("700000"),
                                true, false, null, null)
                )
        ));

        var resVi = roleCopilotUseCase.processMessage(
                adminUserId, "ADMIN", null, convId,
                "Kiểm tra tình hình ngân sách các mã giảm giá toàn sàn hiện tại",
                null, null, SupportedLanguage.VI);
        assertThat(resVi.toolsUsed()).containsExactly("admin_voucher_budget_summary");
        assertThat(resVi.artifacts()).singleElement().satisfies(art -> {
            assertThat(art.get("type")).isEqualTo("ADMIN_VOUCHER_BUDGET_CARD");
            assertThat(art.get("tool")).isEqualTo("admin_voucher_budget_summary");
        });
        assertThat(resVi.message())
                .contains("2/4 mã đang áp dụng")
                .contains("1.500.000 ₫")
                .contains("còn lại 700.000 ₫")
                .contains("TET2027")
                .contains("hết ngân sách");

        var resEn = roleCopilotUseCase.processMessage(
                adminUserId, "ADMIN", null, convId,
                "Check remaining budget of platform vouchers",
                null, null, SupportedLanguage.EN);
        assertThat(resEn.toolsUsed()).containsExactly("admin_voucher_budget_summary");
        assertThat(resEn.message()).contains("2 active / 4 platform voucher(s)", "700,000 VND remaining");

        var sopRes = roleCopilotUseCase.processMessage(
                adminUserId, "ADMIN", null, convId,
                "Quy trình cấp voucher hoàn tiền xử lý thế nào?",
                null, null, SupportedLanguage.VI);
        assertThat(sopRes.toolsUsed()).doesNotContain("admin_voucher_budget_summary");
    }

    @Test
    void jpaAdapterComputesPlatformVoucherBudgetSummaryAccurately() {
        JpaDiscountCodeRepository repo = mock(JpaDiscountCodeRepository.class);
        OffsetDateTime now = OffsetDateTime.now();

        DiscountCodeJpaEntity cappedExhausted = new DiscountCodeJpaEntity();
        cappedExhausted.setId(UUID.randomUUID());
        cappedExhausted.setCode("CAPHIT");
        cappedExhausted.setScope(DiscountScope.PLATFORM);
        cappedExhausted.setSponsorType(DiscountSponsorType.PLATFORM);
        cappedExhausted.setDiscountType(DiscountType.FIXED);
        cappedExhausted.setDiscountValue(new BigDecimal("100000"));
        cappedExhausted.setTotalBudget(new BigDecimal("500000"));
        cappedExhausted.setSpentBudget(new BigDecimal("450000"));
        cappedExhausted.setIsActive(true);
        cappedExhausted.setValidTo(now.plusDays(10));

        DiscountCodeJpaEntity uncappedActive = new DiscountCodeJpaEntity();
        uncappedActive.setId(UUID.randomUUID());
        uncappedActive.setCode("OPEN20");
        uncappedActive.setScope(DiscountScope.PLATFORM);
        uncappedActive.setSponsorType(DiscountSponsorType.PLATFORM);
        uncappedActive.setDiscountType(DiscountType.PERCENTAGE);
        uncappedActive.setDiscountValue(new BigDecimal("20"));
        uncappedActive.setTotalBudget(null);
        uncappedActive.setSpentBudget(new BigDecimal("250000"));
        uncappedActive.setIsActive(true);
        uncappedActive.setValidTo(now.plusDays(10));

        DiscountCodeJpaEntity vendorCode = new DiscountCodeJpaEntity();
        vendorCode.setId(UUID.randomUUID());
        vendorCode.setCode("VEND10");
        vendorCode.setScope(DiscountScope.VENDOR);
        vendorCode.setSponsorType(DiscountSponsorType.VENDOR);
        vendorCode.setDiscountType(DiscountType.FIXED);
        vendorCode.setDiscountValue(new BigDecimal("10000"));
        vendorCode.setSpentBudget(new BigDecimal("999000"));
        vendorCode.setIsActive(true);

        DiscountCodeJpaEntity compensationCode = new DiscountCodeJpaEntity();
        compensationCode.setId(UUID.randomUUID());
        compensationCode.setCode("COMP100");
        compensationCode.setScope(DiscountScope.PLATFORM);
        compensationCode.setSponsorType(DiscountSponsorType.PLATFORM);
        compensationCode.setRecipientCustomerId(UUID.randomUUID());
        compensationCode.setDiscountType(DiscountType.FIXED);
        compensationCode.setDiscountValue(new BigDecimal("100000"));
        compensationCode.setSpentBudget(new BigDecimal("100000"));
        compensationCode.setIsActive(true);

        when(repo.findAll()).thenReturn(List.of(uncappedActive, cappedExhausted, vendorCode, compensationCode));

        JpaAdminAiDataAdapter adapter = new JpaAdminAiDataAdapter(
                mock(GetAdminDashboardUseCase.class),
                mock(GetRevenueReportUseCase.class),
                mock(GetBookingReportUseCase.class),
                mock(GetVendorPerformanceReportUseCase.class),
                mock(JpaDisputeRepository.class),
                mock(JpaSubOrderRepository.class),
                mock(JpaUserRepository.class),
                mock(JpaServiceRepository.class),
                mock(JpaServiceSlotRepository.class),
                mock(JpaCheckinTokenRepository.class),
                mock(JpaAiAssessmentCaseRepository.class),
                mock(JpaAiCustomerSupportRequestRepository.class),
                mock(VendorInternalApi.class),
                mock(JdbcTemplate.class)
        );
        adapter.setDiscountCodeRepo(repo);

        VoucherBudgetSummary summary = adapter.getVoucherBudgetSummary();
        assertThat(summary.totalPlatformVouchers()).isEqualTo(2);
        assertThat(summary.activePlatformVouchers()).isEqualTo(1);
        assertThat(summary.cappedPlatformVouchers()).isEqualTo(1);
        assertThat(summary.exhaustedPlatformVouchers()).isEqualTo(1);
        assertThat(summary.totalPlatformSpentBudget()).isEqualByComparingTo("700000");
        assertThat(summary.totalPlatformAllocatedBudget()).isEqualByComparingTo("500000");
        assertThat(summary.cappedPlatformSpentBudget()).isEqualByComparingTo("450000");
        assertThat(summary.remainingAllocatedBudget()).isEqualByComparingTo("50000");
        assertThat(summary.vouchers()).hasSize(2);
        assertThat(summary.vouchers().getFirst().code()).isEqualTo("CAPHIT");
        assertThat(summary.vouchers().getFirst().budgetExhausted()).isTrue();
    }
}
