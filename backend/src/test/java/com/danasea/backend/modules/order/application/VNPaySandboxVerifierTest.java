package com.danasea.backend.modules.order.application;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.*;

import java.math.BigDecimal;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.server.ResponseStatusException;

import com.danasea.backend.configs.properties.VNPayProperties;
import com.danasea.backend.modules.booking.application.usecases.ConfirmBookingUseCase;
import com.danasea.backend.modules.booking.infrastructure.persistence.repositories.JpaBookingRepository;
import com.danasea.backend.modules.order.application.usecases.CreatePaymentIntentUseCase;
import com.danasea.backend.modules.order.domain.exceptions.InvalidOrderStateException;
import com.danasea.backend.modules.order.domain.exceptions.PaymentVerificationException;
import com.danasea.backend.modules.order.domain.exceptions.UnauthorizedOrderAccessException;
import com.danasea.backend.modules.order.domain.models.MasterOrderStatus;
import com.danasea.backend.modules.order.domain.models.PaymentOrderStatus;
import com.danasea.backend.modules.order.domain.models.PaymentProvider;
import com.danasea.backend.modules.order.domain.models.PaymentStatus;
import com.danasea.backend.modules.order.domain.models.RefundStatus;
import com.danasea.backend.modules.order.domain.models.SubOrderStatus;
import com.danasea.backend.modules.order.domain.services.RefundPolicyEngine;
import com.danasea.backend.modules.order.infrastructure.adapters.PaymentGatewayRegistry;
import com.danasea.backend.modules.order.infrastructure.adapters.VNPayPaymentAdapter;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.MasterOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.PaymentJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.SubOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaMasterOrderRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaPaymentRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaRefundRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaSubOrderRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceSlotRepository;
import com.danasea.backend.modules.vendor.application.api.VendorInternalApi;

import tools.jackson.databind.json.JsonMapper;

class VNPaySandboxVerifierTest {
    private static final String HASH_SECRET = "test-vnpay-sandbox-secret-123456";

    private final UUID customer = UUID.randomUUID();
    private final UUID id = UUID.randomUUID();
    private VNPayPaymentAdapter adapter;
    private VNPayProperties gateway;
    private final JpaPaymentRepository payments = mock(JpaPaymentRepository.class);
    private final JpaMasterOrderRepository orders = mock(JpaMasterOrderRepository.class);
    private final OrderPaymentService service = mock(OrderPaymentService.class);
    private final LinkedMultiValueMap<String, String> form = new LinkedMultiValueMap<>();
    private final PaymentJpaEntity payment = new PaymentJpaEntity();
    private VNPaySandboxVerifier verifier;

    @BeforeEach
    void setup() {
        gateway = new VNPayProperties("TEST", HASH_SECRET, "https://sandbox.example.invalid/pay",
                "https://demo.example.invalid/payment/vnpay-return", "https://sandbox.example.invalid/api");
        adapter = spy(new VNPayPaymentAdapter(gateway, null, null));
        verifier = new VNPaySandboxVerifier(true, gateway, adapter, payments, orders, service);

        var order = new MasterOrderJpaEntity();
        order.setCustomerId(customer);
        order.setTotalAmount(BigDecimal.valueOf(650000));
        payment.setMasterOrderId(UUID.randomUUID());
        payment.setId(id);
        payment.setPaymentUrl(adapter.createPaymentIntent(id, payment.getMasterOrderId(), order.getTotalAmount(),
                PaymentProvider.VNPAY).paymentUrl());
        payment.setStatus(PaymentStatus.PENDING);
        payment.setProvider(PaymentProvider.VNPAY);
        payment.setProviderOrderId(id.toString());
        payment.setAmount(order.getTotalAmount());

        form.set("vnp_TxnRef", id.toString());
        form.set("vnp_TransactionNo", "1234");
        form.set("vnp_PayDate", "20261222090000");
        form.set("vnp_Amount", "65000000");
        form.set("vnp_ResponseCode", "00");
        form.set("vnp_TransactionStatus", "00");
        form.set("vnp_OrderInfo", "Thanh toan don hang DANASea " + payment.getMasterOrderId());
        form.set("vnp_TmnCode", gateway.tmnCode());
        signForm(form);

        when(payments.findByIdForUpdate(id)).thenReturn(Optional.of(payment));
        when(orders.findByIdForUpdate(payment.getMasterOrderId())).thenReturn(Optional.of(order));
    }

