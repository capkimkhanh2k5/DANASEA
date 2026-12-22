package com.danasea.backend.modules.order.infrastructure.config;

import java.net.URI;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.Set;

import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;

import com.danasea.backend.configs.properties.VNPayProperties;
import com.danasea.backend.modules.booking.application.usecases.ExpireBookingHoldUseCase;
import com.danasea.backend.modules.order.application.OrderPaymentService;
import com.danasea.backend.modules.order.application.VNPaySandboxVerifier;
import com.danasea.backend.modules.order.domain.models.MasterOrderStatus;
import com.danasea.backend.modules.order.domain.models.PaymentProvider;
import com.danasea.backend.modules.order.domain.models.PaymentStatus;
import com.danasea.backend.modules.order.infrastructure.adapters.VNPayPaymentAdapter;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaMasterOrderRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaPaymentRepository;

@Configuration(proxyBeanMethods = false)
public class VNPaySandboxConfig {
    private record Endpoints(String pay, String api) {}

    // Match the entire pair, never two independently allowed URLs.
    private static final Set<Endpoints> SANDBOX = Set.of(
            new Endpoints("https://sandbox.vnpayment.vn/paymentv2/vpcpay.html",
                    "https://sandbox.vnpayment.vn/merchant_webapi/api/transaction"),
            new Endpoints("https://sandbox.vnpaytest.vn/paymentv2/vpcpay.html",
                    "https://sandbox.vnpaytest.vn/merchant_webapi/api/transaction"));

    static boolean enabled(Environment env, VNPayProperties gateway) {
        var configured = new Endpoints(env.getProperty("VNPAY_PAY_URL"), env.getProperty("APP_VNPAY_API_URL"));
        // Do not allow a missing variable, a property default or a conflicting override to enable Return.
        if (!SANDBOX.contains(configured)
                || !configured.equals(new Endpoints(gateway.payUrl(), gateway.apiUrl()))) return false;
        try {
            URI redirect = URI.create(gateway.returnUrl());
            return redirect.getHost() != null && redirect.getUserInfo() == null
                    && redirect.getQuery() == null && redirect.getFragment() == null
                    && ("https".equals(redirect.getScheme()) || "http".equals(redirect.getScheme()))
                    && "/payment/vnpay-return".equals(redirect.getRawPath());
        } catch (IllegalArgumentException ex) {
            return false;
        }
    }

    @Bean
    VNPaySandboxVerifier sandboxVerifier(Environment env, VNPayProperties gateway, VNPayPaymentAdapter adapter,
            JpaPaymentRepository payments, JpaMasterOrderRepository orders, OrderPaymentService service) {
        return new VNPaySandboxVerifier(enabled(env, gateway),
                gateway, adapter, payments, orders, service);
    }

    // Local installs can disable all scheduled jobs. Never start a second expiry job on a normal server.
    @Configuration(proxyBeanMethods = false)
    @ConditionalOnProperty(name = "app.scheduler.enabled", havingValue = "false")
    static class LocalExpiry {
        @Bean
        ThreadPoolTaskScheduler sandboxExpiryScheduler() {
            return new ThreadPoolTaskScheduler();
        }

        @Bean
        ApplicationRunner sandboxExpiry(Environment env, ThreadPoolTaskScheduler sandboxExpiryScheduler,
                VNPaySandboxVerifier verifier, JpaPaymentRepository payments,
                JpaMasterOrderRepository orders, ExpireBookingHoldUseCase expire) {
            return args -> {
                if (!verifier.isEnabled()) return;
                var since = OffsetDateTime.parse(env.getProperty("APP_SANDBOX_SINCE", OffsetDateTime.now().toString()));
                sandboxExpiryScheduler.scheduleWithFixedDelay(() -> {
                    var now = OffsetDateTime.now();
                    for (var payment : payments.findExpiredActiveAttempts(PaymentStatus.PENDING,
                            MasterOrderStatus.PENDING_PAYMENT, now)) {
                        if (payment.getProvider() != PaymentProvider.VNPAY || payment.getCreatedAt() == null
                                || payment.getCreatedAt().isBefore(since) || !verifier.matchesIntent(payment)) continue;
                        orders.findById(payment.getMasterOrderId()).ifPresent(order -> {
                            if (order.getBookingId() != null) expire.execute(order.getBookingId(), now);
                        });
                    }
                }, Duration.ofSeconds(15));
            };
        }
    }
}
