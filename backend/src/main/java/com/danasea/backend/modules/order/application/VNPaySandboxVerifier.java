package com.danasea.backend.modules.order.application;

import java.math.BigDecimal;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.MultiValueMap;
import org.springframework.web.server.ResponseStatusException;

import com.danasea.backend.configs.properties.VNPayProperties;
import com.danasea.backend.modules.order.domain.exceptions.InvalidOrderStateException;
import com.danasea.backend.modules.order.domain.exceptions.PaymentVerificationException;
import com.danasea.backend.modules.order.domain.exceptions.UnauthorizedOrderAccessException;
import com.danasea.backend.modules.order.domain.models.PaymentProvider;
import com.danasea.backend.modules.order.domain.models.PaymentStatus;
import com.danasea.backend.modules.order.infrastructure.adapters.VNPayPaymentAdapter;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.PaymentJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaMasterOrderRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaPaymentRepository;

import lombok.Getter;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;

@Slf4j
@RequiredArgsConstructor
public class VNPaySandboxVerifier {
    @Getter
    private final boolean enabled;
    private final VNPayProperties gateway;
    private final VNPayPaymentAdapter adapter;
    private final JpaPaymentRepository payments;
    private final JpaMasterOrderRepository orders;
    private final OrderPaymentService service;

    public boolean matchesIntent(PaymentJpaEntity payment) {
        String url = payment.getPaymentUrl();
        if (!enabled || payment.getProvider() != PaymentProvider.VNPAY || payment.getAmount() == null
                || url == null || !url.startsWith(gateway.payUrl() + "?")) return false;
        // Verify the original signed request as well as the browser's signed response.
        var intent = new HashMap<String, String>();
        try {
            for (String field : url.substring(gateway.payUrl().length() + 1).split("&")) {
                int split = field.indexOf('=');
                if (split <= 0 || intent.putIfAbsent(field.substring(0, split),
                        URLDecoder.decode(field.substring(split + 1), StandardCharsets.US_ASCII)) != null) return false;
            }
            return "pay".equals(intent.get("vnp_Command")) && "VND".equals(intent.get("vnp_CurrCode"))
                    && gateway.tmnCode().equals(intent.get("vnp_TmnCode"))
                    && gateway.returnUrl().equals(intent.get("vnp_ReturnUrl"))
                    && payment.getId().toString().equals(intent.get("vnp_TxnRef"))
                    && payment.getId().toString().equals(payment.getProviderOrderId())
                    && payment.getAmount().movePointRight(2).compareTo(new BigDecimal(intent.getOrDefault("vnp_Amount", ""))) == 0
                    && adapter.verifyWebhookSignature(intent, intent.get("vnp_SecureHash"));
        } catch (IllegalArgumentException ex) {
            return false;
        }
    }

