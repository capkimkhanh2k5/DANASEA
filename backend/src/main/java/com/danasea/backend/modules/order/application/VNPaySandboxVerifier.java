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
import com.danasea.backend.modules.order.domain.models.PaymentProvider;
import com.danasea.backend.modules.order.domain.models.PaymentStatus;
import com.danasea.backend.modules.order.infrastructure.adapters.VNPayPaymentAdapter;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.PaymentJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaMasterOrderRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaPaymentRepository;

import lombok.Getter;
import lombok.RequiredArgsConstructor;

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
        if (form.entrySet().stream().anyMatch(e -> !e.getKey().matches("vnp_[A-Za-z0-9]+")
                || e.getValue().size() != 1)) throw invalid();

        var fields = form.toSingleValueMap();
        String ref = fields.getOrDefault("vnp_TxnRef", "");
        String transaction = fields.getOrDefault("vnp_TransactionNo", "");
        String amount = fields.getOrDefault("vnp_Amount", "");
        if (!adapter.verifyWebhookSignature(fields, fields.get("vnp_SecureHash"))
                || !"00".equals(fields.get("vnp_ResponseCode"))
                || !"00".equals(fields.get("vnp_TransactionStatus"))
                || !transaction.matches("[1-9][0-9]{0,14}")
                || !amount.matches("[0-9]{1,19}")
                || VNPayPaymentAdapter.parsePaymentTime(fields.getOrDefault("vnp_PayDate", "")) == null) {
            throw invalid();
        }
        UUID paymentId;
        try {
            paymentId = UUID.fromString(ref);
        } catch (IllegalArgumentException ex) {
            throw invalid();
        }

        // Lock in the same order as IPN, including when the browser returns twice.
        var payment = payments.findByIdForUpdate(paymentId).orElseThrow(VNPaySandboxVerifier::invalid);
        var order = orders.findByIdForUpdate(payment.getMasterOrderId()).orElseThrow(VNPaySandboxVerifier::invalid);
        if (!customer.equals(order.getCustomerId())) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        if (!matchesIntent(payment)
                || !ref.equals(paymentId.toString()) || payment.getAmount() == null
                || payment.getAmount().signum() <= 0 || payment.getAmount().compareTo(order.getTotalAmount()) != 0
                || payment.getAmount().movePointRight(2).compareTo(new BigDecimal(amount)) != 0) {
            throw invalid();
        }
        if (payment.getStatus() == PaymentStatus.SUCCESS && transaction.equals(payment.getProviderTransactionId())) return;
        if (payments.findByProviderAndProviderTransactionId(PaymentProvider.VNPAY, transaction)
                .filter(other -> !paymentId.equals(other.getId())).isPresent()) throw invalid();
        if (payment.getStatus() != PaymentStatus.PENDING
                || !"00".equals(service.processVNPayIpn(fields).get("RspCode"))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
    }

    private static ResponseStatusException invalid() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST);
    }
}
