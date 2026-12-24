package com.danasea.backend.modules.communication;

import com.danasea.backend.modules.checkin.application.usecases.GenerateCheckinQrUseCase;
import com.danasea.backend.modules.checkin.presentation.dtos.GenerateQrResponse;
import com.danasea.backend.modules.communication.application.email.ResolvedRecipient;
import com.danasea.backend.modules.communication.domain.exceptions.SupersededEmailException;
import com.danasea.backend.modules.communication.domain.models.TransactionalEmailType;
import com.danasea.backend.modules.communication.infrastructure.email.TransactionalEmailProperties;
import com.danasea.backend.modules.communication.infrastructure.email.entities.TransactionalEmailDeliveryJpaEntity;
import com.danasea.backend.modules.communication.infrastructure.email.renderers.BookingEmailRenderer;
import com.danasea.backend.modules.order.domain.models.SubOrderStatus;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.MasterOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.SubOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaMasterOrderRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaRefundRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaSubOrderRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceSlotRepository;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;
import java.util.List;
import java.util.Optional;
import static org.mockito.Mockito.*;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class ContactTicketTest {
    @Test
    void ownerGetsFinancialConfirmationAndOnlyVerifiedContactGetsTheTicket() {
        var masters = mock(JpaMasterOrderRepository.class);
        var subs = mock(JpaSubOrderRepository.class);
        var renderer = new BookingEmailRenderer(masters, subs, mock(JpaRefundRepository.class),
                mock(JpaServiceRepository.class), mock(JpaServiceSlotRepository.class), new TransactionalEmailProperties());
        var qr = mock(GenerateCheckinQrUseCase.class);
        org.springframework.test.util.ReflectionTestUtils.setField(renderer, "generateCheckinQrUseCase", qr);
        var order = new MasterOrderJpaEntity();
        order.setId(UUID.randomUUID());
        order.setCustomerId(UUID.randomUUID());
        order.setContactEmail("guest@example.test");
        order.setContactName("Hà <An> & Mai");
        order.setOrderCode("ORD-TEST1234");
        order.setCustomerNotes("Private notes");
        order.setTotalAmount(java.math.BigDecimal.valueOf(765432));
        var sub = new SubOrderJpaEntity();
        sub.setId(UUID.randomUUID());
        sub.setStatus(SubOrderStatus.CONFIRMED);
        sub.setSubtotalAmount(order.getTotalAmount());
        when(masters.findById(order.getId())).thenReturn(Optional.of(order));
        when(subs.findByMasterOrderId(order.getId())).thenReturn(List.of(sub));
        when(qr.execute(sub.getId(), order.getCustomerId())).thenReturn(new GenerateQrResponse(sub.getId(), "qa-ticket", null));
        var job = TransactionalEmailDeliveryJpaEntity.builder().type(TransactionalEmailType.BOOKING_CONFIRMED)
                .businessKey("order:" + order.getId()).recipientKey("USER:" + order.getCustomerId()).build();
        var owner = new ResolvedRecipient("owner@example.test", "vi", true, false);
        var receipt = renderer.render(job, owner);
        assertThat(receipt.to()).isEqualTo(owner.email());
        assertThat(receipt.textBody()).contains("765").doesNotContain("qa-ticket");
        verifyNoInteractions(qr);
        job.setType(TransactionalEmailType.BOOKING_CONTACT_TICKET);
        job.setRecipientKey("USER:" + UUID.randomUUID());
        assertThatThrownBy(() -> renderer.render(job, owner)).isInstanceOf(SupersededEmailException.class);
        assertThatThrownBy(() -> renderer.render(job, new ResolvedRecipient(order.getContactEmail(), "vi", false, false)))
                .isInstanceOf(SupersededEmailException.class);
        var ticket = renderer.render(job, new ResolvedRecipient(order.getContactEmail(), "vi", true, false));
        assertThat(ticket.to()).isEqualTo(order.getContactEmail());
        assertThat(ticket.htmlBody()).contains("VÉ CHECK-IN DANASEA", "cid:danasea-logo", "ORD-TEST1234",
                "Hà &lt;An&gt; &amp; Mai", "1 vé", "DANASEA Service", "điểm hẹn", "QR Check-in")
                .doesNotContain("Private notes", "Hà <An>", "Tổng thanh toán", "Hoàn tiền", "Quản lý vé");
        assertThat(ticket.textBody()).contains("ORD-TEST1234", "Hà <An> & Mai").doesNotContain("Private notes");
        assertThat(ticket.htmlBody()).contains("qa-ticket").doesNotContain("765", "owner@", "profile/orders");
        assertThat(ticket.textBody()).doesNotContain("765", "owner@", "profile/orders");
        verify(qr).execute(sub.getId(), order.getCustomerId());
        when(qr.execute(sub.getId(), order.getCustomerId())).thenReturn(null);
        assertThatThrownBy(() -> renderer.render(job, new ResolvedRecipient(order.getContactEmail(), "vi", true, false)))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("QR unavailable");
        when(qr.execute(sub.getId(), order.getCustomerId())).thenReturn(new GenerateQrResponse(sub.getId(), "qa-ticket", null));
        job.setType(TransactionalEmailType.BOOKING_CONFIRMED);
        job.setRecipientKey("USER:" + order.getCustomerId());
        order.setContactEmail(null);
        assertThat(renderer.render(job, owner).htmlBody()).contains("qa-ticket");
        order.setContactEmail(owner.email());
        assertThat(renderer.render(job, owner).htmlBody()).contains("qa-ticket");
    }
}