    @Transactional
    public void verify(UUID customer, MultiValueMap<String, String> form) {
        if (!enabled) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        if (form == null || form.isEmpty()
                || form.entrySet().stream().anyMatch(e -> !e.getKey().matches("vnp_[A-Za-z0-9]+")
                        || e.getValue() == null || e.getValue().size() != 1)) {
            throw invalid("VNPay return form parameters are malformed or duplicated.");
        }

        var fields = form.toSingleValueMap();
        String ref = fields.getOrDefault("vnp_TxnRef", "");
        String transaction = fields.getOrDefault("vnp_TransactionNo", "");
        String amount = fields.getOrDefault("vnp_Amount", "");
        String responseCode = fields.getOrDefault("vnp_ResponseCode", "");
        String txStatus = fields.getOrDefault("vnp_TransactionStatus", "");
        String payDate = fields.getOrDefault("vnp_PayDate", "");

        if (!adapter.verifyWebhookSignature(fields, fields.get("vnp_SecureHash"))
                || !responseCode.matches("[0-9]{2}")
                || !txStatus.matches("[0-9]{2}")
                || !amount.matches("[0-9]{1,19}")) {
            log.warn("Rejected VNPay sandbox return before DB lookup: invalid signature or field format (ref={}, responseCode={}, txStatus={})",
                    sanitizeLogRef(ref), responseCode, txStatus);
            throw invalid("Invalid VNPay return signature or field format.");
        }

        UUID paymentId;
        try {
            paymentId = UUID.fromString(ref);
        } catch (IllegalArgumentException ex) {
            throw invalid("Invalid VNPay transaction reference.");
        }

        boolean successReturn = "00".equals(responseCode) && "00".equals(txStatus);
        boolean failedReturn = "02".equals(txStatus) && !"00".equals(responseCode);
        if (successReturn) {
            if (!transaction.matches("[1-9][0-9]{0,14}")
                    || VNPayPaymentAdapter.parsePaymentTime(payDate) == null) {
                log.warn("Rejected VNPay sandbox success return {} due to missing transactionNo or invalid payDate", paymentId);
                throw invalid("Invalid VNPay transaction number or payment timestamp.");
            }
        } else if (failedReturn) {
            if ((!transaction.isEmpty() && !transaction.matches("0|[1-9][0-9]{0,14}"))
                    || (!payDate.isBlank() && VNPayPaymentAdapter.parsePaymentTime(payDate) == null)) {
                log.warn("Rejected VNPay sandbox failed return {} due to malformed transactionNo or payDate", paymentId);
                throw invalid("Invalid VNPay failed return metadata.");
            }
        } else {
            log.warn("Rejected VNPay sandbox return {} with unsupported status pair (responseCode={}, txStatus={})",
                    paymentId, responseCode, txStatus);
            throw invalid("Unsupported VNPay return response status.");
        }

        // Lock in the same order as IPN, including when the browser returns twice.
        var payment = payments.findByIdForUpdate(paymentId)
                .orElseThrow(() -> invalid("VNPay payment record not found."));
        var order = orders.findByIdForUpdate(payment.getMasterOrderId())
                .orElseThrow(() -> invalid("VNPay payment order not found."));
        if (!customer.equals(order.getCustomerId())) {
            log.warn("Rejected VNPay sandbox return {} for order {}: owner mismatch", paymentId, order.getId());
            throw new UnauthorizedOrderAccessException(order.getId(), customer);
        }
        if (!matchesIntent(payment)
                || !ref.equals(paymentId.toString()) || payment.getAmount() == null
                || payment.getAmount().signum() <= 0 || payment.getAmount().compareTo(order.getTotalAmount()) != 0
                || payment.getAmount().movePointRight(2).compareTo(new BigDecimal(amount)) != 0) {
            log.warn("Rejected VNPay sandbox return {} for order {}: intent or amount mismatch", paymentId, order.getId());
            throw invalid("VNPay return does not match stored payment intent.");
        }

        if (successReturn) {
            if ((payment.getStatus() == PaymentStatus.SUCCESS || payment.getStatus() == PaymentStatus.REFUNDED)
                    && transaction.equals(payment.getProviderTransactionId())) {
                log.debug("Idempotent replay of VNPay sandbox success return for payment {} (status={})",
                        paymentId, payment.getStatus());
                return;
            }
            if (payments.findByProviderAndProviderTransactionId(PaymentProvider.VNPAY, transaction)
                    .filter(other -> !paymentId.equals(other.getId())).isPresent()) {
                log.warn("Rejected VNPay sandbox return {}: provider transaction {} already linked to another payment",
                        paymentId, transaction);
                throw invalid("VNPay provider transaction ID already belongs to another payment.");
            }
            if (payment.getStatus() != PaymentStatus.PENDING
                    || !"00".equals(service.processVNPayIpn(fields).get("RspCode"))) {
                log.warn("VNPay sandbox success return {} conflicted with payment status {}", paymentId, payment.getStatus());
                throw new InvalidOrderStateException("Payment cannot be confirmed from VNPay sandbox return.");
            }
            log.info("Verified VNPay sandbox success return for payment {} (order {})", paymentId, order.getId());
            return;
        }

        if (payment.getStatus() == PaymentStatus.FAILED) {
            log.debug("Idempotent replay of VNPay sandbox failed return for payment {}", paymentId);
            return;
        }
        if (payment.getStatus() != PaymentStatus.PENDING) {
            log.warn("VNPay sandbox failed return {} conflicted with payment status {}", paymentId, payment.getStatus());
            throw new InvalidOrderStateException("Payment is no longer pending and cannot be marked failed.");
        }
        if (transaction.matches("[1-9][0-9]{0,14}")
                && payments.findByProviderAndProviderTransactionId(PaymentProvider.VNPAY, transaction)
                        .filter(other -> !paymentId.equals(other.getId())).isPresent()) {
            log.warn("Rejected VNPay sandbox failed return {}: provider transaction {} collides with another payment",
                    paymentId, transaction);
            throw invalid("VNPay provider transaction ID already belongs to another payment.");
        }
        if (!"00".equals(service.processVNPayIpn(fields).get("RspCode"))) {
            log.warn("VNPay sandbox failed return {} could not be applied via IPN handler", paymentId);
            throw new InvalidOrderStateException("Failed VNPay sandbox return could not be applied.");
        }
        log.info("Verified VNPay sandbox failed return for payment {} (order {}, responseCode={})",
                paymentId, order.getId(), responseCode);
    }

    private static PaymentVerificationException invalid(String message) {
        return new PaymentVerificationException(message);
    }

    private static String sanitizeLogRef(String ref) {
        if (ref == null || ref.isBlank()) {
            return "none";
        }
        return ref.matches("[A-Za-z0-9_-]{1,64}") ? ref : "invalid";
    }
}
