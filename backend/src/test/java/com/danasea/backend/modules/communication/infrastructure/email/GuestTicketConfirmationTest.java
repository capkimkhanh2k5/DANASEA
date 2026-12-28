package com.danasea.backend.modules.communication.infrastructure.email;

import com.danasea.backend.modules.checkin.application.usecases.GenerateCheckinQrUseCase;
import com.danasea.backend.modules.checkin.presentation.dtos.GenerateQrResponse;
import com.danasea.backend.modules.communication.infrastructure.email.renderers.BookingEmailRenderer;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceSlotRepository;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;
import static com.danasea.backend.modules.communication.domain.models.TransactionalEmailType.*;
import com.danasea.backend.modules.account.application.api.AccountInternalApi;
import com.danasea.backend.modules.account.domain.models.User;
import com.danasea.backend.modules.communication.application.email.*;
import com.danasea.backend.modules.communication.application.usecases.SendNotificationUseCase;
import com.danasea.backend.modules.communication.domain.models.EmailDeliveryMode;
import com.danasea.backend.modules.communication.infrastructure.email.entities.TransactionalEmailDeliveryJpaEntity;
import com.danasea.backend.modules.communication.infrastructure.listeners.PaymentNotificationEventListener;
import com.danasea.backend.modules.order.domain.events.PaymentSuccessEvent;
import com.danasea.backend.modules.order.domain.models.PaymentOrderStatus;
import com.danasea.backend.modules.order.domain.models.SubOrderStatus;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.*;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.*;
import com.danasea.backend.modules.vendor.infrastructure.persistence.repositories.JpaVendorRepository;

class GuestTicketConfirmationTest {
    private final JpaMasterOrderRepository orders = mock(JpaMasterOrderRepository.class);
    private final JpaSubOrderRepository items = mock(JpaSubOrderRepository.class);
    private final UUID id = UUID.fromString("00000000-0000-0000-0000-000000000011");
    private final String email = System.getProperty("test.guest.address", "guest@example.test");
    private final MasterOrderJpaEntity order = new MasterOrderJpaEntity();
    private final SubOrderJpaEntity item = new SubOrderJpaEntity();
    private final AccountInternalApi accounts = mock(AccountInternalApi.class);
    private final List<EmailRequest> jobs = new ArrayList<>();
    private final TransactionalEmailProperties config = new TransactionalEmailProperties();
    private final GuestTicketConfirmation service;
    private final PaymentNotificationEventListener listener;
    private final PaymentSuccessEvent event;

    GuestTicketConfirmationTest() {

        order.setId(id);
        order.setCustomerId(UUID.randomUUID());
        order.setPaymentStatus(PaymentOrderStatus.PAID);
        order.setContactEmail(email);
        item.setStatus(SubOrderStatus.CONFIRMED);
        when(orders.findById(id)).thenReturn(Optional.of(order));
        when(items.findByMasterOrderId(id)).thenReturn(List.of(item));
        var owner = new User();
        owner.setEmail("owner@example.test");
        when(accounts.findUserById(order.getCustomerId())).thenReturn(Optional.of(owner));
        config.setMode("capture");
        config.getWorker().setEnabled(true);
        service = new GuestTicketConfirmation(orders, items, config);
        listener = new PaymentNotificationEventListener(accounts, mock(SendNotificationUseCase.class),
                orders, items, mock(JpaVendorRepository.class), jobs::add);
        event = new PaymentSuccessEvent(id,order.getCustomerId(),UUID.randomUUID());
    }

    private TransactionalEmailDeliveryJpaEntity job() {
        return TransactionalEmailDeliveryJpaEntity.builder().mode(EmailDeliveryMode.CAPTURE)
                .type(BOOKING_CONTACT_TICKET).businessKey("order:" + id).recipientKey("CONTACT:" + id).build();
    }

