package com.danasea.backend.modules.communication.infrastructure.email;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Properties;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.springframework.boot.mail.autoconfigure.MailProperties;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.test.util.ReflectionTestUtils;

import com.danasea.backend.modules.account.infrastructure.persistence.entities.UserJpaEntity;
import com.danasea.backend.modules.account.infrastructure.persistence.repositories.JpaUserRepository;
import com.danasea.backend.modules.booking.domain.models.Booking;
import com.danasea.backend.modules.checkin.application.usecases.GenerateCheckinQrUseCase;
import com.danasea.backend.modules.checkin.presentation.dtos.GenerateQrResponse;
import com.danasea.backend.modules.communication.application.email.EmailSendResult;
import com.danasea.backend.modules.communication.application.email.RenderedEmail;
import com.danasea.backend.modules.communication.application.email.ResolvedRecipient;
import com.danasea.backend.modules.communication.domain.events.NotificationEmailEvent;
import com.danasea.backend.modules.communication.domain.models.EmailDeliveryMode;
import com.danasea.backend.modules.communication.domain.models.EmailDeliveryStatus;
import com.danasea.backend.modules.communication.domain.models.TransactionalEmailType;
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
import com.danasea.backend.modules.communication.infrastructure.persistence.repositories.JpaNotificationRepository;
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

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

/**
 * Manual live Gmail SMTP showcase test covering all 32 DANASEA email types/variants.
 * Runs only when -Ddanasea.email.liveSmokeTo=<recipient> is explicitly supplied.
 */
@EnabledIfSystemProperty(named = "danasea.email.liveSmokeTo", matches = ".+@.+")
class LiveGmailShowcaseTest {

    private static final long SEND_DELAY_MS = 800L;

    @Test
    void sendsAll32EmailTypesToTargetGmail() throws Exception {
        String toEmail = System.getProperty("danasea.email.liveSmokeTo").trim();
        String host = envOrDefault("SPRING_MAIL_HOST", "smtp.gmail.com");
        int port = Integer.parseInt(envOrDefault("SPRING_MAIL_PORT", "587"));
        String username = requireEnv("SPRING_MAIL_USERNAME");
        String password = requireEnv("SPRING_MAIL_PASSWORD");

        JavaMailSenderImpl mailSender = new JavaMailSenderImpl();
        mailSender.setHost(host);
        mailSender.setPort(port);
        mailSender.setUsername(username);
        mailSender.setPassword(password);
        mailSender.setDefaultEncoding("UTF-8");

        Properties smtpProps = mailSender.getJavaMailProperties();
        smtpProps.put("mail.transport.protocol", "smtp");
        smtpProps.put("mail.smtp.auth", "true");
        smtpProps.put("mail.smtp.starttls.enable", "true");
        smtpProps.put("mail.smtp.starttls.required", "true");
        smtpProps.put("mail.smtp.ssl.trust", host);
        smtpProps.put("mail.smtp.connectiontimeout", "15000");
        smtpProps.put("mail.smtp.timeout", "15000");
        smtpProps.put("mail.smtp.writetimeout", "15000");

        TransactionalEmailProperties props = new TransactionalEmailProperties();
        props.setPublicBaseUrl(envOrDefault("APP_TRANSACTIONAL_EMAIL_PUBLIC_BASE_URL", "https://danasea.tailfc3563.ts.net"));
        props.setBrandName("DANASEA");
        props.setSenderName("DANASEA");
        props.setSupportPhone("1900 6868");
        props.setSupportEmail("support@danasea.vn");

        SmtpTransactionalEmailSender smtpSender = new SmtpTransactionalEmailSender(mailSender);
        ReflectionTestUtils.setField(smtpSender, "fromEmail", username);
        ReflectionTestUtils.setField(smtpSender, "properties", props);

        MailProperties mailProperties = new MailProperties();
        mailProperties.setUsername(username);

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
        customer.setFullName("Cap Kim Khanh");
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
                new GenerateQrResponse(subId1, "DANASEA.V1.DEMO_CHECKIN_TOKEN_8F2A", OffsetDateTime.now().plusDays(1)));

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

