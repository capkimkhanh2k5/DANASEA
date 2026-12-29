package com.danasea.backend.modules.order.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.transaction.PlatformTransactionManager;

import com.danasea.backend.configs.properties.PaymentProperties;
import com.danasea.backend.modules.audit.application.api.AuditLogInternalApi;
import com.danasea.backend.modules.booking.application.dtos.ConfirmBookingCommand;
import com.danasea.backend.modules.booking.application.usecases.ConfirmBookingUseCase;
import com.danasea.backend.modules.booking.infrastructure.persistence.repositories.JpaBookingRepository;
import com.danasea.backend.modules.order.application.usecases.CreatePaymentIntentUseCase;
import com.danasea.backend.modules.order.domain.models.MasterOrderStatus;
import com.danasea.backend.modules.order.domain.models.PaymentAttemptState;
import com.danasea.backend.modules.order.domain.models.PaymentProvider;
import com.danasea.backend.modules.order.domain.models.PaymentStatus;
import com.danasea.backend.modules.order.domain.models.SubOrderStatus;
import com.danasea.backend.modules.order.domain.ports.PaymentCaptureResult;
import com.danasea.backend.modules.order.domain.ports.PaymentGatewayPort;
import com.danasea.backend.modules.order.domain.services.RefundPolicyEngine;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.MasterOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.PaymentJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.SubOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaMasterOrderRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaPaymentRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaRefundRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaSubOrderRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceSlotRepository;
import com.danasea.backend.modules.vendor.application.api.VendorInternalApi;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;
import org.springframework.web.client.ResourceAccessException;

@ExtendWith(MockitoExtension.class)
@DisplayName("OrderPaymentService Reconciliation Unit Tests")
class OrderPaymentReconciliationTest {

    @Mock private JpaBookingRepository bookingRepository;
    @Mock private JpaMasterOrderRepository masterOrderRepository;
    @Mock private JpaSubOrderRepository subOrderRepository;
    @Mock private JpaPaymentRepository paymentRepository;
    @Mock private JpaRefundRepository refundRepository;
    @Mock private JpaServiceSlotRepository serviceSlotRepository;
    @Mock private VendorInternalApi vendorInternalApi;
    @Mock private ConfirmBookingUseCase confirmBookingUseCase;
    @Mock private CreatePaymentIntentUseCase createPaymentIntentUseCase;
    @Mock private PaymentGatewayPort paymentGatewayPort;
    @Mock private AuditLogInternalApi auditLogInternalApi;
    @Mock private PlatformTransactionManager transactionManager;

    private OrderPaymentService service;

    @BeforeEach
    void setUp() {
        PaymentWebhookSigner signer = new PaymentWebhookSigner(new PaymentProperties(
                "test-payment-webhook-secret-minimum-256-bits-long"));
        service = new OrderPaymentService(
                bookingRepository,
                masterOrderRepository,
                subOrderRepository,
                paymentRepository,
                refundRepository,
                serviceSlotRepository,
                vendorInternalApi,
                new RefundPolicyEngine(),
                signer,
                confirmBookingUseCase,
                JsonMapper.builder().build(),
                createPaymentIntentUseCase,
                null,
                paymentGatewayPort,
                transactionManager,
                auditLogInternalApi
        );
    }

    @Test
    @DisplayName("Should return false when payment not found or not pending")
    void shouldReturnFalseWhenPaymentNotFoundOrNotPending() {
        UUID paymentId = UUID.randomUUID();
        when(paymentRepository.findByIdForUpdate(paymentId)).thenReturn(Optional.empty());

        boolean result = service.reconcilePayment(paymentId);
        assertThat(result).isFalse();

        PaymentJpaEntity successPayment = new PaymentJpaEntity();
        successPayment.setId(paymentId);
        successPayment.setStatus(PaymentStatus.SUCCESS);
        when(paymentRepository.findByIdForUpdate(paymentId)).thenReturn(Optional.of(successPayment));

        result = service.reconcilePayment(paymentId);
        assertThat(result).isFalse();
    }

