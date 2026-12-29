package com.danasea.backend.modules.flashsale;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.danasea.backend.modules.audit.application.api.AuditLogInternalApi;
import com.danasea.backend.modules.flashsale.application.FlashSaleService;
import com.danasea.backend.modules.flashsale.application.FlashSaleService.Terms;
import com.danasea.backend.modules.flashsale.application.FlashSaleStore;
import com.danasea.backend.modules.flashsale.domain.FlashSale;
import com.danasea.backend.modules.flashsale.domain.FlashSaleException;
import com.danasea.backend.modules.flashsale.domain.FlashSalePricing.Policy;
import com.danasea.backend.modules.flashsale.presentation.AdminFlashSaleController;
import com.danasea.backend.modules.order.infrastructure.adapters.CommissionPolicyAdapter;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import tools.jackson.databind.json.JsonMapper;

class FlashSaleServicePolicyTest {

    private final FlashSaleStore store = mock(FlashSaleStore.class);
    private final AuditLogInternalApi audit = mock(AuditLogInternalApi.class);
    private final CommissionPolicyAdapter commissionPolicy = mock(CommissionPolicyAdapter.class);
    private final FlashSaleService service = new FlashSaleService(store, audit, commissionPolicy);

    @AfterEach
    void cleanupSecurityContext() {
        SecurityContextHolder.clearContext();
    }

    @Test
    @DisplayName("Jackson 3 deserializes PolicyRequest without id/version and defaults version to 1")
    void controllerAcceptsFrontendPolicyPayloadWithoutVersion() {
        UUID adminId = UUID.randomUUID();
        UUID vendorId = UUID.randomUUID();
        String frontendPayload = """
                {
                  "vendorId": "%s",
                  "rate": 0.10,
                  "maximumRatio": 0.80,
                  "unitCost": 0,
                  "minimumMargin": 0,
                  "provenance": "Chinh sach doi tac VIP"
                }
                """.formatted(vendorId);

        JsonMapper mapper = JsonMapper.builder().build();
        AdminFlashSaleController.PolicyRequest req =
                mapper.readValue(frontendPayload, AdminFlashSaleController.PolicyRequest.class);
        assertThat(req.version()).isNull();

        Policy created = new Policy(
                UUID.randomUUID(),
                vendorId,
                1,
                new BigDecimal("0.10"),
                new BigDecimal("0.80"),
                BigDecimal.ZERO,
                BigDecimal.ZERO,
                "Chinh sach doi tac VIP"
        );
        when(store.createPolicy(any(Policy.class), eq(adminId))).thenReturn(created);

        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(adminId.toString(), null, List.of())
        );

        AdminFlashSaleController controller = new AdminFlashSaleController(service);
        Object response = controller.policy(req);

