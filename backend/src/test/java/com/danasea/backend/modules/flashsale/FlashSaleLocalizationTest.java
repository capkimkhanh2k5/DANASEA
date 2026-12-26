package com.danasea.backend.modules.flashsale;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.danasea.backend.modules.audit.application.api.AuditLogInternalApi;
import com.danasea.backend.modules.flashsale.application.FlashSaleService;
import com.danasea.backend.modules.flashsale.application.FlashSaleService.PublicOffer;
import com.danasea.backend.modules.flashsale.application.FlashSaleStore;
import com.danasea.backend.modules.flashsale.domain.FlashSale;
import com.danasea.backend.modules.flashsale.domain.FlashSalePricing.Policy;
import com.danasea.backend.shared.i18n.LocalizedContentSelector;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.context.i18n.LocaleContextHolder;

class FlashSaleLocalizationTest {

    @AfterEach
    void resetLocale() {
        LocaleContextHolder.resetLocaleContext();
    }

    @Test
    @DisplayName("active(), activeForServices(), and publicDetail() localize serviceName by LocaleContextHolder")
    void localizesPublicOffersByLocale() {
        FlashSaleStore store = mock(FlashSaleStore.class);
        AuditLogInternalApi audit = mock(AuditLogInternalApi.class);
        FlashSaleService service = new FlashSaleService(store, audit, null);
        service.setLocalizedContentSelector(new LocalizedContentSelector());

        Instant now = Instant.parse("2026-12-24T02:00:00Z");
        service.setClock(Clock.fixed(now, ZoneOffset.UTC));

        UUID saleId = UUID.randomUUID();
        UUID serviceId = UUID.randomUUID();
        UUID optionId = UUID.randomUUID();
        UUID vendorId = UUID.randomUUID();
        Policy policy = new Policy(
                null, vendorId, 1,
                new BigDecimal("0.10"), new BigDecimal("0.80"),
                BigDecimal.ZERO, BigDecimal.ZERO, "PLATFORM_CONFIG"
        );
        FlashSale enabled = new FlashSale(
                saleId, serviceId, optionId, "DRAFT",
                new BigDecimal("25000"), now.minusSeconds(300), now.plusSeconds(3600),
                10, new BigDecimal("250000"), null, null, UUID.randomUUID(), null
        ).enabled(new BigDecimal("650000"), policy);

        FlashSaleStore.Option option = new FlashSaleStore.Option(
                serviceId, optionId, vendorId,
                new BigDecimal("650000"), "PER_PACKAGE",
                "Mô tô nước – Danabeach", "Jetski Experience – Danabeach",
                "https://cdn.example/jetski.jpg", true, UUID.randomUUID()
        );

        when(store.enabledSales()).thenReturn(List.of(enabled));
        when(store.enabledSalesByServiceIds(any())).thenReturn(Map.of(serviceId, List.of(enabled)));
        when(store.sale(saleId, false)).thenReturn(enabled);
        when(store.option(serviceId, optionId)).thenReturn(option);
        when(store.optionsByOptionIds(any())).thenReturn(Map.of(optionId, option));
        when(store.usage(saleId)).thenReturn(FlashSaleStore.Usage.empty());
        when(store.usagesBySaleIds(any())).thenReturn(Map.of(saleId, FlashSaleStore.Usage.empty()));

        LocaleContextHolder.setLocale(Locale.forLanguageTag("vi"));
        assertThat(service.active()).extracting(PublicOffer::serviceName)
                .containsExactly("Mô tô nước – Danabeach");
        assertThat(service.activeForServices(List.of(serviceId))).extracting(PublicOffer::serviceName)
                .containsExactly("Mô tô nước – Danabeach");
        assertThat(service.publicDetail(saleId).serviceName())
                .isEqualTo("Mô tô nước – Danabeach");

        LocaleContextHolder.setLocale(Locale.ENGLISH);
        assertThat(service.active()).extracting(PublicOffer::serviceName)
                .containsExactly("Jetski Experience – Danabeach");
        assertThat(service.activeForServices(List.of(serviceId))).extracting(PublicOffer::serviceName)
                .containsExactly("Jetski Experience – Danabeach");
        assertThat(service.publicDetail(saleId).serviceName())
                .isEqualTo("Jetski Experience – Danabeach");
    }
}