    private void signForm(LinkedMultiValueMap<String, String> target) {
        target.remove("vnp_SecureHash");
        target.remove("vnp_SecureHashType");
        var sorted = new TreeMap<>(target.toSingleValueMap());
        var hashData = new StringBuilder();
        for (var entry : sorted.entrySet()) {
            if (entry.getValue() != null && !entry.getValue().isBlank()) {
                hashData.append(URLEncoder.encode(entry.getKey(), StandardCharsets.US_ASCII))
                        .append('=')
                        .append(URLEncoder.encode(entry.getValue(), StandardCharsets.US_ASCII))
                        .append('&');
            }
        }
        if (!hashData.isEmpty()) {
            hashData.setLength(hashData.length() - 1);
        }
        target.set("vnp_SecureHash", VNPayPaymentAdapter.hmacSHA512(HASH_SECRET, hashData.toString()));
    }

    @Test
    void delegatesToExistingIpnOnceAndSupportsIdempotentSuccessAndRefundedReplay() {
        when(service.processVNPayIpn(anyMap())).thenReturn(Map.of("RspCode", "00"));
        verifier.verify(customer, form);

        payment.setStatus(PaymentStatus.SUCCESS);
        payment.setProviderTransactionId("1234");
        verifier.verify(customer, form);

        payment.setStatus(PaymentStatus.REFUNDED);
        verifier.verify(customer, form);

        form.set("vnp_TransactionNo", "1235");
        signForm(form);
        assertThrows(InvalidOrderStateException.class, () -> verifier.verify(customer, form));
        verify(service, times(1)).processVNPayIpn(anyMap());
    }

    @Test
    void signedFailedReturnDelegatesToIpnMarksFailedAndNeverStoresZeroTransactionId() {
        var refunds = mock(JpaRefundRepository.class);
        var subOrders = mock(JpaSubOrderRepository.class);
        var booking = mock(ConfirmBookingUseCase.class);
        var realService = new OrderPaymentService(mock(JpaBookingRepository.class), orders, subOrders, payments,
                refunds, mock(JpaServiceSlotRepository.class), mock(VendorInternalApi.class), new RefundPolicyEngine(),
                null, booking, JsonMapper.builder().build(), mock(CreatePaymentIntentUseCase.class));
        var registry = mock(PaymentGatewayRegistry.class);
        when(registry.getAdapter(PaymentProvider.VNPAY)).thenReturn(adapter);
        realService.setPaymentGatewayRegistry(registry);

        var handler = new VNPaySandboxVerifier(true, gateway, adapter, payments, orders, realService);
        form.set("vnp_ResponseCode", "51");
        form.set("vnp_TransactionStatus", "02");
        form.set("vnp_TransactionNo", "0");
        signForm(form);

        handler.verify(customer, form);
        assertEquals(PaymentStatus.FAILED, payment.getStatus());
        assertFalse(Boolean.TRUE.equals(payment.getIsActive()));
        assertNull(payment.getProviderTransactionId());

        // Idempotent replay on failed payment succeeds silently.
        handler.verify(customer, form);
        verifyNoInteractions(booking, refunds);

        // Cannot downgrade an already succeeded payment.
        payment.setStatus(PaymentStatus.SUCCESS);
        assertThrows(InvalidOrderStateException.class, () -> handler.verify(customer, form));
    }

    @Test
    void rejectsMismatchWithoutApplyingPayment() {
        assertThrows(UnauthorizedOrderAccessException.class, () -> verifier.verify(UUID.randomUUID(), form));

        for (var field : Map.of("vnp_Amount", "1", "vnp_TxnRef", UUID.randomUUID().toString(),
                "vnp_TransactionStatus", "02", "vnp_ResponseCode", "24", "vnp_TransactionNo", "0").entrySet()) {
            String original = form.getFirst(field.getKey());
            form.set(field.getKey(), field.getValue());
            signForm(form);
            assertThrows(PaymentVerificationException.class, () -> verifier.verify(customer, form));
            form.set(field.getKey(), original);
            signForm(form);
        }

        // Tampered responseCode=00 with txStatus=02 must fail too.
        form.set("vnp_TransactionStatus", "02");
        signForm(form);
        assertThrows(PaymentVerificationException.class, () -> verifier.verify(customer, form));
        form.set("vnp_TransactionStatus", "00");

        // Invalid signature must fail.
        form.set("vnp_SecureHash", "bad");
        assertThrows(PaymentVerificationException.class, () -> verifier.verify(customer, form));
        signForm(form);

        payment.setProvider(PaymentProvider.PAYOS);
        assertThrows(PaymentVerificationException.class, () -> verifier.verify(customer, form));
        payment.setProvider(PaymentProvider.VNPAY);
        payment.setPaymentUrl(payment.getPaymentUrl().replace("TEST", "OTHER"));
        assertThrows(PaymentVerificationException.class, () -> verifier.verify(customer, form));
        verifyNoInteractions(service);
    }