    @Test
    @DisplayName("VNPay: queryPayment returns COMPLETED -> should update to SUCCESS and record audit")
    void reconcileVNPay_WhenCompleted_ShouldUpdateToSuccess() {
        UUID paymentId = UUID.randomUUID();
        UUID orderId = UUID.randomUUID();
        UUID bookingId = UUID.randomUUID();
        UUID customerId = UUID.randomUUID();

        PaymentJpaEntity payment = new PaymentJpaEntity();
        payment.setId(paymentId);
        payment.setMasterOrderId(orderId);
        payment.setAmount(BigDecimal.valueOf(500000));
        payment.setProviderAmount(BigDecimal.valueOf(500000));
        payment.setProviderCurrency("VND");
        payment.setStatus(PaymentStatus.PENDING);
        payment.setProvider(PaymentProvider.VNPAY);
        payment.setProviderOrderId("VNP-ORD-001");
        payment.setProviderTransactionDate("20261009100000");

        MasterOrderJpaEntity order = new MasterOrderJpaEntity();
        order.setId(orderId);
        order.setBookingId(bookingId);
        order.setCustomerId(customerId);
        order.setTotalAmount(BigDecimal.valueOf(500000));
        order.setStatus(MasterOrderStatus.PENDING_PAYMENT);

        SubOrderJpaEntity subOrder = new SubOrderJpaEntity();
        subOrder.setId(UUID.randomUUID());
        subOrder.setMasterOrderId(orderId);
        subOrder.setStatus(SubOrderStatus.PENDING);

        when(paymentRepository.findByIdForUpdate(paymentId)).thenReturn(Optional.of(payment));
        when(paymentGatewayPort.queryPayment(eq(PaymentProvider.VNPAY), eq("VNP-ORD-001"), eq("20261009100000")))
                .thenReturn(new PaymentCaptureResult(true, "VNP-TXN-8888", BigDecimal.valueOf(500000), "VND", "COMPLETED", "Success"));
        when(masterOrderRepository.findByIdForUpdate(orderId)).thenReturn(Optional.of(order));
        when(subOrderRepository.findByMasterOrderId(orderId)).thenReturn(List.of(subOrder));

        boolean reconciled = service.reconcilePayment(paymentId);

        assertThat(reconciled).isTrue();
        assertThat(payment.getStatus()).isEqualTo(PaymentStatus.SUCCESS);
        assertThat(payment.getProviderTransactionId()).isEqualTo("VNP-TXN-8888");
        assertThat(order.getStatus()).isEqualTo(MasterOrderStatus.PAID);
        assertThat(subOrder.getStatus()).isEqualTo(SubOrderStatus.CONFIRMED);

        verify(paymentRepository).save(payment);
        verify(masterOrderRepository).save(order);
        verify(confirmBookingUseCase).execute(new ConfirmBookingCommand(bookingId, customerId));
        verify(auditLogInternalApi).recordTransactionalAuditLog(
                isNull(),
                eq("RECONCILE_PAYMENT_SUCCESS"),
                eq("PAYMENT"),
                eq(paymentId),
                anyString()
        );
    }

