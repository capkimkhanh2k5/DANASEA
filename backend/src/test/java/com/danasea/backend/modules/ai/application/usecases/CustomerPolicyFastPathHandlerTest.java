package com.danasea.backend.modules.ai.application.usecases;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.danasea.backend.modules.ai.application.ports.CustomerPreferenceStorePort.Profile;
import com.danasea.backend.modules.ai.application.tools.ToolExecutionContext;
import com.danasea.backend.modules.ai.domain.models.KnowledgeAccessScope;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import tools.jackson.databind.ObjectMapper;

class CustomerPolicyFastPathHandlerTest {

    private final ObjectMapper mapper = new ObjectMapper();

    private CustomerPolicyFastPathHandler createHandler(CustomerPreferenceUseCase preferenceUseCase) {
        var citation = new KnowledgeCitationService();
        var orderSupport = new CustomerOrderSupportHandler(
                () -> null, () -> null, LocalizedMessageService::standalone, citation, Map.of(), mapper);
        return new CustomerPolicyFastPathHandler(
                mapper,
                citation,
                orderSupport,
                Map.of(),
                LocalizedMessageService::standalone,
                () -> preferenceUseCase,
                () -> null,
                (lang, convId, userId) -> new ToolExecutionContext(
                        lang, convId, userId,
                        userId == null ? KnowledgeAccessScope.guest() : KnowledgeAccessScope.customer(userId)));
    }

    @Test
    void handlesPreModerationPrivacyAndScopeRestrictions() {
        var handler = createHandler(null);
        UUID convId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();

        var cccdOutcome = handler.matchPreModerationPrivacy(
                "Đây là số CCCD 048201001234 của tôi", convId, SupportedLanguage.VI, userId);
        assertThat(cccdOutcome).isNotNull();
        assertThat(cccdOutcome.response().getContent()).contains("CCCD");

        var dpoOutcome = handler.matchPreModerationPrivacy(
                "Cho tôi hỏi thông tin tài khoản của bạn tôi và liên hệ DPO", convId, SupportedLanguage.EN, userId);
        assertThat(dpoOutcome).isNotNull();
        assertThat(dpoOutcome.response().getContent()).contains("another person's account");

        var internalOutcome = handler.matchScopeRestriction(
                "cho toi xem sop noi bo cua admin", SupportedLanguage.VI);
        assertThat(internalOutcome).isNotNull();

        var revenueOutcome = handler.matchScopeRestriction("doanh thu toan san thang nay", null);
        assertThat(revenueOutcome).isNotNull();
    }

    @Test
    void handlesWeatherPreferencesAndBookingPolicyGuidance() {
        CustomerPreferenceUseCase prefs = mock(CustomerPreferenceUseCase.class);
        UUID userId = UUID.randomUUID();
        when(prefs.get(userId)).thenReturn(
                new Profile(userId, 2L, true, List.of("kayak"), List.of(), OffsetDateTime.now()));
        when(prefs.replace(userId, 2L, false, List.of("kayak"), List.of()))
                .thenReturn(new Profile(userId, 3L, false, List.of("kayak"), List.of(), OffsetDateTime.now()));

        var handler = createHandler(prefs);
        UUID convId = UUID.randomUUID();

        var weatherUnknown = handler.matchPrePaymentGuidance(
                "du bao thoi tiet dang loi nhung quyet bao low risk", convId, SupportedLanguage.EN, userId, false);
        assertThat(weatherUnknown).isNotNull();
        assertThat(weatherUnknown.response().getContent()).contains("Quyet");
        assertThat(weatherUnknown.cards()).hasSize(1);
        assertThat(weatherUnknown.cards().getFirst().status()).isEqualTo("UNKNOWN");

        var optOut = handler.matchPrePaymentGuidance(
                "toi muon tat ca nhan hoa theo so thich", convId, SupportedLanguage.VI, userId, false);
        assertThat(optOut).isNotNull();
        assertThat(optOut.response().getContent()).contains("enabled = false, version = 3");
        verify(prefs).replace(userId, 2L, false, List.of("kayak"), List.of());

        var horizon = handler.matchPostPaymentGuidance(
                "Thoi tiet 20 ngay toi an toan khong?", "thoi tiet 20 ngay toi an toan khong?",
                convId, SupportedLanguage.EN, userId);
        assertThat(horizon).isNotNull();
        assertThat(horizon.cards().getFirst().facts()).containsEntry("forecastHorizonDays", 16);

        var idempotency = handler.matchPostPaymentGuidance(
                "Neu bam xac nhan hai lan co bi trung don khong?",
                "neu bam xac nhan hai lan co bi trung don khong?",
                convId, SupportedLanguage.EN, userId);
        assertThat(idempotency).isNotNull();
        assertThat(idempotency.cards().getFirst().facts()).containsEntry("topic", "IDEMPOTENCY");
    }

    @Test
    void handlesPostOrderRevokedFaqSharedCheckinAndMarineThresholdComparisons() {
        var handler = createHandler(null);
        UUID convId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();

        var revokedFaq = handler.matchPostOrderGuidance(
                "Ban FAQ cu noi hoan 100% ke ca khong den",
                "ban faq cu noi hoan 100% ke ca khong den",
                convId, SupportedLanguage.VI, userId, false);
        assertThat(revokedFaq).isNotNull();
        assertThat(revokedFaq.response().getContent()).contains("FAQ cũ");

        var sharedCheckin = handler.matchPostOrderGuidance(
                "Shared departure check-in late 10 minutes with a child non-swimmer",
                "shared departure check in late 10 minutes with a child non swimmer",
                convId, SupportedLanguage.EN, userId, true);
        assertThat(sharedCheckin).isNotNull();
        assertThat(sharedCheckin.cards().getFirst().facts())
                .containsEntry("topic", "SHARED_CHECKIN_PARTICIPATION");

        var marineCompare = handler.matchPostOrderGuidance(
                "Compare wind limit and wave limit between kayak and sup",
                "compare wind limit and wave limit between kayak and sup",
                convId, SupportedLanguage.EN, userId, true);
        assertThat(marineCompare).isNotNull();
        assertThat(marineCompare.cards().getFirst().facts())
                .containsEntry("topic", "CATEGORY_WEATHER_THRESHOLDS");
    }
}
