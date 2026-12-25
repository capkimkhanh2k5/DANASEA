package com.danasea.backend.modules.communication.infrastructure.email;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Properties;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.boot.mail.autoconfigure.MailProperties;
import org.springframework.core.io.ClassPathResource;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.test.util.ReflectionTestUtils;

import com.danasea.backend.modules.account.infrastructure.persistence.entities.UserJpaEntity;
import com.danasea.backend.modules.account.infrastructure.persistence.repositories.JpaUserRepository;
import com.danasea.backend.modules.booking.domain.models.Booking;
import com.danasea.backend.modules.checkin.application.usecases.GenerateCheckinQrUseCase;
import com.danasea.backend.modules.checkin.presentation.dtos.GenerateQrResponse;
import com.danasea.backend.modules.communication.application.email.EmailInlineAsset;
import com.danasea.backend.modules.communication.application.email.RenderedEmail;
import com.danasea.backend.modules.communication.application.email.ResolvedRecipient;
import com.danasea.backend.modules.communication.domain.events.NotificationEmailEvent;
import com.danasea.backend.modules.communication.domain.models.EmailDeliveryMode;
import com.danasea.backend.modules.communication.domain.models.TransactionalEmailType;
import com.danasea.backend.modules.communication.infrastructure.email.design.EmailDesignTokens;
import com.danasea.backend.modules.communication.infrastructure.email.entities.TransactionalEmailDeliveryJpaEntity;
import com.danasea.backend.modules.communication.infrastructure.email.renderers.BookingEmailRenderer;
import com.danasea.backend.modules.communication.infrastructure.email.renderers.CaseAndAccountEmailRenderer;
import com.danasea.backend.modules.communication.infrastructure.email.renderers.OpsAlertEmailRenderer;
import com.danasea.backend.modules.communication.infrastructure.email.renderers.RefundVoucherEmailRenderer;
import com.danasea.backend.modules.communication.infrastructure.email.renderers.TripChangeEmailRenderer;
import com.danasea.backend.modules.communication.infrastructure.email.renderers.TripReminderEmailRenderer;
import com.danasea.backend.modules.communication.infrastructure.email.renderers.TripReviewEmailRenderer;
import com.danasea.backend.modules.communication.infrastructure.email.repositories.JpaTransactionalEmailDeliveryRepository;
import com.danasea.backend.modules.communication.infrastructure.messaging.NotificationEmailConsumer;
import com.danasea.backend.modules.dispute.infrastructure.persistence.repositories.JpaDisputeRepository;
import com.danasea.backend.modules.operation.infrastructure.persistence.repositories.JpaReviewRepository;
import com.danasea.backend.modules.order.domain.models.DiscountType;
import com.danasea.backend.modules.order.domain.models.RefundStatus;
import com.danasea.backend.modules.order.domain.models.SubOrderStatus;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.DiscountCodeJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.MasterOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.RefundJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.SubOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaDiscountCodeRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaMasterOrderRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaRefundRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaSubOrderRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaSubOrderRescheduleProposalRepository;
import com.danasea.backend.modules.service.domain.models.SlotStatus;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceSlotJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceSlotRepository;
import com.danasea.backend.modules.settlement.infrastructure.persistence.repositories.JpaSettlementRepository;
import com.danasea.backend.modules.vendor.infrastructure.persistence.repositories.JpaVendorRepository;
import com.danasea.backend.security.authentication.domain.events.OtpEmailRequestedEvent;
import com.danasea.backend.security.authentication.domain.events.PasswordResetRequestedEvent;
import com.danasea.backend.security.authentication.infrastructure.messaging.OtpEmailConsumer;
import com.danasea.backend.security.authentication.infrastructure.messaging.PasswordResetEmailConsumer;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import tools.jackson.databind.ObjectMapper;

import jakarta.mail.Session;
import jakarta.mail.internet.MimeMessage;
import jakarta.mail.internet.MimeMultipart;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

/**
 * Generates an interactive HTML gallery of all DANASEA email templates (VI & EN)
 * under target/email-previews/ and enforces HTML/Gmail design guardrails on every output.
 */
class EmailPreviewGalleryTest {

    private record PreviewItem(
            String slug,
            String category,
            String title,
            String locale,
            String subject,
            String html
    ) {
    }