    @Test
    @DisplayName("VNPay: queryPayment returns FAILED -> should update to FAILED and record audit")
    void reconcileVNPay_WhenFailed_ShouldUpdateToFailed() {
        UUID paymentId = UUID.randomUUID();
        UUID orderId = UUID.randomUUID();

        PaymentJpaEntity payment = new PaymentJpaEntity();
        payment.setId(paymentId);
        payment.setMasterOrderId(orderId);
        payment.setAmount(BigDecimal.valueOf(500000));
        payment.setProviderAmount(BigDecimal.valueOf(500000));
        payment.setProviderCurrency("VND");
        payment.setStatus(PaymentStatus.PENDING);
        payment.setProvider(PaymentProvider.VNPAY);
        payment.setProviderOrderId("VNP-ORD-002");
        payment.setProviderTransactionDate("20261009100000");

        MasterOrderJpaEntity order = new MasterOrderJpaEntity();
        order.setId(orderId);
        when(masterOrderRepository.findByIdForUpdate(orderId)).thenReturn(Optional.of(order));
        when(paymentRepository.findByIdForUpdate(paymentId)).thenReturn(Optional.of(payment));
        when(paymentGatewayPort.queryPayment(eq(PaymentProvider.VNPAY), eq("VNP-ORD-002"), eq("20261009100000")))
                .thenReturn(new PaymentCaptureResult(false, null, null, null, "FAILED", "Payment cancelled by customer"));

        boolean reconciled = service.reconcilePayment(paymentId);

        assertThat(reconciled).isTrue();
        assertThat(payment.getStatus()).isEqualTo(PaymentStatus.FAILED);
        assertThat(payment.getLastError()).contains("GATEWAY_PAYMENT_FAILED");

        verify(paymentRepository).save(payment);
        verify(auditLogInternalApi).recordTransactionalAuditLog(
                isNull(),
                eq("RECONCILE_PAYMENT_FAILED"),
                eq("PAYMENT"),
                eq(paymentId),
                anyString()
        );
    }

    @Test
    @DisplayName("PayPal: queryPayment returns COMPLETED -> should update to SUCCESS and record audit")
    void reconcilePayPal_WhenCompleted_ShouldUpdateToSuccess() {
        UUID paymentId = UUID.randomUUID();
        UUID orderId = UUID.randomUUID();
        UUID bookingId = UUID.randomUUID();
        UUID customerId = UUID.randomUUID();

        PaymentJpaEntity payment = new PaymentJpaEntity();
        payment.setId(paymentId);
        payment.setMasterOrderId(orderId);
        payment.setAmount(BigDecimal.valueOf(50));
        payment.setProviderAmount(BigDecimal.valueOf(50));
        payment.setProviderCurrency("USD");
        payment.setStatus(PaymentStatus.PENDING);
        payment.setProvider(PaymentProvider.PAYPAL);
        payment.setProviderOrderId("PAYPAL-ORDER-999");

        MasterOrderJpaEntity order = new MasterOrderJpaEntity();
        order.setId(orderId);
        order.setBookingId(bookingId);
        order.setCustomerId(customerId);
        order.setTotalAmount(BigDecimal.valueOf(50));
        order.setStatus(MasterOrderStatus.PENDING_PAYMENT);

        when(paymentRepository.findByIdForUpdate(paymentId)).thenReturn(Optional.of(payment));
        when(paymentGatewayPort.queryPayment(eq(PaymentProvider.PAYPAL), eq("PAYPAL-ORDER-999"), isNull()))
                .thenReturn(new PaymentCaptureResult(true, "PAYPAL-CAPTURE-123", BigDecimal.valueOf(50), "USD", "COMPLETED", "Captured"));
        when(masterOrderRepository.findByIdForUpdate(orderId)).thenReturn(Optional.of(order));
        when(subOrderRepository.findByMasterOrderId(orderId)).thenReturn(List.of());

        boolean reconciled = service.reconcilePayment(paymentId);

        assertThat(reconciled).isTrue();
        assertThat(payment.getStatus()).isEqualTo(PaymentStatus.SUCCESS);
        assertThat(order.getStatus()).isEqualTo(MasterOrderStatus.PAID);

        verify(paymentRepository).save(payment);
        verify(masterOrderRepository).save(order);
        verify(auditLogInternalApi).recordTransactionalAuditLog(
                isNull(),
                eq("RECONCILE_PAYMENT_SUCCESS"),
                eq("PAYMENT"),
                eq(paymentId),
                anyString()
        );
    }