        ResolvedRecipient recipient = new ResolvedRecipient(toEmail, "vi", true, false);
        int index = 0;

        // 1. BOOKING_CONFIRMED (Self-booking: QR + Maps)
        order.setContactEmail(null);
        sub2.setStatus(SubOrderStatus.CONFIRMED);
        sendRendered(++index, "BOOKING_CONFIRMED (Tự đặt - QR + Bản đồ)", smtpSender,
                bookingRenderer.render(entity(TransactionalEmailType.BOOKING_CONFIRMED, "order:" + orderId, "USER:" + customerId, Map.of()), recipient));

        // 2. BOOKING_CONFIRMED (Partial)
        sub2.setStatus(SubOrderStatus.CANCELLED);
        RefundJpaEntity partialRefund = new RefundJpaEntity();
        partialRefund.setId(UUID.randomUUID());
        partialRefund.setSubOrderId(subId2);
        partialRefund.setAmount(new BigDecimal("550000"));
        partialRefund.setStatus(RefundStatus.PENDING);
        when(refundRepo.findBySubOrderIdIn(anyList())).thenReturn(List.of(partialRefund));
        sendRendered(++index, "BOOKING_CONFIRMED (Xác nhận một phần)", smtpSender,
                bookingRenderer.render(entity(TransactionalEmailType.BOOKING_CONFIRMED, "order:" + orderId, "USER:" + customerId, Map.of()), recipient));
        sub2.setStatus(SubOrderStatus.CONFIRMED);
        when(refundRepo.findBySubOrderIdIn(anyList())).thenReturn(List.of());

        // 3. BOOKING_CONFIRMED (Gift buyer receipt: no QR)
        order.setContactEmail("nguoiduocdat@example.com");
        order.setContactName("Trần Phương Linh");
        sendRendered(++index, "BOOKING_CONFIRMED (Biên lai đặt hộ - Không QR)", smtpSender,
                bookingRenderer.render(entity(TransactionalEmailType.BOOKING_CONFIRMED, "order:" + orderId, "USER:" + customerId, Map.of()), recipient));

        // 4. BOOKING_CONTACT_TICKET (Guest check-in ticket: QR + Maps, no price)
        order.setContactEmail(toEmail);
        sendRendered(++index, "BOOKING_CONTACT_TICKET (Vé người được đặt hộ)", smtpSender,
                bookingRenderer.render(entity(TransactionalEmailType.BOOKING_CONTACT_TICKET, "order:" + orderId, "CONTACT:" + orderId, Map.of()), recipient));
        order.setContactEmail(null);

        // 5. BOOKING_CONTACT_VERIFY
        sendRendered(++index, "BOOKING_CONTACT_VERIFY", smtpSender,
                bookingRenderer.render(entity(TransactionalEmailType.BOOKING_CONTACT_VERIFY, "order:" + orderId, "CONTACT:" + orderId, Map.of("otpCode", "482910")), recipient));

        // 6. VENDOR_BOOKING_CONFIRMED
        sendRendered(++index, "VENDOR_BOOKING_CONFIRMED", smtpSender,
                bookingRenderer.render(entity(TransactionalEmailType.VENDOR_BOOKING_CONFIRMED, "order:" + orderId + ":vendor:" + vendorId, "USER:" + vendorOwnerId, Map.of()), recipient));

        // 7. TRIP_REMINDER_24H
        String slotStartIso = tripDate.atTime(LocalTime.of(8, 30)).atZone(Booking.VIETNAM_ZONE).toInstant().toString();
        sendRendered(++index, "TRIP_REMINDER_24H (Nhắc lịch + Bản đồ Sơn Trà)", smtpSender,
                reminderRenderer.render(entity(TransactionalEmailType.TRIP_REMINDER_24H, "slot:" + slotId1 + ":start:" + slotStartIso + ":24h", "USER:" + customerId, Map.of()), recipient));