    @Test
    void rendersAllEmailTemplatesPassesGuardrailsAndWritesPreviewGallery() throws Exception {
        TransactionalEmailProperties props = new TransactionalEmailProperties();
        props.setPublicBaseUrl("https://danasea.tailfc3563.ts.net/");
        props.setSupportPhone("1900 6868");
        props.setSupportEmail("support@danasea.vn");

        LocalizedMessageService messages = LocalizedMessageService.standalone();
        ObjectMapper objectMapper = new ObjectMapper();

        UUID customerId = UUID.randomUUID();
        UUID vendorOwnerId = UUID.randomUUID();
        UUID vendorId = UUID.randomUUID();
        UUID orderId = UUID.randomUUID();
        UUID subId1 = UUID.randomUUID();
        UUID subId2 = UUID.randomUUID();
        UUID svcId1 = UUID.randomUUID();
        UUID svcId2 = UUID.randomUUID();
        UUID slotId1 = UUID.randomUUID();
        UUID slotId2 = UUID.randomUUID();

        UserJpaEntity customer = new UserJpaEntity();
        customer.setId(customerId);
        customer.setFullName("Nguyễn Minh Khang");
        customer.setPhone("0905 123 456");

        ServiceJpaEntity svc1 = new ServiceJpaEntity();
        svc1.setId(svcId1);
        svc1.setVendorId(vendorId);
        svc1.setName("Lặn ngắm san hô Bán đảo Sơn Trà");
        svc1.setNameEn("Son Tra Peninsula Coral Snorkeling");
        svc1.setLocationName("Bến tàu Du lịch Sơn Trà");
        svc1.setAddress("Đường Hoàng Sa, Thọ Quang, Sơn Trà, Đà Nẵng");
        svc1.setLatitude(new BigDecimal("16.1001"));
        svc1.setLongitude(new BigDecimal("108.2775"));

        ServiceJpaEntity svc2 = new ServiceJpaEntity();
        svc2.setId(svcId2);
        svc2.setVendorId(vendorId);
        svc2.setName("Dù lượn Cano Bãi biển Mỹ Khê");
        svc2.setNameEn("My Khe Beach Parasailing");
        svc2.setLocationName("Bãi biển Mỹ Khê (Khu vực Lăng Ông)");
        svc2.setAddress("Võ Nguyên Giáp, Phước Mỹ, Sơn Trà, Đà Nẵng");
        svc2.setLatitude(new BigDecimal("16.0595"));
        svc2.setLongitude(new BigDecimal("108.2465"));

        LocalDate tripDate = LocalDate.of(2026, 12, 26);
        ServiceSlotJpaEntity slot1 = new ServiceSlotJpaEntity();
        slot1.setId(slotId1);
        slot1.setServiceId(svcId1);
        slot1.setDate(tripDate);
        slot1.setStartTime(LocalTime.of(8, 30));
        slot1.setStatus(SlotStatus.OPEN);

        ServiceSlotJpaEntity slot2 = new ServiceSlotJpaEntity();
        slot2.setId(slotId2);
        slot2.setServiceId(svcId2);
        slot2.setDate(tripDate);
        slot2.setStartTime(LocalTime.of(15, 0));
        slot2.setStatus(SlotStatus.OPEN);

        MasterOrderJpaEntity order = new MasterOrderJpaEntity();
        order.setId(orderId);
        order.setCustomerId(customerId);
        order.setOrderCode("ORD-2612-8F2A");
        order.setDiscountAmount(new BigDecimal("100000"));
        order.setTotalAmount(new BigDecimal("1400000"));
        order.setCreatedAt(OffsetDateTime.now());

        SubOrderJpaEntity sub1 = new SubOrderJpaEntity();
        sub1.setId(subId1);
        sub1.setMasterOrderId(orderId);
        sub1.setVendorId(vendorId);
        sub1.setServiceId(svcId1);
        sub1.setSlotId(slotId1);
        sub1.setSubOrderCode("SUB-SONTRA-01");
        sub1.setQuantity(2);
        sub1.setSubtotalAmount(new BigDecimal("900000"));
        sub1.setStatus(SubOrderStatus.CONFIRMED);

        SubOrderJpaEntity sub2 = new SubOrderJpaEntity();
        sub2.setId(subId2);
        sub2.setMasterOrderId(orderId);
        sub2.setVendorId(vendorId);
        sub2.setServiceId(svcId2);
        sub2.setSlotId(slotId2);
        sub2.setSubOrderCode("SUB-MYKHE-02");
        sub2.setQuantity(1);
        sub2.setSubtotalAmount(new BigDecimal("600000"));
        sub2.setStatus(SubOrderStatus.CONFIRMED);

        JpaMasterOrderRepository masterRepo = mock(JpaMasterOrderRepository.class);
        JpaSubOrderRepository subRepo = mock(JpaSubOrderRepository.class);
        JpaRefundRepository refundRepo = mock(JpaRefundRepository.class);
        JpaServiceRepository svcRepo = mock(JpaServiceRepository.class);
        JpaServiceSlotRepository slotRepo = mock(JpaServiceSlotRepository.class);
        JpaUserRepository userRepo = mock(JpaUserRepository.class);
        JpaVendorRepository vendorRepo = mock(JpaVendorRepository.class);
        JpaTransactionalEmailDeliveryRepository deliveryRepo = mock(JpaTransactionalEmailDeliveryRepository.class);
        JpaDiscountCodeRepository discountRepo = mock(JpaDiscountCodeRepository.class);
        JpaReviewRepository reviewRepo = mock(JpaReviewRepository.class);
        JpaDisputeRepository disputeRepo = mock(JpaDisputeRepository.class);

        when(masterRepo.findById(orderId)).thenReturn(Optional.of(order));
        when(subRepo.findByMasterOrderId(orderId)).thenReturn(List.of(sub1, sub2));
        when(subRepo.findById(subId1)).thenReturn(Optional.of(sub1));
        when(subRepo.findBySlotId(slotId1)).thenReturn(List.of(sub1));
        when(svcRepo.findById(svcId1)).thenReturn(Optional.of(svc1));
        when(svcRepo.findById(svcId2)).thenReturn(Optional.of(svc2));
        when(slotRepo.findById(slotId1)).thenReturn(Optional.of(slot1));
        when(slotRepo.findById(slotId2)).thenReturn(Optional.of(slot2));
        when(userRepo.findById(customerId)).thenReturn(Optional.of(customer));
        when(refundRepo.findBySubOrderIdIn(anyList())).thenReturn(List.of());
        when(deliveryRepo.existsRecentlyAccepted(anyString(), anyString(), any())).thenReturn(false);

        GenerateCheckinQrUseCase qrUseCase = mock(GenerateCheckinQrUseCase.class);
        when(qrUseCase.execute(any(), any())).thenReturn(
                new GenerateQrResponse(subId1, "DANASEA.V1.SAMPLE_HMAC_TOKEN_8F2A", OffsetDateTime.now().plusDays(1)));

        BookingEmailRenderer bookingRenderer = new BookingEmailRenderer(
                masterRepo, subRepo, refundRepo, svcRepo, slotRepo, props);
        ReflectionTestUtils.setField(bookingRenderer, "userRepository", userRepo);
        ReflectionTestUtils.setField(bookingRenderer, "generateCheckinQrUseCase", qrUseCase);
        ReflectionTestUtils.setField(bookingRenderer, "objectMapper", objectMapper);

        Instant fixedNow = tripDate.atTime(LocalTime.of(8, 30)).atZone(Booking.VIETNAM_ZONE).toInstant().minusSeconds(24 * 3600);
        TripReminderEmailRenderer reminderRenderer = new TripReminderEmailRenderer(
                masterRepo, subRepo, svcRepo, slotRepo, vendorRepo, userRepo, deliveryRepo, props,
                Clock.fixed(fixedNow, ZoneOffset.UTC));

        TripChangeEmailRenderer tripChangeRenderer = new TripChangeEmailRenderer(
                masterRepo, subRepo, svcRepo, slotRepo, refundRepo,
                mock(JpaSubOrderRescheduleProposalRepository.class), userRepo, props, objectMapper);

        RefundVoucherEmailRenderer refundRenderer = new RefundVoucherEmailRenderer(
                refundRepo, discountRepo, deliveryRepo, userRepo, props, messages, objectMapper);

        CaseAndAccountEmailRenderer caseRenderer = new CaseAndAccountEmailRenderer(
                messages, props, disputeRepo, mock(JpaSettlementRepository.class), userRepo, objectMapper);

        TripReviewEmailRenderer reviewRenderer = new TripReviewEmailRenderer(
                subRepo, svcRepo, userRepo, reviewRepo, disputeRepo, props, objectMapper);

        OpsAlertEmailRenderer opsRenderer = new OpsAlertEmailRenderer(messages, props, objectMapper);
        DefaultTransactionalEmailRenderer defaultRenderer = new DefaultTransactionalEmailRenderer(
                bookingRenderer, reminderRenderer, tripChangeRenderer, refundRenderer, caseRenderer, reviewRenderer, opsRenderer);
        ReflectionTestUtils.setField(defaultRenderer, "properties", props);

        byte[] logoBytes;
        try (var is = new ClassPathResource("email/danasea-logo-sm.png").getInputStream()) {
            logoBytes = is.readAllBytes();
        }

        List<PreviewItem> previews = new ArrayList<>();

        for (String lang : List.of("vi", "en")) {
            ResolvedRecipient user = new ResolvedRecipient("khang.nguyen@danasea.vn", lang, true, false);
            ResolvedRecipient vendor = new ResolvedRecipient("partner@sontradive.vn", lang, true, false);
            ResolvedRecipient ops = new ResolvedRecipient("ops@danasea.vn", lang, true, false);

            // 1. Booking Confirmed (Self)
            order.setContactEmail(null);
            sub2.setStatus(SubOrderStatus.CONFIRMED);
            addPreview(previews, "booking-confirmed-" + lang, "Booking & Ticket",
                    "Booking Confirmed (QR + Map)", lang,
                    bookingRenderer.render(entity(TransactionalEmailType.BOOKING_CONFIRMED, "order:" + orderId, "USER:" + customerId, Map.of()), user),
                    logoBytes);

            // 2. Booking Partially Confirmed
            sub2.setStatus(SubOrderStatus.CANCELLED);
            RefundJpaEntity partialRefund = new RefundJpaEntity();
            partialRefund.setId(UUID.randomUUID());
            partialRefund.setSubOrderId(subId2);
            partialRefund.setAmount(new BigDecimal("550000"));
            partialRefund.setStatus(RefundStatus.PENDING);
            when(refundRepo.findBySubOrderIdIn(anyList())).thenReturn(List.of(partialRefund));
            addPreview(previews, "booking-partial-" + lang, "Booking & Ticket",
                    "Booking Partially Confirmed", lang,
                    bookingRenderer.render(entity(TransactionalEmailType.BOOKING_CONFIRMED, "order:" + orderId, "USER:" + customerId, Map.of()), user),
                    logoBytes);
            sub2.setStatus(SubOrderStatus.CONFIRMED);
            when(refundRepo.findBySubOrderIdIn(anyList())).thenReturn(List.of());

            // 3. Booking Financial Receipt (Buyer ordering for another person)
            order.setContactEmail("linh.tran@example.com");
            order.setContactName("Trần Phương Linh");
            addPreview(previews, "booking-receipt-gift-" + lang, "Booking & Ticket",
                    "Buyer Financial Receipt (Gift Order, No QR)", lang,
                    bookingRenderer.render(entity(TransactionalEmailType.BOOKING_CONFIRMED, "order:" + orderId, "USER:" + customerId, Map.of()), user),
                    logoBytes);

            // 4. Guest Check-in Ticket
            addPreview(previews, "booking-guest-ticket-" + lang, "Booking & Ticket",
                    "Guest Check-in Ticket (No Price)", lang,
                    bookingRenderer.render(
                            entity(TransactionalEmailType.BOOKING_CONTACT_TICKET, "order:" + orderId, "CONTACT:" + orderId, Map.of()),
                            new ResolvedRecipient("linh.tran@example.com", lang, false, false)),
                    logoBytes);
            order.setContactEmail(null);

            // 5. Booking Contact Verify
            addPreview(previews, "booking-contact-verify-" + lang, "Booking & Ticket",
                    "Booking Contact Email Verify", lang,
                    bookingRenderer.render(entity(TransactionalEmailType.BOOKING_CONTACT_VERIFY, "order:" + orderId, "CONTACT:" + orderId, Map.of("otpCode", "482910")), user),
                    logoBytes);

            // 6. Vendor Booking Confirmed
            addPreview(previews, "vendor-booking-" + lang, "Vendor & Partner",
                    "Vendor New Booking", lang,
                    bookingRenderer.render(entity(TransactionalEmailType.VENDOR_BOOKING_CONFIRMED, "order:" + orderId + ":vendor:" + vendorId, "USER:" + vendorOwnerId, Map.of()), vendor),
                    logoBytes);

            // 7. 24h Trip Reminder
            String slotStartIso = tripDate.atTime(LocalTime.of(8, 30)).atZone(Booking.VIETNAM_ZONE).toInstant().toString();
            addPreview(previews, "trip-reminder-24h-" + lang, "Trip Lifecycle",
                    "24h Trip Reminder (with Map)", lang,
                    reminderRenderer.render(entity(TransactionalEmailType.TRIP_REMINDER_24H, "slot:" + slotId1 + ":start:" + slotStartIso + ":24h", "USER:" + customerId, Map.of()), user),
                    logoBytes);

            // 8. Trip Review Invitation
            addPreview(previews, "trip-review-" + lang, "Trip Lifecycle",
                    "Trip Review Invitation", lang,
                    reviewRenderer.render(entity(TransactionalEmailType.TRIP_REVIEW_INVITATION, "review:suborder:" + subId1 + ":invite", "USER:" + customerId, Map.of("subOrderId", subId1.toString())), user),
                    logoBytes);

            // 9. Trip Meeting Changed
            addPreview(previews, "trip-meeting-changed-" + lang, "Trip Lifecycle",
                    "Trip Meeting Point Changed", lang,
                    tripChangeRenderer.render(entity(TransactionalEmailType.TRIP_MEETING_CHANGED, "slot:" + slotId1 + ":meeting", "USER:" + customerId, Map.of(
                            "serviceName", "en".equals(lang) ? svc1.getNameEn() : svc1.getName(),
                            "meetingPoint", "Cổng Bến du thuyền Marina Đà Nẵng")), user),
                    logoBytes);

            // 10-14. Weather & Disruption
            addPreview(previews, "trip-red-alert-" + lang, "Alerts & Changes",
                    "Weather Red Alert", lang,
                    tripChangeRenderer.render(entity(TransactionalEmailType.TRIP_RED_ALERT, "slot:" + slotId1 + ":red", "USER:" + customerId, Map.of(
                            "slotId", slotId1.toString(),
                            "serviceName", "en".equals(lang) ? svc1.getNameEn() : svc1.getName(),
                            "date", "26/12/2026",
                            "startTime", "08:30",
                            "warning", "en".equals(lang) ? "Wind gusts level 6-7, wave height 2.5m" : "Gió giật cấp 6–7, sóng cao 2.5m")), user),
                    logoBytes);

            addPreview(previews, "trip-cancelled-" + lang, "Alerts & Changes",
                    "Trip Cancelled (Do Not Go)", lang,
                    tripChangeRenderer.render(entity(TransactionalEmailType.TRIP_CANCELLED, "slot:" + slotId1 + ":cancel", "USER:" + customerId, Map.of(
                            "serviceName", "en".equals(lang) ? svc1.getNameEn() : svc1.getName(),
                            "reason", "en".equals(lang) ? "Red weather warning around Son Tra Peninsula" : "Cảnh báo thời tiết nguy hiểm cấp độ Đỏ tại Bán đảo Sơn Trà")), user),
                    logoBytes);

            addPreview(previews, "trip-reschedule-proposed-" + lang, "Alerts & Changes",
                    "Trip Reschedule Proposed", lang,
                    tripChangeRenderer.render(entity(TransactionalEmailType.TRIP_RESCHEDULE_PROPOSED, "prop:" + UUID.randomUUID(), "USER:" + customerId, Map.of(
                            "serviceName", "en".equals(lang) ? svc1.getNameEn() : svc1.getName(),
                            "proposedDate", "28/12/2026",
                            "proposedTime", "09:00",
                            "reason", "en".equals(lang) ? "Calm sea forecast" : "Dự báo biển êm hơn vào sáng 28/12")), user),
                    logoBytes);

            addPreview(previews, "trip-rescheduled-" + lang, "Alerts & Changes",
                    "Trip Rescheduled Confirmed", lang,
                    tripChangeRenderer.render(entity(TransactionalEmailType.TRIP_RESCHEDULED, "resched:" + subId1, "USER:" + customerId, Map.of(
                            "serviceName", "en".equals(lang) ? svc1.getNameEn() : svc1.getName(),
                            "newDate", "28/12/2026",
                            "newTime", "09:00")), user),
                    logoBytes);

            addPreview(previews, "trip-disruption-decision-" + lang, "Alerts & Changes",
                    "Disruption Resolution Options", lang,
                    tripChangeRenderer.render(entity(TransactionalEmailType.TRIP_DISRUPTION_DECISION, "disrupt:" + subId1, "USER:" + customerId, Map.of(
                            "serviceName", "en".equals(lang) ? svc1.getNameEn() : svc1.getName())), user),
                    logoBytes);

            // 15-17. Refunds & Personal Voucher
            UUID refundId = UUID.randomUUID();
            addPreview(previews, "refund-requested-" + lang, "Finance & Vouchers",
                    "Refund Requested", lang,
                    refundRenderer.render(entity(TransactionalEmailType.REFUND_REQUESTED, "refund:" + refundId + ":req", "USER:" + customerId, Map.of(
                            "refundId", refundId.toString(),
                            "amount", 900000)), user),
                    logoBytes);

            addPreview(previews, "refund-processed-" + lang, "Finance & Vouchers",
                    "Refund Processed", lang,
                    refundRenderer.render(entity(TransactionalEmailType.REFUND_PROCESSED, "refund:" + refundId + ":proc", "USER:" + customerId, Map.of(
                            "refundId", refundId.toString(),
                            "amount", 900000)), user),
                    logoBytes);

            UUID voucherId = UUID.randomUUID();
            DiscountCodeJpaEntity voucher = new DiscountCodeJpaEntity();
            voucher.setId(voucherId);
            voucher.setCode("DANA-CARE-200K");
            voucher.setDiscountType(DiscountType.FIXED);
            voucher.setDiscountValue(new BigDecimal("200000"));
            voucher.setMinOrderAmount(new BigDecimal("500000"));
            voucher.setValidTo(OffsetDateTime.now().plusDays(30));
            when(discountRepo.findById(voucherId)).thenReturn(Optional.of(voucher));
            addPreview(previews, "personal-voucher-" + lang, "Finance & Vouchers",
                    "Personal Voucher Issued", lang,
                    refundRenderer.render(entity(TransactionalEmailType.PERSONAL_VOUCHER_ISSUED, "voucher:" + voucherId, "USER:" + customerId, Map.of(
                            "voucherId", voucherId.toString())), user),
                    logoBytes);

            // 18-22. Cases, Settlement & Account Security
            UUID disputeId = UUID.randomUUID();
            addPreview(previews, "dispute-resolved-customer-" + lang, "Account & Cases",
                    "Dispute Resolved (Customer)", lang,
                    caseRenderer.render(entity(TransactionalEmailType.DISPUTE_RESOLVED, "dispute:" + disputeId + ":c", "USER:" + customerId, Map.of(
                            "disputeId", disputeId.toString(),
                            "orderId", orderId.toString(),
                            "recipientRole", "CUSTOMER",
                            "resolution", "PARTIAL_REFUND_50",
                            "adminNote", "en".equals(lang) ? "Approved 50% refund due to delayed departure." : "Chấp thuận hoàn 50% do tàu xuất phát trễ 45 phút.",
                            "refundAmount", 450000)), user),
                    logoBytes);

            UUID settlementId = UUID.randomUUID();
            addPreview(previews, "settlement-finalized-" + lang, "Vendor & Partner",
                    "Partner Settlement Finalized", lang,
                    caseRenderer.render(entity(TransactionalEmailType.SETTLEMENT_FINALIZED, "settle:" + settlementId, "USER:" + vendorOwnerId, Map.of(
                            "settlementId", settlementId.toString(),
                            "periodStart", "01/12/2026",
                            "periodEnd", "15/12/2026",
                            "grossAmount", 18500000,
                            "commissionAmount", 1850000,
                            "compensationDeductedAmount", 450000,
                            "netPayableAmount", 16200000)), vendor),
                    logoBytes);

            addPreview(previews, "password-changed-" + lang, "Account & Cases",
                    "Password Changed Notice", lang,
                    caseRenderer.render(entity(TransactionalEmailType.PASSWORD_CHANGED, "pw:" + UUID.randomUUID(), "USER:" + customerId, Map.of(
                            "changeType", "OTP",
                            "timestamp", OffsetDateTime.now().toString())), user),
                    logoBytes);

            addPreview(previews, "account-locked-" + lang, "Account & Cases",
                    "Account Temporarily Locked", lang,
                    caseRenderer.render(entity(TransactionalEmailType.ACCOUNT_LOCKED, "lock:" + UUID.randomUUID(), "USER:" + customerId, Map.of(
                            "timestamp", OffsetDateTime.now().toString(),
                            "reason", "en".equals(lang) ? "Multiple suspicious payment attempts" : "Phát hiện nhiều giao dịch thanh toán bất thường")), user),
                    logoBytes);

            addPreview(previews, "security-alert-" + lang, "Account & Cases",
                    "Security Alert", lang,
                    caseRenderer.render(entity(TransactionalEmailType.SECURITY_ALERT, "sec:" + UUID.randomUUID(), "USER:" + customerId, Map.of(
                            "message", "en".equals(lang)
                                    ? "New sign-in detected from Chrome on macOS (Da Nang, Vietnam)."
                                    : "Phát hiện đăng nhập mới từ Chrome trên macOS tại Đà Nẵng.")), user),
                    logoBytes);

            // 23-25. Ops Alerts
            addPreview(previews, "ops-payout-alert-" + lang, "Operations",
                    "Ops Financial Payout Alert", lang,
                    opsRenderer.render(entity(TransactionalEmailType.OPS_FINANCIAL_ALERT, "payout:req", "OPS:FINANCE", Map.of(
                            "alertKind", "PAYOUT_REQUESTED",
                            "payoutRequestId", UUID.randomUUID().toString(),
                            "settlementId", settlementId.toString(),
                            "vendorId", vendorId.toString(),
                            "amount", 12000000,
                            "remainingBalanceAfter", 4200000,
                            "vendorNote", "Đợt chi trả giữa tháng 12")), ops),
                    logoBytes);

            addPreview(previews, "ops-disruption-alert-" + lang, "Operations",
                    "Ops Departure Disruption Alert", lang,
                    tripChangeRenderer.render(entity(TransactionalEmailType.OPS_DISRUPTION_ALERT, "slot:" + slotId1 + ":ops", "OPS:OPERATIONS", Map.of(
                            "slotId", slotId1.toString(),
                            "serviceName", "en".equals(lang) ? svc1.getNameEn() : svc1.getName(),
                            "stage", "RED_UNRESOLVED_60M")), ops),
                    logoBytes);

            addPreview(previews, "ops-support-alert-" + lang, "Operations",
                    "Ops Customer Support Request", lang,
                    opsRenderer.render(entity(TransactionalEmailType.OPS_SUPPORT_REQUESTED, "sup:" + UUID.randomUUID(), "OPS:SUPPORT", Map.of(
                            "requestId", UUID.randomUUID().toString(),
                            "orderId", orderId.toString(),
                            "kind", "CHANGE_REQUEST",
                            "desiredDate", "2026-12-29",
                            "message", "Khách muốn đổi sang ca chiều do trẻ nhỏ say sóng")), ops),
                    logoBytes);

            // 26-28. Auth Consumers (OTP & Password Reset) + Notification Consumer
            PreviewItem otpPreview = captureConsumerPreview(
                    "auth-otp-" + lang, "Authentication", "Email Verification OTP", lang, logoBytes,
                    sender -> {
                        OtpEmailConsumer c = new OtpEmailConsumer(sender, mailProps());
                        c.handleOtpEmailRequestedEvent(new OtpEmailRequestedEvent(customerId, "khang@danasea.vn", "839201", lang));
                    });
            previews.add(otpPreview);

            PreviewItem resetPreview = captureConsumerPreview(
                    "auth-password-reset-" + lang, "Authentication", "Password Reset OTP", lang, logoBytes,
                    sender -> {
                        PasswordResetEmailConsumer c = new PasswordResetEmailConsumer(sender, mailProps());
                        c.handlePasswordResetRequestedEvent(new PasswordResetRequestedEvent(customerId, "khang@danasea.vn", "510492", lang));
                    });
            previews.add(resetPreview);

            PreviewItem notifPreview = captureConsumerPreview(
                    "general-notification-" + lang, "Notifications", "General Notification Email", lang, logoBytes,
                    sender -> {
                        NotificationEmailConsumer c = new NotificationEmailConsumer(sender, mock(com.danasea.backend.modules.communication.infrastructure.persistence.repositories.JpaNotificationRepository.class));
                        c.handleNotificationEmail(new NotificationEmailEvent(
                                UUID.randomUUID(),
                                "khang@danasea.vn",
                                "en".equals(lang) ? "24h Marine Briefing Ready" : "Cẩm nang ra khơi 24h đã sẵn sàng",
                                "en".equals(lang)
                                        ? "Marine weather conditions look calm tomorrow morning. View your preparation checklist on DANASEA."
                                        : "Điều kiện biển sáng mai rất thuận lợi (sóng nhẹ 0.6m). Xem hướng dẫn chuẩn bị chi tiết trên DANASEA.",
                                lang));
                    });
            previews.add(notifPreview);
        }

        // Write Gallery under target/email-previews
        Path outDir = Path.of("target", "email-previews");
        Files.createDirectories(outDir);
        for (PreviewItem item : previews) {
            Files.writeString(outDir.resolve(item.slug() + ".html"), item.html(), StandardCharsets.UTF_8);
        }
        Files.writeString(outDir.resolve("index.html"), buildGalleryIndexHtml(previews), StandardCharsets.UTF_8);

        assertThat(previews).hasSize(56);
    }

