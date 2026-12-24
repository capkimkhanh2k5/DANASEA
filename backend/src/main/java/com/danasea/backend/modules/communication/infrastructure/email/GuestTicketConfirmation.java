package com.danasea.backend.modules.communication.infrastructure.email;

import java.util.Optional;
import java.util.UUID;

import org.springframework.stereotype.Service;

import com.danasea.backend.modules.communication.application.email.ResolvedRecipient;
import com.danasea.backend.modules.communication.domain.models.TransactionalEmailType;
import com.danasea.backend.modules.communication.infrastructure.email.entities.TransactionalEmailDeliveryJpaEntity;
import com.danasea.backend.modules.order.domain.models.PaymentOrderStatus;
import com.danasea.backend.modules.order.domain.models.SubOrderStatus;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaMasterOrderRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaSubOrderRepository;

import lombok.RequiredArgsConstructor;

@Service
@RequiredArgsConstructor
public class GuestTicketConfirmation {
    private final JpaMasterOrderRepository orders;
    private final JpaSubOrderRepository items;
    private final TransactionalEmailProperties properties;

    Optional<ResolvedRecipient> resolve(TransactionalEmailDeliveryJpaEntity job) {
        if (job.getType() != TransactionalEmailType.BOOKING_CONTACT_TICKET
                || job.getMode() != properties.getDeliveryMode()) return Optional.empty();
        UUID id = UUID.fromString(job.getRecipientKey().substring("CONTACT:".length()));
        if (!("order:" + id).equals(job.getBusinessKey())) return Optional.empty();

        // A checkout address is valid only for this ticket. It is not a verified account.
        return orders.findById(id)
                .filter(order -> order.getPaymentStatus() == PaymentOrderStatus.PAID)
                .map(order -> order.getContactEmail())
                .filter(email -> !email.isBlank())
                .filter(email -> items.findByMasterOrderId(id).stream()
                        .anyMatch(item -> item.getStatus() == SubOrderStatus.CONFIRMED))
                .map(email -> new ResolvedRecipient(email, "vi", false, false));
    }
}