        // 8. TRIP_MEETING_CHANGED
        sendRendered(++index, "TRIP_MEETING_CHANGED", smtpSender,
                tripChangeRenderer.render(entity(TransactionalEmailType.TRIP_MEETING_CHANGED, "slot:" + slotId1 + ":meeting", "USER:" + customerId, Map.of(
                        "serviceName", svc1.getName(),
                        "meetingPoint", "Cổng Bến du thuyền Marina Đà Nẵng")), recipient));

        // 9. TRIP_REVIEW_INVITATION
        sendRendered(++index, "TRIP_REVIEW_INVITATION", smtpSender,
                reviewRenderer.render(entity(TransactionalEmailType.TRIP_REVIEW_INVITATION, "review:suborder:" + subId1 + ":invite", "USER:" + customerId, Map.of(
                        "subOrderId", subId1.toString())), recipient));

        // 10. TRIP_RED_ALERT
        sendRendered(++index, "TRIP_RED_ALERT", smtpSender,
                tripChangeRenderer.render(entity(TransactionalEmailType.TRIP_RED_ALERT, "slot:" + slotId1 + ":red", "USER:" + customerId, Map.of(
                        "slotId", slotId1.toString(),
                        "serviceName", svc1.getName(),
                        "date", "26/12/2026",
                        "startTime", "08:30",
                        "warning", "Gió giật cấp 6–7, sóng cao 2.5m tại vùng biển Sơn Trà")), recipient));

        // 11. TRIP_CANCELLED (Customer with pending refund)
        UUID cancelledRefundId = UUID.randomUUID();
        RefundJpaEntity cancelledRefund = new RefundJpaEntity();
        cancelledRefund.setId(cancelledRefundId);
        cancelledRefund.setStatus(RefundStatus.PENDING);
        when(refundRepo.findById(cancelledRefundId)).thenReturn(Optional.of(cancelledRefund));
        sendRendered(++index, "TRIP_CANCELLED (Khách hàng)", smtpSender,
                tripChangeRenderer.render(entity(TransactionalEmailType.TRIP_CANCELLED, "slot:" + slotId1 + ":cancel:cust", "USER:" + customerId, Map.of(
                        "serviceName", svc1.getName(),
                        "reason", "Cảnh báo thời tiết nguy hiểm cấp độ Đỏ tại Bán đảo Sơn Trà",
                        "refundId", cancelledRefundId.toString())), recipient));

        // 12. TRIP_CANCELLED (Vendor)
        sendRendered(++index, "TRIP_CANCELLED (Đối tác)", smtpSender,
                tripChangeRenderer.render(entity(TransactionalEmailType.TRIP_CANCELLED, "slot:" + slotId1 + ":cancel:vendor", "USER:" + vendorOwnerId, Map.of(
                        "serviceName", svc1.getName(),
                        "reason", "Cảnh báo thời tiết nguy hiểm cấp độ Đỏ",
                        "isVendor", true)), recipient));

        // 13. TRIP_DISRUPTION_DECISION
        sendRendered(++index, "TRIP_DISRUPTION_DECISION", smtpSender,
                tripChangeRenderer.render(entity(TransactionalEmailType.TRIP_DISRUPTION_DECISION, "disrupt:" + subId1, "USER:" + customerId, Map.of(
                        "serviceName", svc1.getName())), recipient));

        // 14. TRIP_RESCHEDULE_PROPOSED
        sendRendered(++index, "TRIP_RESCHEDULE_PROPOSED", smtpSender,
                tripChangeRenderer.render(entity(TransactionalEmailType.TRIP_RESCHEDULE_PROPOSED, "prop:" + UUID.randomUUID(), "USER:" + customerId, Map.of(
                        "serviceName", svc1.getName(),
                        "proposedDate", "28/12/2026",
                        "proposedTime", "09:00",
                        "reason", "Dự báo biển êm hơn vào sáng 28/12")), recipient));