    private static void addPreview(
            List<PreviewItem> previews,
            String slug,
            String category,
            String title,
            String locale,
            RenderedEmail rendered,
            byte[] logoBytes
    ) {
        assertDesignGuardrails(slug, rendered);
        String standaloneHtml = inlineAssetsForBrowserPreview(rendered.htmlBody(), rendered.inlineAssets(), logoBytes);
        previews.add(new PreviewItem(slug, category, title, locale, rendered.subject(), standaloneHtml));
    }

    private static PreviewItem captureConsumerPreview(
            String slug,
            String category,
            String title,
            String locale,
            byte[] logoBytes,
            java.util.function.Consumer<JavaMailSender> invoker
    ) throws Exception {
        JavaMailSender mailSender = mock(JavaMailSender.class);
        when(mailSender.createMimeMessage()).thenReturn(new MimeMessage(Session.getInstance(new Properties())));
        invoker.accept(mailSender);

        ArgumentCaptor<MimeMessage> captor = ArgumentCaptor.forClass(MimeMessage.class);
        verify(mailSender).send(captor.capture());
        MimeMessage msg = captor.getValue();
        msg.saveChanges();

        MimeMultipart mixed = (MimeMultipart) msg.getContent();
        MimeMultipart related = (MimeMultipart) mixed.getBodyPart(0).getContent();
        MimeMultipart alt = (MimeMultipart) related.getBodyPart(0).getContent();
        String textBody = alt.getBodyPart(0).getContent().toString();
        String htmlBody = alt.getBodyPart(1).getContent().toString();

        RenderedEmail rendered = new RenderedEmail(
                msg.getAllRecipients()[0].toString(),
                msg.getSubject(),
                textBody,
                htmlBody);
        assertDesignGuardrails(slug, rendered);
        String standaloneHtml = inlineAssetsForBrowserPreview(htmlBody, Map.of(), logoBytes);
        return new PreviewItem(slug, category, title, locale, msg.getSubject(), standaloneHtml);
    }