    @Test
    void refusesDisabledFallbackEvenForValidIntent() {
        var disabled = new VNPaySandboxVerifier(false, gateway, adapter, payments, orders, service);
        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () -> disabled.verify(customer, form));
        assertEquals(404, ex.getStatusCode().value());
        verifyNoInteractions(payments, orders, service);
    }

    @Test
    void onlyAcceptsOriginalSignedSandboxIntent() {
        String original = payment.getPaymentUrl();
        assertTrue(verifier.matchesIntent(payment));
        for (String changed : new String[]{original.replace("sandbox.", "live."),
                original.replace("65000000", "65000001"), original.replace(id.toString(), UUID.randomUUID().toString()),
                original.replace("vnp_SecureHash=", "vnp_SecureHash=bad"), original + "&vnp_TmnCode=TEST"}) {
            payment.setPaymentUrl(changed);
            assertFalse(verifier.matchesIntent(payment));
        }
        payment.setPaymentUrl(original);
        var other = new PaymentJpaEntity();
        other.setId(UUID.randomUUID());
        when(payments.findByProviderAndProviderTransactionId(PaymentProvider.VNPAY, "1234"))
                .thenReturn(Optional.of(other));
        assertThrows(PaymentVerificationException.class, () -> verifier.verify(customer, form));
        verifyNoInteractions(service);
    }

    @Test
    void rejectsDuplicateParametersAndMissingSignatureBeforeLocking() {
        form.add("vnp_TxnRef", id.toString());
        assertThrows(PaymentVerificationException.class, () -> verifier.verify(customer, form));
        form.set("vnp_TxnRef", id.toString());
        form.remove("vnp_SecureHash");
        assertThrows(PaymentVerificationException.class, () -> verifier.verify(customer, form));
        verifyNoInteractions(payments, orders, service);
    }

    @Test
    void lateReturnThenRefreshAndIpnKeepOrderCancelledWithOneRefund() {
        var refunds = mock(JpaRefundRepository.class);
        var subOrders = mock(JpaSubOrderRepository.class);
        var booking = mock(ConfirmBookingUseCase.class);
        var realService = new OrderPaymentService(mock(JpaBookingRepository.class), orders, subOrders, payments,
                refunds, mock(JpaServiceSlotRepository.class), mock(VendorInternalApi.class), new RefundPolicyEngine(),
                null, booking, JsonMapper.builder().build(), mock(CreatePaymentIntentUseCase.class));
        var registry = mock(PaymentGatewayRegistry.class);
        when(registry.getAdapter(PaymentProvider.VNPAY)).thenReturn(adapter);
        realService.setPaymentGatewayRegistry(registry);
        var order = orders.findByIdForUpdate(payment.getMasterOrderId()).orElseThrow();
        order.setId(payment.getMasterOrderId());
        order.setBookingId(UUID.randomUUID());
        order.setStatus(MasterOrderStatus.CANCELLED);
        order.setPaymentStatus(PaymentOrderStatus.UNPAID);
        var sub = new SubOrderJpaEntity();
        sub.setId(UUID.randomUUID());
        sub.setFinalAmount(order.getTotalAmount());
        sub.setBookingItemId(UUID.randomUUID());
        when(subOrders.findByMasterOrderId(order.getId())).thenReturn(List.of(sub));

        var handler = new VNPaySandboxVerifier(true, gateway, adapter, payments, orders, realService);
        handler.verify(customer, form);
        handler.verify(customer, form);
        assertEquals("02", realService.processVNPayIpn(form.toSingleValueMap()).get("RspCode"));
        assertEquals(PaymentStatus.SUCCESS, payment.getStatus());
        assertEquals(MasterOrderStatus.CANCELLED, order.getStatus());
        assertEquals(SubOrderStatus.CANCELLED, sub.getStatus());
        verify(booking).voidUnfulfilledPayment(order.getBookingId());
        verifyNoMoreInteractions(booking);
        verify(refunds).save(argThat(r -> id.equals(r.getPaymentId()) && r.getStatus() == RefundStatus.PENDING
                && r.getAmount().compareTo(payment.getAmount()) == 0));
        verifyNoMoreInteractions(refunds);
    }
}