        // 15. TRIP_RESCHEDULED
        sendRendered(++index, "TRIP_RESCHEDULED", smtpSender,
                tripChangeRenderer.render(entity(TransactionalEmailType.TRIP_RESCHEDULED, "resched:" + subId1, "USER:" + customerId, Map.of(
                        "serviceName", svc1.getName(),
                        "newDate", "28/12/2026",
                        "newTime", "09:00")), recipient));

        // 16. REFUND_REQUESTED
        UUID refundId = UUID.randomUUID();
        sendRendered(++index, "REFUND_REQUESTED", smtpSender,
                refundRenderer.render(entity(TransactionalEmailType.REFUND_REQUESTED, "refund:" + refundId + ":req", "USER:" + customerId, Map.of(
                        "refundId", refundId.toString(),
                        "amount", 900000)), recipient));

        // 17. REFUND_PROCESSED
        sendRendered(++index, "REFUND_PROCESSED", smtpSender,
                refundRenderer.render(entity(TransactionalEmailType.REFUND_PROCESSED, "refund:" + refundId + ":proc", "USER:" + customerId, Map.of(
                        "refundId", refundId.toString(),
                        "amount", 900000)), recipient));

        // 18. REFUND_NEEDS_ATTENTION
        sendRendered(++index, "REFUND_NEEDS_ATTENTION (Ops)", smtpSender,
                refundRenderer.render(entity(TransactionalEmailType.REFUND_NEEDS_ATTENTION, "refund:" + refundId + ":attn", "OPS:FINANCE", Map.of(
                        "refundId", refundId.toString(),
                        "amount", 900000,
                        "reason", "GATEWAY_TIMEOUT",
                        "lastError", "VNPay refund API timed out after 3 retries")), recipient));

        // 19. PERSONAL_VOUCHER_ISSUED
        UUID voucherId = UUID.randomUUID();
        DiscountCodeJpaEntity voucher = new DiscountCodeJpaEntity();
        voucher.setId(voucherId);
        voucher.setCode("DANA-CARE-200K");
        voucher.setDiscountType(DiscountType.FIXED);
        voucher.setDiscountValue(new BigDecimal("200000"));
        voucher.setMinOrderAmount(new BigDecimal("500000"));
        voucher.setValidTo(OffsetDateTime.now().plusDays(30));
        when(discountRepo.findById(voucherId)).thenReturn(Optional.of(voucher));
        sendRendered(++index, "PERSONAL_VOUCHER_ISSUED", smtpSender,
                refundRenderer.render(entity(TransactionalEmailType.PERSONAL_VOUCHER_ISSUED, "voucher:" + voucherId, "USER:" + customerId, Map.of(
                        "voucherId", voucherId.toString())), recipient));

        // 20. DISPUTE_RESOLVED (Customer)
        UUID disputeId = UUID.randomUUID();
        sendRendered(++index, "DISPUTE_RESOLVED (Khách hàng)", smtpSender,
                caseRenderer.render(entity(TransactionalEmailType.DISPUTE_RESOLVED, "dispute:" + disputeId + ":c", "USER:" + customerId, Map.of(
                        "disputeId", disputeId.toString(),
                        "orderId", orderId.toString(),
                        "recipientRole", "CUSTOMER",
                        "resolution", "PARTIAL_REFUND_50",
                        "adminNote", "Chấp thuận hoàn 50% do tàu xuất phát trễ 45 phút.",
                        "refundAmount", 450000)), recipient));

        // 21. DISPUTE_RESOLVED (Vendor)
        sendRendered(++index, "DISPUTE_RESOLVED (Đối tác)", smtpSender,
                caseRenderer.render(entity(TransactionalEmailType.DISPUTE_RESOLVED, "dispute:" + disputeId + ":v", "USER:" + vendorOwnerId, Map.of(
                        "disputeId", disputeId.toString(),
                        "orderId", orderId.toString(),
                        "recipientRole", "VENDOR",
                        "resolution", "PARTIAL_REFUND_50",
                        "refundAmount", 450000)), recipient));