    @Test
    @DisplayName("Local expiry without gateway verification must remain pending")
    void expiredPaymentWithoutVerifiedGatewayOutcomeRemainsPending() {
        UUID paymentId = UUID.randomUUID();
        PaymentJpaEntity payment = new PaymentJpaEntity();
        payment.setId(paymentId);
        payment.setStatus(PaymentStatus.PENDING);
        payment.setProvider(PaymentProvider.VNPAY);
        payment.setExpiresAt(OffsetDateTime.now().minusMinutes(5));
        when(paymentRepository.findByIdForUpdate(paymentId)).thenReturn(Optional.of(payment));

        assertThat(service.reconcilePayment(paymentId)).isFalse();
        assertThat(payment.getStatus()).isEqualTo(PaymentStatus.PENDING);
        assertThat(payment.getLastError()).contains("AWAITING_VERIFICATION");
        assertThat(payment.getReconciliationNextAttemptAt()).isAfter(OffsetDateTime.now());
        verify(auditLogInternalApi).recordTransactionalAuditLog(isNull(), eq("RECONCILE_PAYMENT_PENDING"),
                eq("PAYMENT"), eq(paymentId), anyString());
    }
    private PaymentJpaEntity seedReviewPayment() {
        PaymentJpaEntity payment = new PaymentJpaEntity();
        payment.setId(UUID.randomUUID());
        payment.setMasterOrderId(UUID.randomUUID());
        payment.setProvider(PaymentProvider.VNPAY);
        payment.setProviderOrderId("review-original-payment");
        payment.setProviderTransactionDate("20261009100000");
        payment.setProviderAmount(new BigDecimal("500000"));
        payment.setProviderCurrency("VND");
        payment.setAmount(new BigDecimal("500000"));
        payment.setStatus(PaymentStatus.PENDING);
        when(paymentRepository.findByIdForUpdate(payment.getId())).thenReturn(Optional.of(payment));
        return payment;
    }

    private void stubReviewOrder(PaymentJpaEntity payment) {
        MasterOrderJpaEntity order = new MasterOrderJpaEntity();
        order.setId(payment.getMasterOrderId());
        order.setCustomerId(UUID.randomUUID());
        order.setBookingId(UUID.randomUUID());
        order.setTotalAmount(payment.getAmount());
        order.setStatus(MasterOrderStatus.PENDING_PAYMENT);
        when(masterOrderRepository.findByIdForUpdate(order.getId())).thenReturn(Optional.of(order));
    }

    @Test
    void reviewRejectsWrongProviderAmount() {
        var payment = seedReviewPayment();
        stubReviewOrder(payment);
        when(paymentGatewayPort.queryPayment(any(), anyString(), anyString()))
            .thenReturn(new PaymentCaptureResult(true, "review-txn", new BigDecimal("1"), "VND", "COMPLETED", "Success"));
        service.reconcilePayment(payment.getId());
        assertThat(payment.getStatus()).isEqualTo(PaymentStatus.PENDING);
    }

    @Test
    void reviewRejectsWrongProviderCurrency() {
        var payment = seedReviewPayment();
        stubReviewOrder(payment);
        when(paymentGatewayPort.queryPayment(any(), anyString(), anyString()))
            .thenReturn(new PaymentCaptureResult(true, "review-txn", payment.getProviderAmount(), "USD", "COMPLETED", "Success"));
        service.reconcilePayment(payment.getId());
        assertThat(payment.getStatus()).isEqualTo(PaymentStatus.PENDING);
    }

    @Test
    void reviewTimeoutAfterLocalExpiryRemainsPendingVerification() {
        var payment = seedReviewPayment();
        payment.setExpiresAt(OffsetDateTime.now().minusMinutes(1));
        when(paymentGatewayPort.queryPayment(any(), anyString(), anyString()))
            .thenThrow(new ResourceAccessException("Read timed out"));
        service.reconcilePayment(payment.getId());
        assertThat(payment.getStatus()).isEqualTo(PaymentStatus.PENDING);
        assertThat(payment.getLastError()).contains("AWAITING_VERIFICATION");
    }