    private static void assertDesignGuardrails(String slug, RenderedEmail email) {
        String html = email.htmlBody();
        assertThat(html).as("HTML should be present for %s", slug).isNotBlank();
        assertThat(html.getBytes(StandardCharsets.UTF_8).length)
                .as("HTML byte size under Gmail 102KB clipping limit (budget < 80KB) for %s", slug)
                .isLessThan(80_000);

        assertThat(html).as("Color scheme meta for %s", slug)
                .contains("<meta name=\"color-scheme\" content=\"light only\">");
        assertThat(html).as("Hidden preheader spacer for %s", slug)
                .contains("&#8204;");
        assertThat(html).as("Brand tokens for %s", slug)
                .contains("DANASEA", "1900 6868", "support@danasea.vn");

        assertThat(html).as("No banned legacy/AI strings in %s", slug)
                .doesNotContain("api.qrserver.com", "cskh@danasea.vn", "1900-6868", "1900 8888",
                        "1900-DANA-SEA", "VNĐ", ".net//", "vn//", "https://danasea.vn",
                        "#0f172a", "#f1f5f9", "#cbd5e1", "#0d525c", "#0d9488");

        int openTables = countOccurrences(html, "<table");
        int closeTables = countOccurrences(html, "</table>");
        assertThat(openTables).as("Balanced <table> tags for %s", slug).isEqualTo(closeTables);

        int openTds = countOccurrences(html, "<td");
        int closeTds = countOccurrences(html, "</td>");
        assertThat(openTds).as("Balanced <td> tags for %s", slug).isEqualTo(closeTds);
    }

