package com.danasea.backend.modules.order.infrastructure.config;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

import com.danasea.backend.configs.properties.VNPayProperties;
import com.danasea.backend.modules.booking.application.usecases.ExpireBookingHoldUseCase;
import com.danasea.backend.modules.order.application.OrderPaymentService;
import com.danasea.backend.modules.order.application.VNPaySandboxVerifier;
import com.danasea.backend.modules.order.domain.models.MasterOrderStatus;
import com.danasea.backend.modules.order.domain.models.PaymentProvider;
import com.danasea.backend.modules.order.domain.models.PaymentStatus;
import com.danasea.backend.modules.order.infrastructure.adapters.VNPayPaymentAdapter;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.MasterOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.PaymentJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaMasterOrderRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaPaymentRepository;

class VNPaySandboxConfigTest {
    private static final String PAY = "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html";
    private static final String API = "https://sandbox.vnpayment.vn/merchant_webapi/api/transaction";
    private static final String ALT_PAY = "https://sandbox.vnpaytest.vn/paymentv2/vpcpay.html";
    private static final String ALT_API = "https://sandbox.vnpaytest.vn/merchant_webapi/api/transaction";
    private static final String RETURN = "https://demo.example.invalid/payment/vnpay-return";

    private MockEnvironment env(String pay, String api) {
        return new MockEnvironment().withProperty("VNPAY_PAY_URL", pay).withProperty("APP_VNPAY_API_URL", api);
    }

    private boolean enabled(String pay, String api) {
        return VNPaySandboxConfig.enabled(env(pay, api), new VNPayProperties("TEST", "unused", pay, RETURN, api));
    }

    @Test
    void onlyCompletePairsEnableReturn() {
        assertTrue(enabled(PAY, API));
        assertTrue(enabled(ALT_PAY, ALT_API));
        assertFalse(enabled(PAY, ALT_API));
        assertFalse(enabled(ALT_PAY, API));
        assertFalse(enabled(PAY.replace("sandbox.", "pay."), API.replace("sandbox.", "pay.")));
        assertFalse(enabled(PAY.replace("vnpayment.vn", "example.invalid"),
                API.replace("vnpayment.vn", "example.invalid")));
    }

    @Test
    void prodProfileFailsClosedUnlessExplicitlyEnabledAndKillSwitchWorksEverywhere() {
        var config = new VNPayProperties("TEST", "unused", PAY, RETURN, API);
        var prodEnv = env(PAY, API);
        prodEnv.setActiveProfiles("prod");
        assertFalse(VNPaySandboxConfig.enabled(prodEnv, config));

        prodEnv.setProperty("APP_VNPAY_SANDBOX_RETURN_ENABLED", "true");
        assertTrue(VNPaySandboxConfig.enabled(prodEnv, config));

        prodEnv.setProperty("APP_VNPAY_SANDBOX_RETURN_ENABLED", "false");
        assertFalse(VNPaySandboxConfig.enabled(prodEnv, config));

        var nonProdDisabled = env(PAY, API).withProperty("APP_VNPAY_SANDBOX_RETURN_ENABLED", "false");
        assertFalse(VNPaySandboxConfig.enabled(nonProdDisabled, config));
    }

    @Test
    void disabledReasonReportsSafeDiagnosticReasonCodes() {
        var config = new VNPayProperties("TEST", "unused", PAY, RETURN, API);
        assertNull(VNPaySandboxConfig.disabledReason(env(PAY, API), config));

        var prodEnv = env(PAY, API);
        prodEnv.setActiveProfiles("prod");
        assertEquals("prod_profile_requires_explicit_flag", VNPaySandboxConfig.disabledReason(prodEnv, config));

        prodEnv.setProperty("APP_VNPAY_SANDBOX_RETURN_ENABLED", "false");
        assertEquals("explicitly_disabled", VNPaySandboxConfig.disabledReason(prodEnv, config));

        var invalidFlag = env(PAY, API).withProperty("APP_VNPAY_SANDBOX_RETURN_ENABLED", "yes");
        assertEquals("invalid_flag_value", VNPaySandboxConfig.disabledReason(invalidFlag, config));

        assertEquals("sandbox_endpoints_not_matched",
                VNPaySandboxConfig.disabledReason(env(PAY, ALT_API), config));

        assertEquals("invalid_return_url",
                VNPaySandboxConfig.disabledReason(env(PAY, API),
                        new VNPayProperties("TEST", "unused", PAY, RETURN + "?bad", API)));
    }

    @Test
    void sandboxVerifierFactoryBuildsEnabledAndDisabledBeans() {
        var config = new VNPayProperties("TEST", "unused", PAY, RETURN, API);
        var subject = new VNPaySandboxConfig();
        var adapter = mock(VNPayPaymentAdapter.class);
        var payments = mock(JpaPaymentRepository.class);
        var orders = mock(JpaMasterOrderRepository.class);
        var service = mock(OrderPaymentService.class);

        assertTrue(subject.sandboxVerifier(env(PAY, API), config, adapter, payments, orders, service).isEnabled());

        var prodEnv = env(PAY, API);
        prodEnv.setActiveProfiles("prod");
        assertFalse(subject.sandboxVerifier(prodEnv, config, adapter, payments, orders, service).isEnabled());
    }