        // 22. ACCOUNT_LOCKED
        sendRendered(++index, "ACCOUNT_LOCKED", smtpSender,
                caseRenderer.render(entity(TransactionalEmailType.ACCOUNT_LOCKED, "lock:" + UUID.randomUUID(), "USER:" + customerId, Map.of(
                        "timestamp", OffsetDateTime.now().toString(),
                        "reason", "Phát hiện nhiều giao dịch thanh toán bất thường")), recipient));

        // 23. SECURITY_ALERT
        sendRendered(++index, "SECURITY_ALERT", smtpSender,
                caseRenderer.render(entity(TransactionalEmailType.SECURITY_ALERT, "sec:" + UUID.randomUUID(), "USER:" + customerId, Map.of(
                        "message", "Phát hiện đăng nhập mới từ trình duyệt Chrome trên macOS tại Đà Nẵng.")), recipient));

        // 24. PASSWORD_CHANGED
        sendRendered(++index, "PASSWORD_CHANGED", smtpSender,
                caseRenderer.render(entity(TransactionalEmailType.PASSWORD_CHANGED, "pw:" + UUID.randomUUID(), "USER:" + customerId, Map.of(
                        "changeType", "OTP",
                        "timestamp", OffsetDateTime.now().toString())), recipient));

        // 25. SETTLEMENT_FINALIZED
        UUID settlementId = UUID.randomUUID();
        sendRendered(++index, "SETTLEMENT_FINALIZED", smtpSender,
                caseRenderer.render(entity(TransactionalEmailType.SETTLEMENT_FINALIZED, "settle:" + settlementId, "USER:" + vendorOwnerId, Map.of(
                        "settlementId", settlementId.toString(),
                        "periodStart", "01/12/2026",
                        "periodEnd", "15/12/2026",
                        "grossAmount", 18500000,
                        "commissionAmount", 1850000,
                        "compensationDeductedAmount", 450000,
                        "netPayableAmount", 16200000)), recipient));

        // 26. OPS_FINANCIAL_ALERT
        sendRendered(++index, "OPS_FINANCIAL_ALERT", smtpSender,
                opsRenderer.render(entity(TransactionalEmailType.OPS_FINANCIAL_ALERT, "payout:req", "OPS:FINANCE", Map.of(
                        "alertKind", "PAYOUT_REQUESTED",
                        "payoutRequestId", UUID.randomUUID().toString(),
                        "settlementId", settlementId.toString(),
                        "vendorId", vendorId.toString(),
                        "amount", 12000000,
                        "remainingBalanceAfter", 4200000,
                        "vendorNote", "Đợt chi trả giữa tháng 12")), recipient));

        // 27. OPS_DISRUPTION_ALERT
        sendRendered(++index, "OPS_DISRUPTION_ALERT", smtpSender,
                tripChangeRenderer.render(entity(TransactionalEmailType.OPS_DISRUPTION_ALERT, "slot:" + slotId1 + ":ops", "OPS:OPERATIONS", Map.of(
                        "slotId", slotId1.toString(),
                        "serviceName", svc1.getName(),
                        "stage", "RED_UNRESOLVED_60M")), recipient));

        // 28. OPS_DISPUTE_OPENED
        sendRendered(++index, "OPS_DISPUTE_OPENED", smtpSender,
                opsRenderer.render(entity(TransactionalEmailType.OPS_DISPUTE_OPENED, "dispute:open", "OPS:SUPPORT", Map.of(
                        "disputeId", disputeId.toString(),
                        "orderId", orderId.toString(),
                        "subOrderId", subId1.toString(),
                        "reason", "VENDOR_DELAY",
                        "evidenceCount", 3,
                        "description", "Tàu xuất phát trễ 45 phút so với lịch đặt")), recipient));