    @Test
    @DisplayName("VNPay: null providerTransactionDate falls back to createdAt in Asia/Ho_Chi_Minh and backfills on COMPLETED")
    void reconcileVNPay_WhenTransactionDateNull_FallsBackToCreatedAtInVietnamZoneAndBackfillsOnSuccess() {
        UUID paymentId = UUID.randomUUID();
        UUID orderId = UUID.randomUUID();
        UUID bookingId = UUID.randomUUID();
        UUID customerId = UUID.randomUUID();

        PaymentJpaEntity payment = new PaymentJpaEntity();
        payment.setId(paymentId);
        payment.setMasterOrderId(orderId);
        payment.setAmount(BigDecimal.valueOf(500000));
        payment.setProviderAmount(BigDecimal.valueOf(500000));
        payment.setProviderCurrency("VND");
        payment.setStatus(PaymentStatus.PENDING);
        payment.setProvider(PaymentProvider.VNPAY);
        payment.setProviderOrderId("VNP-ORD-FALLBACK-OK");
        payment.setProviderTransactionDate(null);
        payment.setCreatedAt(OffsetDateTime.parse("2026-10-09T03:05:06Z"));

        MasterOrderJpaEntity order = new MasterOrderJpaEntity();
        order.setId(orderId);
        order.setBookingId(bookingId);
        order.setCustomerId(customerId);
        order.setTotalAmount(BigDecimal.valueOf(500000));
        order.setStatus(MasterOrderStatus.PENDING_PAYMENT);

        when(paymentRepository.findByIdForUpdate(paymentId)).thenReturn(Optional.of(payment));
        when(paymentGatewayPort.queryPayment(PaymentProvider.VNPAY, "VNP-ORD-FALLBACK-OK", "20261009100506"))
                .thenReturn(new PaymentCaptureResult(true, "VNP-TXN-FB-1", BigDecimal.valueOf(500000), "VND", "COMPLETED", "Success"));
        when(masterOrderRepository.findByIdForUpdate(orderId)).thenReturn(Optional.of(order));
        when(subOrderRepository.findByMasterOrderId(orderId)).thenReturn(List.of());

        boolean reconciled = service.reconcilePayment(paymentId);

        assertThat(reconciled).isTrue();
        assertThat(payment.getStatus()).isEqualTo(PaymentStatus.SUCCESS);
        assertThat(payment.getProviderTransactionDate()).isEqualTo("20261009100506");
        verify(paymentGatewayPort).queryPayment(PaymentProvider.VNPAY, "VNP-ORD-FALLBACK-OK", "20261009100506");
    }

    @Test
    @DisplayName("VNPay: blank providerTransactionDate falls back across UTC midnight and does not backfill on FAILED")
    void reconcileVNPay_WhenTransactionDateBlank_FallsBackAcrossUtcMidnightAndDoesNotBackfillOnFailure() {
        UUID paymentId = UUID.randomUUID();
        UUID orderId = UUID.randomUUID();

        PaymentJpaEntity payment = new PaymentJpaEntity();
        payment.setId(paymentId);
        payment.setMasterOrderId(orderId);
        payment.setAmount(BigDecimal.valueOf(500000));
        payment.setProviderAmount(BigDecimal.valueOf(500000));
        payment.setProviderCurrency("VND");
        payment.setStatus(PaymentStatus.PENDING);
        payment.setProvider(PaymentProvider.VNPAY);
        payment.setProviderOrderId("VNP-ORD-FALLBACK-FAIL");
        payment.setProviderTransactionDate("   ");
        payment.setCreatedAt(OffsetDateTime.parse("2026-10-09T18:30:00Z"));

        MasterOrderJpaEntity order = new MasterOrderJpaEntity();
        order.setId(orderId);

        when(paymentRepository.findByIdForUpdate(paymentId)).thenReturn(Optional.of(payment));
        when(paymentGatewayPort.queryPayment(PaymentProvider.VNPAY, "VNP-ORD-FALLBACK-FAIL", "20261010013000"))
                .thenReturn(new PaymentCaptureResult(false, null, null, null, "FAILED", "Cancelled"));
        when(masterOrderRepository.findByIdForUpdate(orderId)).thenReturn(Optional.of(order));

        boolean reconciled = service.reconcilePayment(paymentId);

        assertThat(reconciled).isTrue();
        assertThat(payment.getStatus()).isEqualTo(PaymentStatus.FAILED);
        assertThat(payment.getProviderTransactionDate()).isEqualTo("   ");
        verify(paymentGatewayPort).queryPayment(PaymentProvider.VNPAY, "VNP-ORD-FALLBACK-FAIL", "20261010013000");
    }

