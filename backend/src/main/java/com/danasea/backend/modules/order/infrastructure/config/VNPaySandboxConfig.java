package com.danasea.backend.modules.order.infrastructure.config;

import java.net.URI;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.Arrays;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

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
import com.danasea.backend.modules.order.infrastructure.persistence.entities.MasterOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.PaymentJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaMasterOrderRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaPaymentRepository;

import lombok.extern.slf4j.Slf4j;

@Slf4j
@Configuration(proxyBeanMethods = false)
public class VNPaySandboxConfig {
    private record Endpoints(String pay, String api) {}

    // Match the entire pair, never two independently allowed URLs.
    private static final Set<Endpoints> SANDBOX = Set.of(
            new Endpoints("https://sandbox.vnpayment.vn/paymentv2/vpcpay.html",
                    "https://sandbox.vnpayment.vn/merchant_webapi/api/transaction"),
            new Endpoints("https://sandbox.vnpaytest.vn/paymentv2/vpcpay.html",
                    "https://sandbox.vnpaytest.vn/merchant_webapi/api/transaction"));

    static String disabledReason(Environment env, VNPayProperties gateway) {
        String flag = env.getProperty("APP_VNPAY_SANDBOX_RETURN_ENABLED");
        if (flag == null) {
            flag = env.getProperty("app.payment.vnpay.sandbox-return-enabled");
        }
        String normalizedFlag = flag == null ? "" : flag.trim();
        boolean prodProfile = Arrays.asList(env.getActiveProfiles()).contains("prod");
        if ("false".equalsIgnoreCase(normalizedFlag)) {
            return "explicitly_disabled";
        }
        if (prodProfile) {
            if (!"true".equalsIgnoreCase(normalizedFlag)) {
                return "prod_profile_requires_explicit_flag";
            }
        } else if (!normalizedFlag.isEmpty() && !"true".equalsIgnoreCase(normalizedFlag)) {
            return "invalid_flag_value";
        }

        var configured = new Endpoints(env.getProperty("VNPAY_PAY_URL"), env.getProperty("APP_VNPAY_API_URL"));
        // Do not allow a missing variable, a property default or a conflicting override to enable Return.
        if (!SANDBOX.contains(configured)
                || !configured.equals(new Endpoints(gateway.payUrl(), gateway.apiUrl()))) {
            return "sandbox_endpoints_not_matched";
        }
        try {
            URI redirect = URI.create(gateway.returnUrl());
            boolean validRedirect = redirect.getHost() != null && redirect.getUserInfo() == null
                    && redirect.getQuery() == null && redirect.getFragment() == null
                    && ("https".equals(redirect.getScheme()) || "http".equals(redirect.getScheme()))
                    && "/payment/vnpay-return".equals(redirect.getRawPath());
            return validRedirect ? null : "invalid_return_url";
        } catch (IllegalArgumentException ex) {
            return "invalid_return_url";
        }
    }

    static boolean enabled(Environment env, VNPayProperties gateway) {
        return disabledReason(env, gateway) == null;
    }

    static OffsetDateTime resolveSandboxSince(Environment env, OffsetDateTime fallback) {
        String raw = env.getProperty("APP_SANDBOX_SINCE");
        if (raw == null || raw.isBlank()) {
            return fallback;
        }
        try {
            return OffsetDateTime.parse(raw.trim());
        } catch (DateTimeParseException ex) {
            log.warn("Invalid APP_SANDBOX_SINCE value '{}'; falling back to {}", raw, fallback);
            return fallback;
        }
    }

    static void sweepExpiredSandboxHolds(
            OffsetDateTime since,
            OffsetDateTime now,
            VNPaySandboxVerifier verifier,
            JpaPaymentRepository payments,
            JpaMasterOrderRepository orders,
            ExpireBookingHoldUseCase expire) {
        var candidates = payments.findExpiredActiveAttempts(
                        PaymentStatus.PENDING, MasterOrderStatus.PENDING_PAYMENT, now)
                .stream()
                .filter(payment -> payment.getProvider() == PaymentProvider.VNPAY
                        && payment.getCreatedAt() != null
                        && !payment.getCreatedAt().isBefore(since)
                        && verifier.matchesIntent(payment))
                .toList();
        if (candidates.isEmpty()) {
            return;
        }
        Set<UUID> orderIds = candidates.stream()
                .map(PaymentJpaEntity::getMasterOrderId)
                .collect(Collectors.toSet());
        Map<UUID, MasterOrderJpaEntity> orderMap = orders.findAllById(orderIds).stream()
                .collect(Collectors.toMap(MasterOrderJpaEntity::getId, Function.identity(), (a, b) -> a));

        for (var payment : candidates) {
            var order = orderMap.get(payment.getMasterOrderId());
            if (order == null || order.getBookingId() == null) {
                continue;
            }
            try {
                expire.execute(order.getBookingId(), now);
            } catch (RuntimeException ex) {
                log.warn("Failed to expire sandbox VNPay booking {} for order {}: {}",
                        order.getBookingId(), order.getId(), ex.getMessage());
            }
        }
    }

    @Bean
    VNPaySandboxVerifier sandboxVerifier(Environment env, VNPayProperties gateway, VNPayPaymentAdapter adapter,
            JpaPaymentRepository payments, JpaMasterOrderRepository orders, OrderPaymentService service) {
        String reason = disabledReason(env, gateway);
        boolean active = reason == null;
        if (active) {
            log.info("VNPay sandbox return verification is ENABLED (payUrl={}, returnPath=/payment/vnpay-return)",
                    gateway.payUrl());
        } else {
            log.warn("VNPay sandbox return verification is DISABLED (reason={}, activeProfiles={})",
                    reason, Arrays.toString(env.getActiveProfiles()));
        }
        return new VNPaySandboxVerifier(active,
                gateway, adapter, payments, orders, service);
    }

    // Local installs can disable all scheduled jobs. Never start a second expiry job on a normal server.
    @Configuration(proxyBeanMethods = false)
    @ConditionalOnProperty(name = "app.scheduler.enabled", havingValue = "false")
    static class LocalExpiry {
        @Bean
        ThreadPoolTaskScheduler sandboxExpiryScheduler() {
            var scheduler = new ThreadPoolTaskScheduler();
            scheduler.setPoolSize(1);
            scheduler.setThreadNamePrefix("danasea-sandbox-expiry-");
            scheduler.setWaitForTasksToCompleteOnShutdown(true);
            scheduler.setAwaitTerminationSeconds(15);
            scheduler.setDaemon(true);
            return scheduler;
        }

        @Bean
        ApplicationRunner sandboxExpiry(Environment env, ThreadPoolTaskScheduler sandboxExpiryScheduler,
                VNPaySandboxVerifier verifier, JpaPaymentRepository payments,
                JpaMasterOrderRepository orders, ExpireBookingHoldUseCase expire) {
            return args -> {
                if (!verifier.isEnabled()) return;
                var since = resolveSandboxSince(env, OffsetDateTime.now());
                sandboxExpiryScheduler.scheduleWithFixedDelay(
                        () -> sweepExpiredSandboxHolds(since, OffsetDateTime.now(), verifier, payments, orders, expire),
                        Duration.ofSeconds(15));
            };
        }
    }
}