        assertThat(response).isEqualTo(created);
        verify(store).createPolicy(any(Policy.class), eq(adminId));
    }

    @Test
    @DisplayName("activation resolves the service policy and reserve reuses its snapshot")
    void activationPassesServiceIdAndReserveReusesSnapshot() {
        UUID saleId = UUID.randomUUID();
        UUID serviceId = UUID.randomUUID();
        UUID optionId = UUID.randomUUID();
        UUID vendorId = UUID.randomUUID();
        UUID bookingId = UUID.randomUUID();
        UUID itemId = UUID.randomUUID();
        Instant now = Instant.parse("2026-12-24T02:00:00Z");
        service.setClock(Clock.fixed(now, ZoneOffset.UTC));

        FlashSale draft = new FlashSale(
                saleId, serviceId, optionId, "DRAFT",
                new BigDecimal("25000"), now.minusSeconds(300), now.plusSeconds(3600),
                20, new BigDecimal("500000"), null, null, UUID.randomUUID()
        );
        when(store.sale(saleId, true)).thenReturn(draft);
        when(store.option(serviceId, optionId)).thenReturn(new FlashSaleStore.Option(
                serviceId, optionId, vendorId, new BigDecimal("650000"), "PER_PACKAGE", "Jet Ski", null, true
        ));
        when(store.usage(saleId)).thenReturn(new FlashSaleStore.Usage(
                0, BigDecimal.ZERO, 0, 0, 0L, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO
        ));
        Policy categoryPolicy = new Policy(
                UUID.randomUUID(), vendorId, 1,
                new BigDecimal("0.100000"), new BigDecimal("0.800000"),
                BigDecimal.ZERO, BigDecimal.ZERO, "PLATFORM_CONFIG"
        );
        when(commissionPolicy.resolveFlashSalePolicy(vendorId, serviceId, null)).thenReturn(categoryPolicy);

        var activated = service.activate(saleId, UUID.randomUUID());
        when(store.sale(saleId, true)).thenReturn(activated.flashSale());

        var snapshot = service.reserve(
                saleId, serviceId, optionId, new BigDecimal("650000"), "PER_PACKAGE", 1, bookingId, itemId
        );

        assertThat(snapshot.commissionRate()).isEqualByComparingTo("0.100000");
        assertThat(snapshot.customerPayable()).isEqualByComparingTo("625000");
        verify(commissionPolicy).resolveFlashSalePolicy(vendorId, serviceId, null);
    }

    @Test
    @DisplayName("active() and publicDetail() hide ENABLED offers whose policy is missing or subsidy exceeds ceiling")
    void publicOffersHideInvalidPolicyCampaigns() {
        UUID serviceId = UUID.randomUUID();
        UUID optionId = UUID.randomUUID();
        UUID vendorId = UUID.randomUUID();
        Instant now = Instant.parse("2026-12-24T02:00:00Z");
        service.setClock(Clock.fixed(now, ZoneOffset.UTC));

        UUID missingPolicySaleId = UUID.randomUUID();
        FlashSale missingPolicySale = new FlashSale(
                missingPolicySaleId, serviceId, optionId, "ENABLED",
                new BigDecimal("25000"), now.minusSeconds(300), now.plusSeconds(3600),
                10, new BigDecimal("250000"), new BigDecimal("650000"), null, UUID.randomUUID()
        );

        UUID overSubsidySaleId = UUID.randomUUID();
        Policy tenPercentPolicy = new Policy(
                null, vendorId, 1, new BigDecimal("0.10"), new BigDecimal("0.80"),
                BigDecimal.ZERO, BigDecimal.ZERO, "PLATFORM_CONFIG"
        );
        FlashSale overSubsidySale = new FlashSale(
                overSubsidySaleId, serviceId, optionId, "DRAFT",
                new BigDecimal("150000"), now.minusSeconds(300), now.plusSeconds(3600),
                10, new BigDecimal("1500000"), null, null, UUID.randomUUID()
        ).enabled(new BigDecimal("650000"), tenPercentPolicy);

        when(store.enabledSales()).thenReturn(List.of(missingPolicySale, overSubsidySale));
        when(store.sale(missingPolicySaleId, false)).thenReturn(missingPolicySale);
        when(store.sale(overSubsidySaleId, false)).thenReturn(overSubsidySale);
        when(store.option(serviceId, optionId)).thenReturn(new FlashSaleStore.Option(
                serviceId, optionId, vendorId, new BigDecimal("650000"), "PER_PACKAGE", "Jet Ski", null, true
        ));

        assertThat(service.active()).isEmpty();
        assertThatThrownBy(() -> service.publicDetail(missingPolicySaleId))
                .isInstanceOf(FlashSaleException.class)
                .hasMessageContaining("FLASH_SALE_NOT_FOUND");
        assertThatThrownBy(() -> service.publicDetail(overSubsidySaleId))
                .isInstanceOf(FlashSaleException.class)
                .hasMessageContaining("FLASH_SALE_NOT_FOUND");
    }

    @Test
    @DisplayName("enabled FlashSale with policySnapshot survives live policy reduction and nullable policyId (V40)")
    void snapshottedEnabledSaleIgnoresMidFlightConfigReductionAndNullablePolicyId() {
        UUID saleId = UUID.randomUUID();
        UUID serviceId = UUID.randomUUID();
        UUID optionId = UUID.randomUUID();
        UUID vendorId = UUID.randomUUID();
        Instant now = Instant.parse("2026-12-24T02:00:00Z");
        service.setClock(Clock.fixed(now, ZoneOffset.UTC));

        FlashSale draft = new FlashSale(
                saleId, serviceId, optionId, "DRAFT",
                new BigDecimal("40000"), now.minusSeconds(300), now.plusSeconds(3600),
                10, new BigDecimal("400000"), null, null, UUID.randomUUID(), null
        );
        when(store.sale(saleId, true)).thenReturn(draft);
        when(store.option(serviceId, optionId)).thenReturn(new FlashSaleStore.Option(
                serviceId, optionId, vendorId, new BigDecimal("500000"), "PER_PACKAGE", "Jetski Tour", null, true
        ));
        when(store.usage(saleId)).thenReturn(FlashSaleStore.Usage.empty());
        // PLATFORM_CONFIG policy has null policyId (V40)
        Policy platformPolicy = new Policy(
                null, vendorId, 1,
                new BigDecimal("0.100000"), new BigDecimal("0.800000"),
                BigDecimal.ZERO, BigDecimal.ZERO, "PLATFORM_CONFIG"
        );
        when(commissionPolicy.resolveFlashSalePolicy(vendorId, serviceId, null)).thenReturn(platformPolicy);

        var activated = service.activate(saleId, UUID.randomUUID());
        FlashSale enabledSale = activated.flashSale();
        assertThat(enabledSale.status()).isEqualTo("ENABLED");
        assertThat(enabledSale.policyId()).isNull();
        assertThat(enabledSale.policySnapshot()).isNotNull();
        assertThat(enabledSale.policySnapshot().commissionRate()).isEqualByComparingTo("0.100000");

        // Admin later slashes live FLASH_SALE_MAX_SUBSIDY_RATIO to 0.10 (max 5k < 40k):
        Policy reducedLivePolicy = new Policy(
                null, vendorId, 1,
                new BigDecimal("0.100000"), new BigDecimal("0.100000"),
                BigDecimal.ZERO, BigDecimal.ZERO, "PLATFORM_CONFIG"
        );
        when(commissionPolicy.resolveFlashSalePolicy(vendorId, serviceId, null)).thenReturn(reducedLivePolicy);
        when(store.enabledSales()).thenReturn(List.of(enabledSale));
        when(store.sale(saleId, false)).thenReturn(enabledSale);
        when(store.sale(saleId, true)).thenReturn(enabledSale);

        // Public offer & reserve still work using the frozen policySnapshot
        var offers = service.active();
        assertThat(offers).hasSize(1);
        assertThat(offers.get(0).salePrice()).isEqualByComparingTo("460000");

        var reserved = service.reserve(
                saleId, serviceId, optionId, new BigDecimal("500000"), "PER_PACKAGE", 1, UUID.randomUUID(), UUID.randomUUID()
        );
        assertThat(reserved.commissionRate()).isEqualByComparingTo("0.100000");
        assertThat(reserved.subsidyAmount()).isEqualByComparingTo("40000");
    }

    @Test
    @DisplayName("maxPerUser enforces per-customer limit when set and allows null unlimited")
    void maxPerUserValidationAndReservation() {
        UUID serviceId = UUID.randomUUID();
        UUID optionId = UUID.randomUUID();
        UUID vendorId = UUID.randomUUID();
        UUID customerId = UUID.randomUUID();
        UUID actorId = UUID.randomUUID();
        Instant now = Instant.parse("2026-12-24T02:00:00Z");
        service.setClock(Clock.fixed(now, ZoneOffset.UTC));

        OffsetDateTime start = OffsetDateTime.ofInstant(now.minusSeconds(60), ZoneOffset.UTC);
        OffsetDateTime end = OffsetDateTime.ofInstant(now.plusSeconds(3600), ZoneOffset.UTC);

        when(store.option(serviceId, optionId)).thenReturn(new FlashSaleStore.Option(
                serviceId, optionId, vendorId, new BigDecimal("500000"), "PER_PACKAGE", "Tour", null, true
        ));

        // Invalid maxPerUser <= 0 or > quota
        Terms zeroPerUser = new Terms(serviceId, optionId, new BigDecimal("25000"), start, end, 10, new BigDecimal("250000"), 0);
        assertThatThrownBy(() -> service.create(zeroPerUser, actorId))
                .isInstanceOf(FlashSaleException.class)
                .hasMessageContaining("INVALID_FLASH_SALE_TERMS");

        Terms overQuotaPerUser = new Terms(serviceId, optionId, new BigDecimal("25000"), start, end, 5, new BigDecimal("125000"), 6);
        assertThatThrownBy(() -> service.create(overQuotaPerUser, actorId))
                .isInstanceOf(FlashSaleException.class)
                .hasMessageContaining("INVALID_FLASH_SALE_TERMS");

        // Valid maxPerUser = 2 on enabled sale
        Policy policy = new Policy(null, vendorId, 1, new BigDecimal("0.10"), new BigDecimal("0.80"),
                BigDecimal.ZERO, BigDecimal.ZERO, "PLATFORM_CONFIG");
        UUID saleId = UUID.randomUUID();
        FlashSale enabledLimited = new FlashSale(
                saleId, serviceId, optionId, "DRAFT",
                new BigDecimal("25000"), start.toInstant(), end.toInstant(),
                10, new BigDecimal("250000"), null, null, actorId, null, null, 2
        ).enabled(new BigDecimal("500000"), policy);
        when(store.sale(saleId, true)).thenReturn(enabledLimited);
        when(store.enabledSales()).thenReturn(List.of(enabledLimited));
        when(store.usage(saleId)).thenReturn(FlashSaleStore.Usage.empty());
        when(store.usageByCustomer(saleId, customerId)).thenReturn(1);
        when(store.usageByCustomerForSales(any(), eq(customerId))).thenReturn(java.util.Map.of(saleId, 1));
        when(store.enabledSalesByServiceIds(any())).thenReturn(java.util.Map.of(serviceId, List.of(enabledLimited)));

        var offers = service.active();
        assertThat(offers).hasSize(1);
        assertThat(offers.get(0).maxPerUser()).isEqualTo(2);
        assertThat(offers.get(0).userRemaining()).isNull();

        var customerOffers = service.activeForCustomer(customerId);
        assertThat(customerOffers).hasSize(1);
        assertThat(customerOffers.get(0).userUsed()).isEqualTo(1);
        assertThat(customerOffers.get(0).userRemaining()).isEqualTo(1);

        when(store.usageByCustomerForSales(any(), eq(customerId))).thenReturn(java.util.Map.of(saleId, 2));
        var exhaustedOffers = service.activeForServices(List.of(serviceId), customerId);
        assertThat(exhaustedOffers).hasSize(1);
        assertThat(exhaustedOffers.get(0).userUsed()).isEqualTo(2);
        assertThat(exhaustedOffers.get(0).userRemaining()).isEqualTo(0);

        // Requesting 2 when already used 1 (1 + 2 > 2) fails with FLASH_SALE_USER_LIMIT_EXCEEDED
        assertThatThrownBy(() -> service.reserve(
                saleId, serviceId, optionId, new BigDecimal("500000"), "PER_PACKAGE",
                2, UUID.randomUUID(), UUID.randomUUID(), customerId))
                .isInstanceOf(FlashSaleException.class)
                .hasMessageContaining("FLASH_SALE_USER_LIMIT_EXCEEDED");

        // Requesting 1 when already used 1 (1 + 1 == 2) succeeds
        UUID bookingId = UUID.randomUUID();
        UUID itemId = UUID.randomUUID();
        var ok = service.reserve(
                saleId, serviceId, optionId, new BigDecimal("500000"), "PER_PACKAGE",
                1, bookingId, itemId, customerId);
        assertThat(ok.quantity()).isEqualTo(1);
        verify(store).allocate(saleId, bookingId, itemId, customerId, "PER_PACKAGE", ok);
    }

    @Test
    void createFlashSaleRejectsFractionalVndSubsidyAndBudget() {
        UUID actorId = UUID.randomUUID();
        UUID serviceId = UUID.randomUUID();
        UUID optionId = UUID.randomUUID();
        Instant now = Instant.parse("2026-12-24T02:00:00Z");
        service.setClock(Clock.fixed(now, ZoneOffset.UTC));

        OffsetDateTime start = OffsetDateTime.ofInstant(now.minusSeconds(60), ZoneOffset.UTC);
        OffsetDateTime end = OffsetDateTime.ofInstant(now.plusSeconds(3600), ZoneOffset.UTC);

        Terms fractionalSubsidy = new Terms(serviceId, optionId, new BigDecimal("25000.50"), start, end, 10, new BigDecimal("250000"), null);
        assertThatThrownBy(() -> service.create(fractionalSubsidy, actorId))
                .isInstanceOf(FlashSaleException.class)
                .hasMessageContaining("INVALID_MONEY_PRECISION");

        Terms fractionalBudget = new Terms(serviceId, optionId, new BigDecimal("25000"), start, end, 10, new BigDecimal("250000.25"), null);
        assertThatThrownBy(() -> service.create(fractionalBudget, actorId))
                .isInstanceOf(FlashSaleException.class)
                .hasMessageContaining("INVALID_MONEY_PRECISION");
    }
}