    @Test
    @DisplayName("VNPay: persisted providerTransactionDate takes precedence over createdAt and is trimmed")
    void reconcileVNPay_WhenTransactionDatePersisted_UsesTrimmedPersistedDateOverCreatedAt() {
        UUID paymentId = UUID.randomUUID();
        UUID orderId = UUID.randomUUID();
        UUID bookingId = UUID.randomUUID();
        UUID customerId = UUID.randomUUID();

        PaymentJpaEntity payment = new PaymentJpaEntity();
        payment.setId(paymentId);
        payment.setMasterOrderId(orderId);
        payment.setAmount(BigDecimal.valueOf(500000));
        payment.setProviderAmount(BigDecimal.valueOf(500000));
        payment.setProviderCurrency("VND");
        payment.setStatus(PaymentStatus.PENDING);
        payment.setProvider(PaymentProvider.VNPAY);
        payment.setProviderOrderId("VNP-ORD-PERSISTED");
        payment.setProviderTransactionDate(" 20261009100000 ");
        payment.setCreatedAt(OffsetDateTime.parse("2026-10-08T00:00:00Z"));

        MasterOrderJpaEntity order = new MasterOrderJpaEntity();
        order.setId(orderId);
        order.setBookingId(bookingId);
        order.setCustomerId(customerId);
        order.setTotalAmount(BigDecimal.valueOf(500000));
        order.setStatus(MasterOrderStatus.PENDING_PAYMENT);

        when(paymentRepository.findByIdForUpdate(paymentId)).thenReturn(Optional.of(payment));
        when(paymentGatewayPort.queryPayment(PaymentProvider.VNPAY, "VNP-ORD-PERSISTED", "20261009100000"))
                .thenReturn(new PaymentCaptureResult(true, "VNP-TXN-PERSISTED", BigDecimal.valueOf(500000), "VND", "COMPLETED", "Success"));
        when(masterOrderRepository.findByIdForUpdate(orderId)).thenReturn(Optional.of(order));
        when(subOrderRepository.findByMasterOrderId(orderId)).thenReturn(List.of());

        boolean reconciled = service.reconcilePayment(paymentId);

        assertThat(reconciled).isTrue();
        assertThat(payment.getStatus()).isEqualTo(PaymentStatus.SUCCESS);
        verify(paymentGatewayPort).queryPayment(PaymentProvider.VNPAY, "VNP-ORD-PERSISTED", "20261009100000");
    }

    @Test
    @DisplayName("VNPay: missing both providerTransactionDate and createdAt awaits verification without calling gateway")
    void reconcileVNPay_WhenTransactionDateAndCreatedAtMissing_AwaitsVerificationWithoutCallingGateway() {
        UUID paymentId = UUID.randomUUID();
        PaymentJpaEntity payment = new PaymentJpaEntity();
        payment.setId(paymentId);
        payment.setStatus(PaymentStatus.PENDING);
        payment.setProvider(PaymentProvider.VNPAY);
        payment.setProviderOrderId("VNP-ORD-NODATE");
        payment.setProviderTransactionDate(null);
        payment.setCreatedAt(null);

        when(paymentRepository.findByIdForUpdate(paymentId)).thenReturn(Optional.of(payment));

        boolean reconciled = service.reconcilePayment(paymentId);

        assertThat(reconciled).isFalse();
        assertThat(payment.getStatus()).isEqualTo(PaymentStatus.PENDING);
        assertThat(payment.getLastError())
                .contains("GATEWAY_QUERY_AWAITING_VERIFICATION")
                .contains("Persisted gateway reference and transaction date are required.");
        verifyNoInteractions(paymentGatewayPort);
    }