    @Test
    void defaultsAndOverridesCannotEnableFallback() {
        var config = new VNPayProperties("TEST", "unused", PAY, RETURN, API);
        assertFalse(VNPaySandboxConfig.enabled(new MockEnvironment().withProperty("VNPAY_PAY_URL", PAY), config));
        assertFalse(VNPaySandboxConfig.enabled(new MockEnvironment().withProperty("APP_VNPAY_API_URL", API), config));
        assertFalse(enabled(PAY, ""));
        assertFalse(VNPaySandboxConfig.enabled(env(ALT_PAY, ALT_API), config));
        assertFalse(VNPaySandboxConfig.enabled(env(PAY, API),
                new VNPayProperties("TEST", "unused", PAY, RETURN + "?bad", API)));
    }

    @Test
    void rejectLookalikesAndNonExactUrls() {
        for (String url : new String[]{PAY, API}) {
            for (String altered : new String[]{url.replace("https:", "http:"), url.replace(".vn/", ".vn.invalid/"),
                    url.replace("sandbox.", "user@sandbox."), url.replace(".vn/", ".vn:443/"),
                    url + "?test", url + "#fragment", url + "/", url + " "}) {
                assertFalse(url.equals(PAY) ? enabled(altered, API) : enabled(PAY, altered));
            }
        }
    }

    @Test
    void resolveSandboxSinceFallsBackSafelyOnBlankOrMalformedInput() {
        OffsetDateTime fallback = OffsetDateTime.parse("2026-12-22T09:00:00+07:00");
        assertEquals(fallback, VNPaySandboxConfig.resolveSandboxSince(new MockEnvironment(), fallback));
        assertEquals(fallback, VNPaySandboxConfig.resolveSandboxSince(
                new MockEnvironment().withProperty("APP_SANDBOX_SINCE", ""), fallback));
        assertEquals(fallback, VNPaySandboxConfig.resolveSandboxSince(
                new MockEnvironment().withProperty("APP_SANDBOX_SINCE", "not-a-timestamp"), fallback));

        OffsetDateTime configured = OffsetDateTime.parse("2026-12-22T08:00:00+07:00");
        assertEquals(configured, VNPaySandboxConfig.resolveSandboxSince(
                new MockEnvironment().withProperty("APP_SANDBOX_SINCE", configured.toString()), fallback));
    }

    @Test
    void sweepExpiredSandboxHoldsBatchesOrdersAndIsolatesFailures() {
        var since = OffsetDateTime.parse("2026-12-22T08:00:00+07:00");
        var now = OffsetDateTime.parse("2026-12-22T10:00:00+07:00");
        var verifier = mock(VNPaySandboxVerifier.class);
        var payments = mock(JpaPaymentRepository.class);
        var orders = mock(JpaMasterOrderRepository.class);
        var expire = mock(ExpireBookingHoldUseCase.class);

        var p1 = payment(PaymentProvider.VNPAY, since.plusMinutes(5));
        var p2 = payment(PaymentProvider.VNPAY, since.plusMinutes(10));
        var old = payment(PaymentProvider.VNPAY, since.minusMinutes(1));
        var payos = payment(PaymentProvider.PAYOS, since.plusMinutes(5));

        when(payments.findExpiredActiveAttempts(PaymentStatus.PENDING, MasterOrderStatus.PENDING_PAYMENT, now))
                .thenReturn(List.of(p1, p2, old, payos));
        when(verifier.matchesIntent(p1)).thenReturn(true);
        when(verifier.matchesIntent(p2)).thenReturn(true);

        var order1 = order(p1.getMasterOrderId(), UUID.randomUUID());
        var order2 = order(p2.getMasterOrderId(), UUID.randomUUID());
        when(orders.findAllById(anyCollection())).thenReturn(List.of(order1, order2));
        doThrow(new RuntimeException("transient lock error")).when(expire).execute(order1.getBookingId(), now);

        VNPaySandboxConfig.sweepExpiredSandboxHolds(since, now, verifier, payments, orders, expire);

        verify(orders, times(1)).findAllById(anyCollection());
        verify(expire).execute(order1.getBookingId(), now);
        verify(expire).execute(order2.getBookingId(), now);

        // Empty candidates skip order lookup completely.
        when(payments.findExpiredActiveAttempts(PaymentStatus.PENDING, MasterOrderStatus.PENDING_PAYMENT, now))
                .thenReturn(List.of(old, payos));
        var emptyOrders = mock(JpaMasterOrderRepository.class);
        VNPaySandboxConfig.sweepExpiredSandboxHolds(since, now, verifier, payments, emptyOrders, expire);
        verifyNoInteractions(emptyOrders);
    }

    private PaymentJpaEntity payment(PaymentProvider provider, OffsetDateTime createdAt) {
        var entity = new PaymentJpaEntity();
        entity.setId(UUID.randomUUID());
        entity.setMasterOrderId(UUID.randomUUID());
        entity.setProvider(provider);
        entity.setCreatedAt(createdAt);
        return entity;
    }

    private MasterOrderJpaEntity order(UUID id, UUID bookingId) {
        var order = new MasterOrderJpaEntity();
        order.setId(id);
        order.setBookingId(bookingId);
        return order;
    }
}