    private static int countOccurrences(String haystack, String needle) {
        int count = 0;
        int idx = 0;
        while ((idx = haystack.indexOf(needle, idx)) >= 0) {
            count++;
            idx += needle.length();
        }
        return count;
    }

    private static String inlineAssetsForBrowserPreview(
            String html,
            Map<String, EmailInlineAsset> assets,
            byte[] logoBytes
    ) {
        String result = html.replace("cid:" + EmailInlineAssetHelper.CID_LOGO,
                "data:image/png;base64," + Base64.getEncoder().encodeToString(logoBytes));
        if (assets != null) {
            for (EmailInlineAsset asset : assets.values()) {
                String dataUri = "data:" + asset.contentType() + ";base64,"
                        + Base64.getEncoder().encodeToString(asset.bytes());
                result = result.replace("cid:" + asset.contentId(), dataUri);
            }
        }
        return result;
    }

    private static TransactionalEmailDeliveryJpaEntity entity(
            TransactionalEmailType type,
            String businessKey,
            String recipientKey,
            Map<String, Object> payload
    ) throws Exception {
        OffsetDateTime now = OffsetDateTime.now();
        return TransactionalEmailDeliveryJpaEntity.builder()
                .id(UUID.randomUUID())
                .type(type)
                .family(type.getFamily())
                .businessKey(businessKey)
                .recipientKey(recipientKey)
                .mode(EmailDeliveryMode.LIVE)
                .occurredAt(now)
                .dueAt(now)
                .nextAttemptAt(now)
                .payload(new ObjectMapper().writeValueAsString(payload))
                .build();
    }