    @Test
    @DisplayName("PayPal: null providerTransactionDate does not trigger VNPay createdAt fallback")
    void reconcilePayPal_WhenTransactionDateNullAndCreatedAtPresent_PassesNullQueryDate() {
        UUID paymentId = UUID.randomUUID();
        UUID orderId = UUID.randomUUID();
        UUID bookingId = UUID.randomUUID();
        UUID customerId = UUID.randomUUID();

        PaymentJpaEntity payment = new PaymentJpaEntity();
        payment.setId(paymentId);
        payment.setMasterOrderId(orderId);
        payment.setAmount(BigDecimal.valueOf(50));
        payment.setProviderAmount(BigDecimal.valueOf(50));
        payment.setProviderCurrency("USD");
        payment.setStatus(PaymentStatus.PENDING);
        payment.setProvider(PaymentProvider.PAYPAL);
        payment.setProviderOrderId("PAYPAL-ORDER-NODATE");
        payment.setProviderTransactionDate(null);
        payment.setCreatedAt(OffsetDateTime.parse("2026-10-09T03:05:06Z"));

        MasterOrderJpaEntity order = new MasterOrderJpaEntity();
        order.setId(orderId);
        order.setBookingId(bookingId);
        order.setCustomerId(customerId);
        order.setTotalAmount(BigDecimal.valueOf(50));
        order.setStatus(MasterOrderStatus.PENDING_PAYMENT);

        when(paymentRepository.findByIdForUpdate(paymentId)).thenReturn(Optional.of(payment));
        when(paymentGatewayPort.queryPayment(eq(PaymentProvider.PAYPAL), eq("PAYPAL-ORDER-NODATE"), isNull()))
                .thenReturn(new PaymentCaptureResult(true, "PAYPAL-CAPTURE-NODATE", BigDecimal.valueOf(50), "USD", "COMPLETED", "Captured"));
        when(masterOrderRepository.findByIdForUpdate(orderId)).thenReturn(Optional.of(order));
        when(subOrderRepository.findByMasterOrderId(orderId)).thenReturn(List.of());

        boolean reconciled = service.reconcilePayment(paymentId);

        assertThat(reconciled).isTrue();
        assertThat(payment.getStatus()).isEqualTo(PaymentStatus.SUCCESS);
        assertThat(payment.getProviderTransactionDate()).isNull();
        verify(paymentGatewayPort).queryPayment(eq(PaymentProvider.PAYPAL), eq("PAYPAL-ORDER-NODATE"), isNull());
    }

    @Test
    @DisplayName("An expired CREATING attempt remains pending if the final gateway query returns pending")
    void exhaustedCreatingAttemptWithPendingResultRequiresManualReview() {
        var payment = seedReviewPayment();
        payment.setProvider(PaymentProvider.PAYOS);
        payment.setAttemptState(PaymentAttemptState.CREATING);
        payment.setPaymentUrl(null);
        payment.setExpiresAt(OffsetDateTime.now().minusMinutes(5));
        payment.setReconciliationAttempts(OrderPaymentService.MAX_AUTO_RECONCILIATION_ATTEMPTS - 1);
        payment.setReconciliationNextAttemptAt(OffsetDateTime.now().minusSeconds(1));

        MasterOrderJpaEntity order = new MasterOrderJpaEntity();
        order.setId(payment.getMasterOrderId());
        order.setStatus(MasterOrderStatus.CANCELLED);
        when(masterOrderRepository.findByIdForUpdate(order.getId())).thenReturn(Optional.of(order));
        when(paymentGatewayPort.queryPayment(any(), anyString(), anyString()))
                .thenReturn(new PaymentCaptureResult(false, null, null, "VND", "PENDING", "Still pending"));

        boolean reconciled = service.reconcilePayment(payment.getId());

        assertThat(reconciled).isFalse();
        assertThat(payment.getStatus()).isEqualTo(PaymentStatus.PENDING);
        assertThat(payment.getIsActive()).isFalse();
        assertThat(payment.getAttemptState()).isEqualTo(PaymentAttemptState.CREATING);
        assertThat(payment.getReconciliationAttempts()).isEqualTo(OrderPaymentService.MAX_AUTO_RECONCILIATION_ATTEMPTS);
        assertThat(payment.getReconciliationNextAttemptAt()).isNull();
        assertThat(payment.getLastError()).startsWith("RECONCILIATION_MANUAL_REVIEW_REQUIRED:");
        verify(auditLogInternalApi).recordTransactionalAuditLog(
                isNull(), eq("RECONCILE_PAYMENT_MANUAL_REVIEW"), eq("PAYMENT"), eq(payment.getId()), anyString());
    }