    @Test void sendsTicketOnlyAfterPaymentAndConfirmation() {
        order.setPaymentStatus(PaymentOrderStatus.UNPAID);
        listener.handlePaymentSuccess(event);
        assertThat(jobs).isEmpty();
        assertThat(service.resolve(job())).isEmpty();
        order.setPaymentStatus(PaymentOrderStatus.PAID);
        item.setStatus(SubOrderStatus.CANCELLED);
        listener.handlePaymentSuccess(event);
        assertThat(jobs).extracting(EmailRequest::type).containsExactly(BOOKING_CONFIRMED);
        assertThat(service.resolve(job())).isEmpty();
    }

    @Test void selfAndLegacyGetOnlyOriginalConfirmation() {
        for (String contact : new String[] {null, "OWNER@example.test"}) {
            jobs.clear();
            order.setContactEmail(contact);
            listener.handlePaymentSuccess(event);
            assertThat(jobs).extracting(EmailRequest::type).containsExactly(BOOKING_CONFIRMED);
            assertThat(jobs.get(0).recipientKey()).isEqualTo("USER:" + order.getCustomerId());
        }
    }

    @Test void staleInvitationAndWrongOrderCannotSend() {
        var request = job();
        request.setType(BOOKING_CONTACT_VERIFY);
        assertThat(service.resolve(request)).isEmpty();
        request.setType(BOOKING_CONTACT_TICKET);
        request.setBusinessKey("order:" + UUID.randomUUID());
        assertThat(service.resolve(request)).isEmpty();
    }

    @Test void directTicketWithoutRegistrationOrVerification() {
        listener.handlePaymentSuccess(event);
        assertThat(jobs).extracting(EmailRequest::type)
                .containsExactly(BOOKING_CONFIRMED, BOOKING_CONTACT_TICKET);
        assertThat(jobs.get(0).recipientKey()).isEqualTo("USER:" + order.getCustomerId());
        assertThat(jobs.get(1).recipientKey()).isEqualTo("CONTACT:" + id);
        verify(accounts, never()).findUserByEmailUncached(anyString());
        var claims = mock(TransactionalEmailClaimService.class);
        var renderer = new BookingEmailRenderer(orders, items, mock(JpaRefundRepository.class),
                mock(JpaServiceRepository.class), mock(JpaServiceSlotRepository.class), config);
        order.setTotalAmount(java.math.BigDecimal.valueOf(765432));
        item.setId(UUID.fromString("00000000-0000-0000-0000-000000000022"));
        item.setSubtotalAmount(order.getTotalAmount());
        var qr = mock(GenerateCheckinQrUseCase.class);
        org.springframework.test.util.ReflectionTestUtils.setField(renderer, "generateCheckinQrUseCase", qr);
        when(qr.execute(item.getId(), order.getCustomerId()))
                .thenReturn(new GenerateQrResponse(item.getId(), "qa-ticket", null));
        var smtp = mock(TransactionalEmailSender.class);
        var captured = new ArrayList<RenderedEmail>();
        var worker = new TransactionalEmailWorker(null, claims, mock(TransactionalEmailRecipientResolver.class),
                renderer, smtp, mail -> { captured.add(mail); return EmailSendResult.accepted(); }, config, service);
        var ticket = job();
        ticket.setId(UUID.randomUUID());
        assertThat(service.resolve(ticket).orElseThrow().isEmailVerified()).isFalse();
        when(claims.claimForDelivery(eq(ticket.getId()),any(),any(),any())).thenReturn(Optional.of(ticket));
        worker.processIndividualEmail(ticket.getId(), EmailDeliveryMode.CAPTURE);
        assertThat(captured).hasSize(1);
        assertThat(captured.get(0).to()).isEqualTo(email);
        // Check the amount, not a short prefix that can appear in a random order code.
        assertThat(captured.get(0).htmlBody()).contains("cid:danasea-qr", "cid:danasea-logo")
                .doesNotContain("api.qrserver.com", "qa-ticket", "765.432", "765,432", "765432", "profile/orders");
        assertThat(captured.get(0).inlineAssets()).containsKey("danasea-qr");
        assertThat(captured.get(0).textBody()).doesNotContain("765.432", "765,432", "765432", "profile/orders");
        verify(qr).execute(item.getId(), order.getCustomerId());
        verifyNoInteractions(smtp);
    }

}