        // 29. OPS_SUPPORT_REQUESTED
        sendRendered(++index, "OPS_SUPPORT_REQUESTED", smtpSender,
                opsRenderer.render(entity(TransactionalEmailType.OPS_SUPPORT_REQUESTED, "sup:" + UUID.randomUUID(), "OPS:SUPPORT", Map.of(
                        "requestId", UUID.randomUUID().toString(),
                        "orderId", orderId.toString(),
                        "kind", "CHANGE_REQUEST",
                        "desiredDate", "2026-12-29",
                        "message", "Khách muốn đổi sang ca chiều do trẻ nhỏ say sóng")), recipient));

        // 30. OTP Consumer
        OtpEmailConsumer otpConsumer = new OtpEmailConsumer(mailSender, mailProperties);
        ReflectionTestUtils.setField(otpConsumer, "emailProperties", props);
        otpConsumer.handleOtpEmailRequestedEvent(new OtpEmailRequestedEvent(customerId, toEmail, "839201", "vi"));
        System.out.printf("[%02d/32] SENT OTP (OtpEmailConsumer) -> %s%n", ++index, toEmail);
        pauseBetweenSends();

        // 31. Password Reset Consumer
        PasswordResetEmailConsumer resetConsumer = new PasswordResetEmailConsumer(mailSender, mailProperties);
        ReflectionTestUtils.setField(resetConsumer, "emailProperties", props);
        resetConsumer.handlePasswordResetRequestedEvent(new PasswordResetRequestedEvent(customerId, toEmail, "510492", "vi"));
        System.out.printf("[%02d/32] SENT PASSWORD_RESET (PasswordResetEmailConsumer) -> %s%n", ++index, toEmail);
        pauseBetweenSends();

        // 32. General Notification Consumer
        NotificationEmailConsumer notifConsumer = new NotificationEmailConsumer(
                mailSender, mock(JpaNotificationRepository.class));
        ReflectionTestUtils.setField(notifConsumer, "fromEmail", username);
        ReflectionTestUtils.setField(notifConsumer, "emailProperties", props);
        notifConsumer.handleNotificationEmail(new NotificationEmailEvent(
                UUID.randomUUID(),
                toEmail,
                "Cẩm nang ra khơi 24h đã sẵn sàng",
                "Điều kiện biển sáng mai tại Bán đảo Sơn Trà rất thuận lợi (sóng nhẹ 0.6m). Xem hướng dẫn chuẩn bị chi tiết trên DANASEA.",
                "vi"));
        System.out.printf("[%02d/32] SENT NOTIFICATION (NotificationEmailConsumer) -> %s%n", ++index, toEmail);

        assertThat(index).isEqualTo(32);
    }

    private static void sendRendered(
            int index,
            String label,
            SmtpTransactionalEmailSender sender,
            RenderedEmail rendered
    ) throws InterruptedException {
        EmailSendResult result = sender.send(rendered);
        assertThat(result.status())
                .as("Failed sending [%02d] %s: %s - %s", index, label, result.errorCode(), result.errorMessage())
                .isEqualTo(EmailDeliveryStatus.ACCEPTED);
        System.out.printf("[%02d/32] SENT %s | Subject: %s%n", index, label, rendered.subject());
        pauseBetweenSends();
    }

    private static void pauseBetweenSends() throws InterruptedException {
        Thread.sleep(SEND_DELAY_MS);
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

    private static String envOrDefault(String name, String fallback) {
        String val = stripQuotes(System.getenv(name));
        return (val == null || val.isBlank()) ? fallback : val;
    }

    private static String requireEnv(String name) {
        String val = stripQuotes(System.getenv(name));
        if (val == null || val.isBlank()) {
            throw new IllegalStateException("Missing required environment variable: " + name);
        }
        return val;
    }

    private static String stripQuotes(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        if (trimmed.length() >= 2
                && ((trimmed.startsWith("\"") && trimmed.endsWith("\""))
                || (trimmed.startsWith("'") && trimmed.endsWith("'")))) {
            return trimmed.substring(1, trimmed.length() - 1);
        }
        return trimmed;
    }
}