    private static MailProperties mailProps() {
        MailProperties mp = new MailProperties();
        mp.setUsername("noreply@danasea.vn");
        return mp;
    }

    private static String buildGalleryIndexHtml(List<PreviewItem> items) {
        Map<String, List<PreviewItem>> byCategory = new LinkedHashMap<>();
        for (PreviewItem item : items) {
            byCategory.computeIfAbsent(item.category(), k -> new ArrayList<>()).add(item);
        }

        StringBuilder sidebar = new StringBuilder();
        for (var entry : byCategory.entrySet()) {
            sidebar.append("<div class=\"cat\">").append(EmailDesignTokens.escapeHtml(entry.getKey())).append("</div>");
            for (PreviewItem item : entry.getValue()) {
                sidebar.append("<button class=\"item\" data-lang=\"").append(item.locale())
                        .append("\" data-slug=\"").append(item.slug())
                        .append("\" data-subject=\"").append(EmailDesignTokens.escapeHtml(item.subject()))
                        .append("\"><span class=\"badge\">").append(item.locale().toUpperCase())
                        .append("</span> ").append(EmailDesignTokens.escapeHtml(item.title())).append("</button>");
            }
        }

        return """
                <!DOCTYPE html>
                <html lang="vi">
                <head>
                  <meta charset="UTF-8">
                  <title>DANASEA Email Design System — Preview Gallery</title>
                  <style>
                    * { box-sizing: border-box; }
                    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f2f6f7; color: #171d1e; display: flex; height: 100vh; }
                    aside { width: 320px; background: #ffffff; border-right: 1px solid #dbe4e6; display: flex; flex-direction: column; }
                    .aside-head { padding: 16px 18px; border-bottom: 1px solid #e6eef0; }
                    .aside-head h1 { margin: 0 0 8px 0; font-size: 16px; color: #00646f; }
                    .filters { display: flex; gap: 6px; }
                    .filters button { flex: 1; padding: 6px 8px; border: 1px solid #dbe4e6; background: #f5fafb; border-radius: 6px; cursor: pointer; font-weight: 600; font-size: 12px; }
                    .filters button.active { background: #00646f; color: #ffffff; border-color: #00646f; }
                    .list { overflow-y: auto; padding: 10px 12px; flex: 1; }
                    .cat { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; color: #6e797b; margin: 14px 6px 6px; }
                    .item { display: block; width: 100%; text-align: left; border: 1px solid transparent; background: transparent; padding: 8px 10px; border-radius: 8px; cursor: pointer; font-size: 13px; color: #171d1e; margin-bottom: 2px; }
                    .item:hover { background: #f5fafb; }
                    .item.active { background: #e6f4f6; border-color: #b8dfe4; font-weight: 600; }
                    .badge { display: inline-block; font-size: 10px; font-weight: 700; padding: 2px 5px; border-radius: 4px; background: #eef3f4; color: #00646f; margin-right: 4px; }
                    main { flex: 1; display: flex; flex-direction: column; overflow: hidden; }
                    .topbar { padding: 14px 20px; background: #ffffff; border-bottom: 1px solid #dbe4e6; display: flex; align-items: center; justify-content: space-between; gap: 16px; }
                    .subject { font-size: 14px; font-weight: 600; color: #171d1e; }
                    .viewport-btns { display: flex; gap: 8px; }
                    .viewport-btns button { padding: 6px 12px; border: 1px solid #dbe4e6; background: #ffffff; border-radius: 6px; cursor: pointer; font-size: 12px; font-weight: 600; }
                    .viewport-btns button.active { background: #00646f; color: #ffffff; border-color: #00646f; }
                    .stage { flex: 1; overflow: auto; padding: 24px; display: flex; justify-content: center; align-items: flex-start; }
                    iframe { border: 1px solid #dbe4e6; border-radius: 12px; background: #f2f6f7; height: calc(100vh - 110px); width: 660px; transition: width .2s ease; }
                    iframe.mobile { width: 375px; }
                  </style>
                </head>
                <body>
                  <aside>
                    <div class="aside-head">
                      <h1>DANASEA Email Preview</h1>
                      <div class="filters">
                        <button class="active" data-filter="all">All (56)</button>
                        <button data-filter="vi">VI (28)</button>
                        <button data-filter="en">EN (28)</button>
                      </div>
                    </div>
                    <div class="list">""" + sidebar + """
                    </div>
                  </aside>
                  <main>
                    <div class="topbar">
                      <div class="subject" id="subj">Select an email template</div>
                      <div class="viewport-btns">
                        <button class="active" id="btn-desktop">Desktop (660px)</button>
                        <button id="btn-mobile">Mobile (375px)</button>
                      </div>
                    </div>
                    <div class="stage">
                      <iframe id="frame"></iframe>
                    </div>
                  </main>
                  <script>
                    const items = [...document.querySelectorAll('.item')];
                    const frame = document.getElementById('frame');
                    const subj = document.getElementById('subj');
                    function selectItem(btn) {
                      items.forEach(b => b.classList.remove('active'));
                      btn.classList.add('active');
                      subj.textContent = btn.dataset.subject;
                      frame.src = btn.dataset.slug + '.html';
                    }
                    items.forEach(btn => btn.addEventListener('click', () => selectItem(btn)));
                    document.querySelectorAll('.filters button').forEach(f => f.addEventListener('click', () => {
                      document.querySelectorAll('.filters button').forEach(b => b.classList.remove('active'));
                      f.classList.add('active');
                      const lang = f.dataset.filter;
                      items.forEach(i => { i.style.display = (lang === 'all' || i.dataset.lang === lang) ? 'block' : 'none'; });
                    }));
                    document.getElementById('btn-desktop').addEventListener('click', e => {
                      frame.classList.remove('mobile');
                      e.target.classList.add('active');
                      document.getElementById('btn-mobile').classList.remove('active');
                    });
                    document.getElementById('btn-mobile').addEventListener('click', e => {
                      frame.classList.add('mobile');
                      e.target.classList.add('active');
                      document.getElementById('btn-desktop').classList.remove('active');
                    });
                    if (items.length) selectItem(items[0]);
                  </script>
                </body>
                </html>
                """;
    }
}