    @Test
    @DisplayName("A timeout on the final gateway query leaves an expired CREATING attempt pending")
    void exhaustedCreatingAttemptWithGatewayTimeoutRequiresManualReview() {
        var payment = seedReviewPayment();
        payment.setProvider(PaymentProvider.ZALOPAY);
        payment.setAttemptState(PaymentAttemptState.CREATING);
        payment.setPaymentUrl("   ");
        payment.setExpiresAt(OffsetDateTime.now().minusMinutes(5));
        payment.setReconciliationAttempts(OrderPaymentService.MAX_AUTO_RECONCILIATION_ATTEMPTS - 1);
        payment.setReconciliationNextAttemptAt(OffsetDateTime.now().minusSeconds(1));

        when(paymentGatewayPort.queryPayment(any(), anyString(), anyString()))
                .thenThrow(new ResourceAccessException("Read timed out"));

        boolean reconciled = service.reconcilePayment(payment.getId());

        assertThat(reconciled).isFalse();
        assertThat(payment.getStatus()).isEqualTo(PaymentStatus.PENDING);
        assertThat(payment.getIsActive()).isFalse();
        assertThat(payment.getAttemptState()).isEqualTo(PaymentAttemptState.CREATING);
        assertThat(payment.getReconciliationNextAttemptAt()).isNull();
        assertThat(payment.getLastError()).startsWith("RECONCILIATION_MANUAL_REVIEW_REQUIRED:");
        verify(auditLogInternalApi).recordTransactionalAuditLog(
                isNull(), eq("RECONCILE_PAYMENT_MANUAL_REVIEW"), eq("PAYMENT"), eq(payment.getId()), anyString());
    }

    @Test
    @DisplayName("Max auto attempts on PENDING attempt with paymentUrl stops auto-polling and requests manual review")
    void exhaustedPendingAttemptWithPaymentUrlStopsAutoPollingForManualReview() {
        var payment = seedReviewPayment();
        payment.setAttemptState(PaymentAttemptState.PENDING);
        payment.setPaymentUrl("https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?vnp_TxnRef=1");
        payment.setExpiresAt(OffsetDateTime.now().minusMinutes(5));
        payment.setReconciliationAttempts(OrderPaymentService.MAX_AUTO_RECONCILIATION_ATTEMPTS - 1);
        payment.setReconciliationNextAttemptAt(OffsetDateTime.now().minusSeconds(1));

        when(paymentGatewayPort.queryPayment(any(), anyString(), anyString()))
                .thenThrow(new ResourceAccessException("VNPay QueryDR gateway error 99: missing signature"));

        boolean reconciled = service.reconcilePayment(payment.getId());

        assertThat(reconciled).isFalse();
        assertThat(payment.getStatus()).isEqualTo(PaymentStatus.PENDING);
        assertThat(payment.getReconciliationAttempts()).isEqualTo(OrderPaymentService.MAX_AUTO_RECONCILIATION_ATTEMPTS);
        assertThat(payment.getReconciliationNextAttemptAt()).isNull();
        assertThat(payment.getLastError()).startsWith("RECONCILIATION_MANUAL_REVIEW_REQUIRED:");
        verify(auditLogInternalApi).recordTransactionalAuditLog(
                isNull(), eq("RECONCILE_PAYMENT_MANUAL_REVIEW"), eq("PAYMENT"), eq(payment.getId()), anyString());
    }
}
